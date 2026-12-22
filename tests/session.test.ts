import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as local from "../src/lib/localStore";
import { localDiscoveryFilters } from "../src/lib/preferences";
import { loadSession, type SessionDeps } from "../src/lib/session";
import type { OwnProfileRow } from "../src/lib/publicProfileShared";
import type { BillingState } from "../src/lib/supabase/subscription";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, "window", {
  value: { localStorage: storage, dispatchEvent: () => true },
  configurable: true,
});
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });

const AWA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const user = {
  id: AWA,
  email: "awa@example.invalid",
  created_at: "2026-12-01T10:00:00.000Z",
  user_metadata: { name: "Awa", gender: "female", age: 27, city: "Ouagadougou", quartier: "Pissy", country: "BF" },
};
const billing: BillingState = {
  status: "trial", plan: "trial", tier: "standard",
  expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(), daysLeft: 1, freeDays: 3, source: "supabase",
};

function fakeClient(authUser: typeof user | null = user, cachedUser: typeof user | null = user): SupabaseClient {
  return {
    auth: {
      getUser: async () => authUser
        ? { data: { user: authUser }, error: null }
        : { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!" } },
      getSession: async () => ({ data: { session: cachedUser ? { user: cachedUser } : null }, error: null }),
    },
  } as unknown as SupabaseClient;
}

function ownProfile(patch: Partial<OwnProfileRow> = {}): OwnProfileRow {
  return {
    id: AWA, name: "Awa Ouédraogo", username: "awa_ouedraogo_aaaaaa", avatar_url: null,
    bio: "J’aime cuisiner", age: 27, gender: "female", city: "Ouagadougou", quartier: "Pissy", country: "BF",
    created_at: "2026-12-01T10:00:00.000Z", updated_at: "2026-12-02T10:00:00.000Z",
    interests: ["Cuisine", "Voyage"], looking_for: "serious", onboarding_completed: true,
    discovery: { gender: "male", minAge: 25, maxAge: 40, location: "Ouagadougou", query: "", exactAge: null },
    ...patch,
  };
}

function reset() {
  storage.clear();
  local.clearActiveIdentity();
}

async function check() {
  /* 1. Connexion sur fiche complète : aucune écriture Supabase, accueil direct, données distantes hydratées. */
  reset();
  const syncCalls: { create?: boolean }[] = [];
  let remote: OwnProfileRow | null = ownProfile();
  let fetchError: Error | null = null;
  const deps: SessionDeps = {
    client: fakeClient(),
    fetchProfile: async () => {
      if (fetchError) throw fetchError;
      return remote;
    },
    syncProfile: async (_user, options) => {
      syncCalls.push(options ?? {});
      remote = ownProfile({
        name: _user.name, age: _user.age ?? 27, city: _user.city, quartier: _user.quartier,
        interests: _user.interests ?? [], looking_for: _user.lookingFor ?? null,
        onboarding_completed: _user.onboardingDone === true,
      });
      return true;
    },
    readSubscription: async () => billing,
  };

  const complete = await loadSession({}, deps);
  assert.equal(complete.userId, AWA);
  assert.ok(complete.me);
  assert.equal(complete.me.name, "Awa Ouédraogo");
  assert.equal(complete.me.email, "awa@example.invalid");
  assert.equal(complete.me.onboardingDone, true, "onboarding_completed=true : accueil direct, pas de parcours");
  assert.deepEqual(complete.me.interests, ["Cuisine", "Voyage"]);
  assert.equal(complete.me.lookingFor, "serious");
  assert.equal(complete.supabaseEmail, "awa@example.invalid");
  assert.equal(syncCalls.length, 0, "une connexion ne crée ni ne modifie jamais la fiche Supabase");
  assert.deepEqual(localDiscoveryFilters(complete.me.id), {
    gender: "male", minAge: 25, maxAge: 40, location: "Ouagadougou", query: "", exactAge: null,
  }, "les préférences de découverte du compte sont restaurées depuis Supabase");

  /* 2. Autre appareil / données modifiées : la fiche Supabase remplace le miroir local (mêmes données). */
  remote = ownProfile({
    name: "Awa Kaboré", interests: ["Sport"], looking_for: "friendship",
    discovery: { gender: "male", minAge: 30, maxAge: 45, location: "", query: "", exactAge: null },
  });
  const again = await loadSession({}, deps);
  assert.equal(again.me?.name, "Awa Kaboré");
  assert.deepEqual(again.me?.interests, ["Sport"]);
  assert.equal(again.me?.lookingFor, "friendship");
  assert.equal(again.me?.id, complete.me.id, "même identifiant local pour le même compte");
  assert.equal(localDiscoveryFilters(again.me!.id).minAge, 30);
  assert.equal(syncCalls.length, 0, "la relecture d’une connexion ne pousse rien vers Supabase");

  /* 3. Repli hors ligne : lecture distante en panne mais miroir local du même compte disponible. */
  fetchError = new Error("Connexion au service impossible. Vérifiez votre accès Internet puis réessayez.");
  const offline = await loadSession({}, deps);
  assert.equal(offline.me?.name, "Awa Kaboré");
  assert.equal(offline.me?.onboardingDone, true);
  assert.equal(syncCalls.length, 0);

  /* 4. Lecture distante en panne sans aucun miroir : erreur claire (jamais d’onboarding par défaut). */
  reset();
  fetchError = new Error("Connexion au service impossible. Vérifiez votre accès Internet puis réessayez.");
  await assert.rejects(() => loadSession({}, deps), /Connexion au service impossible/);
  assert.equal(syncCalls.length, 0);
  fetchError = null;

  /* 5. Connexion sur fiche incomplète : le parcours est proposé, sans création de profil. */
  reset();
  remote = ownProfile({ onboarding_completed: false, interests: [], looking_for: null, bio: "" });
  const incomplete = await loadSession({}, deps);
  assert.equal(incomplete.me?.onboardingDone, false);
  assert.deepEqual(incomplete.me?.interests, []);
  assert.equal(syncCalls.length, 0, "la connexion ne crée jamais de ligne profil");

  /* 6. Connexion sans ligne distante : hydratation minimale, aucune création. */
  reset();
  remote = null;
  const missing = await loadSession({}, deps);
  assert.equal(missing.userId, AWA);
  assert.equal(missing.me?.onboardingDone, false);
  assert.equal(missing.me?.name, "Awa");
  assert.equal(syncCalls.length, 0, "une connexion sans fiche ne crée aucune ligne");

  /* 7. Inscription : seule branche autorisée à créer la fiche (create: true), puis relecture serveur. */
  reset();
  remote = null;
  syncCalls.length = 0;
  const signedUp = await loadSession({ signup: true }, deps);
  assert.equal(signedUp.userId, AWA);
  assert.equal(syncCalls.length, 1, "l’inscription crée la fiche si le trigger SQL ne l’a pas fait");
  assert.equal(syncCalls[0].create, true);
  assert.equal(signedUp.me?.onboardingDone, false, "nouveau compte : parcours post-inscription");
  assert.equal((remote as OwnProfileRow | null)?.onboarding_completed, false);

  // Complétion du parcours : la fiche distante passe à onboarding_completed=true ; la connexion suivante y va directement.
  remote = ownProfile({ name: "Awa", onboarding_completed: true, interests: ["Cuisine"], looking_for: "serious" });
  const afterOnboarding = await loadSession({}, deps);
  assert.equal(syncCalls.length, 1, "la connexion relit la fiche sans nouvelle écriture");
  assert.equal(afterOnboarding.me?.onboardingDone, true);
  assert.deepEqual(afterOnboarding.me?.interests, ["Cuisine"]);

  console.log("OK: session Supabase (connexion sans création, hydratation, onboarding décidé par la fiche, repli hors ligne, inscription seule créatrice).");
}

check().catch((error) => { console.error(error); process.exit(1); });
