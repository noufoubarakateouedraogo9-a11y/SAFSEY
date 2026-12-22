"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { fallbackBilling, getSubscription, type BillingState } from "@/lib/supabase/subscription";
import { fetchOwnProfile, syncPublicProfile } from "@/lib/publicProfiles";
import type { OwnProfileRow } from "@/lib/publicProfileShared";
import * as local from "@/lib/localStore";
import type { SessionPayload } from "@/lib/types";

const guest: SessionPayload = { me: null, status: "visitor", daysLeft: 0, freeDays: 0, unread: 0 };

export type LoadedSession = SessionPayload & {
  /** UUID Supabase du compte dont la session est ouverte (null pour un visiteur). */
  userId: string | null;
  supabaseEmail: string | null;
  billingError: string;
};

export type SessionOptions = {
  /**
   * Uniquement après une INSCRIPTION réussie : autorise la création de la
   * ligne `public.profiles` si le trigger SQL ne l’a pas déjà créée.
   * Une connexion (`signInWithPassword`) ne crée jamais de ligne profil.
   */
  signup?: boolean;
};

/** Dépendances remplaçables (tests) : par défaut le client Supabase du navigateur. */
export type SessionDeps = {
  client?: SupabaseClient | null;
  fetchProfile?: (userId: string) => Promise<OwnProfileRow | null>;
  syncProfile?: (user: Parameters<typeof syncPublicProfile>[0], options?: { create?: boolean }) => Promise<boolean>;
  readSubscription?: (userId: string) => Promise<BillingState>;
};

function isNetworkFailure(error: unknown) {
  const e = error as { name?: string; message?: string; status?: number } | null;
  if (!e) return false;
  return e.name === "AuthRetryableFetchError" || e.name === "TypeError" || e.status === 0 ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(e.message || "");
}

/** Lit l’abonnement Supabase du compte et le mémorise pour l’interface. */
async function applyBilling(
  userId: string,
  createdAt: string | undefined,
  readSubscription: (userId: string) => Promise<BillingState>,
): Promise<{ billingError: string }> {
  let billing: BillingState;
  let billingError = "";
  try {
    billing = await readSubscription(userId);
  } catch (e) {
    // L’accès reste verrouillé et l’erreur de configuration est affichée.
    billing = fallbackBilling(createdAt);
    billingError = e instanceof Error ? e.message : "Statut d’abonnement temporairement indisponible.";
  }
  local.setBilling(billing);
  return { billingError };
}

/** Profil minimal (jamais écrit dans Supabase) pour une connexion sans ligne distante. */
function minimalOwnProfile(user: { id: string; created_at?: string }): OwnProfileRow {
  return {
    id: user.id, name: "Membre", username: "", avatar_url: null, bio: "", age: null, gender: null,
    city: "", quartier: "", country: "", created_at: user.created_at || new Date().toISOString(), updated_at: undefined,
    interests: [], looking_for: null, onboarding_completed: false, discovery: null,
  };
}

/**
 * Ouvre la session Supabase vérifiée et hydrate le miroir local depuis la
 * fiche `public.profiles` du compte (`fetchOwnProfile`, lue via la RPC
 * propriétaire `get_my_profile()`).
 *
 * - La fiche Supabase est la source de vérité : une connexion sur un autre
 *   appareil retrouve les mêmes données, centres d’intérêt et préférences.
 * - Aucune écriture Supabase n’est faite au chargement d’une connexion.
 * - Seule l’inscription (`{ signup: true }`) peut créer la ligne profil si le
 *   trigger SQL ne l’a pas fait.
 * - Si la fiche ne peut pas être lue (panne réseau), on reprend le miroir local
 *   du même compte s’il existe ; sinon l’erreur remonte pour afficher un écran
 *   de reprise — jamais un onboarding par défaut.
 */
export async function loadSession(options: SessionOptions = {}, deps: SessionDeps = {}): Promise<LoadedSession> {
  const client = deps.client !== undefined ? deps.client : getBrowserSupabase();
  const fetchProfile = deps.fetchProfile ?? fetchOwnProfile;
  const syncProfile = deps.syncProfile ?? syncPublicProfile;
  const readSubscription = deps.readSubscription ?? getSubscription;
  if (!client) {
    local.clearActiveIdentity();
    return { ...guest, userId: null, supabaseEmail: null, billingError: "" };
  }

  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    // Panne réseau : la session encore enregistrée et le miroir local de CE
    // compte permettent de rester connecté (fermeture d’onglet, bascule d’app).
    if (error && isNetworkFailure(error)) {
      try {
        const { data: cachedSession } = await client.auth.getSession();
        const cachedUser = cachedSession.session?.user;
        if (cachedUser) {
          const cached = local.resumeCachedMember({ id: cachedUser.id, email: cachedUser.email });
          if (cached) {
            const { billingError } = await applyBilling(cachedUser.id, cachedUser.created_at, readSubscription);
            return { ...local.sessionPayload(), userId: cachedUser.id, supabaseEmail: cachedUser.email ?? null, billingError };
          }
        }
      } catch { /* ignoré : retour visiteur ci-dessous */ }
    }
    local.clearActiveIdentity();
    return { ...guest, userId: null, supabaseEmail: null, billingError: "" };
  }

  const user = data.user;
  const identity = {
    id: user.id, email: user.email, createdAt: user.created_at, metadata: user.user_metadata || {},
  };

  let profile: OwnProfileRow | null;
  try {
    profile = await fetchProfile(user.id);
  } catch (e) {
    // Lecture distante impossible : jamais d’onboarding par défaut. On reprend
    // le miroir local de CE compte s’il existe, sinon l’erreur claire remonte.
    const cached = local.resumeCachedMember({ id: user.id, email: user.email });
    if (cached) {
      const { billingError } = await applyBilling(user.id, user.created_at, readSubscription);
      return { ...local.sessionPayload(), userId: user.id, supabaseEmail: user.email ?? null, billingError };
    }
    throw e;
  }

  if (profile) {
    local.hydrateMemberFromProfile(identity, profile);
  } else if (options.signup) {
    // Inscription uniquement : le trigger SQL n’a pas créé la ligne, on la crée
    // puis on relit la fiche serveur comme source de vérité.
    const created = local.syncMember({
      id: user.id, email: user.email, createdAt: user.created_at, metadata: user.user_metadata || {},
    });
    await syncProfile(created, { create: true });
    try {
      const pushed = await fetchProfile(user.id);
      if (pushed) local.hydrateMemberFromProfile(identity, pushed);
    } catch { /* la fiche locale créée reste utilisable */ }
  } else {
    // Connexion : ne JAMAIS créer de ligne profil. Hydratation locale minimale
    // à partir des métadonnées ; le parcours de complétion prendra le relais.
    local.hydrateMemberFromProfile(identity, minimalOwnProfile(user));
  }

  const { billingError } = await applyBilling(user.id, user.created_at, readSubscription);
  return { ...local.sessionPayload(), userId: user.id, supabaseEmail: user.email ?? null, billingError };
}

export async function signOutSupabase() {
  const client = getBrowserSupabase();
  if (client) {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw error;
  }
  local.clearActiveIdentity();
}
