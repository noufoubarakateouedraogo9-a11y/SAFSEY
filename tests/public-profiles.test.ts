import assert from "node:assert/strict";
import { filterDiscoveryCards } from "../src/lib/discovery";
import { authErrorMessage, callbackErrorMessage } from "../src/lib/authMessages";
import {
  defaultAvatarDataUrl, normalizeOwnProfile, normalizePublicPhoto, normalizePublicProfile,
  ownProfileNeedsOnboarding, profileHref, publicNumericId, publicProfileCard, usernameFor,
  type PublicProfileRow,
} from "../src/lib/publicProfileShared";
import type { FeedCard } from "../src/lib/types";

const AWA = "11111111-1111-4111-8111-111111111111";
const MOUSSA = "22222222-2222-4222-8222-222222222222";
const PHOTO = "33333333-3333-4333-8333-333333333333";

function row(id: string, patch: Partial<PublicProfileRow> = {}): PublicProfileRow {
  return { ...(normalizePublicProfile({
    id, name: "Awa Ouédraogo", username: usernameFor(id, "Awa Ouédraogo"), avatar_url: null, bio: "Bonjour",
    age: 27, gender: "female", city: "Ouagadougou", quartier: "Pissy", country: "BF",
    created_at: "2026-12-01T10:00:00.000Z",
  }) as PublicProfileRow), ...patch };
}

function check() {
  /* Normalisation des profils publics : champs bornés, URL https uniquement. */
  const normalized = normalizePublicProfile({
    id: AWA, name: "  Awa Ouédraogo ", avatar_url: "http://insecure.example/a.jpg", bio: "x".repeat(300),
    age: 17, gender: "other", city: "Ouagadougou", quartier: "Pissy", country: "BF",
    created_at: "2026-12-01T10:00:00.000Z", username: "", email: "prive@example.invalid",
  } as Partial<PublicProfileRow>);
  assert.ok(normalized);
  assert.equal(normalized.name, "Awa Ouédraogo");
  assert.equal(normalized.avatar_url, null, "une URL http n’est jamais retenue comme photo publique");
  assert.equal(normalized.bio?.length, 180);
  assert.equal(normalized.age, null, "un âge hors 18–80 est ignoré");
  assert.equal(normalized.gender, null);
  assert.equal(normalized.username, usernameFor(AWA, "Awa Ouédraogo"));
  assert.equal("email" in (normalized as object), false, "l’e-mail n’est jamais exposé");
  assert.equal(normalizePublicProfile({ id: "pas-un-uuid", name: "X" }), null);
  assert.equal(normalizePublicPhoto({ id: PHOTO, user_id: AWA, url: "http://x.example/a.jpg" }), null);
  assert.equal(normalizePublicPhoto({ id: PHOTO, user_id: AWA, url: "https://blob.vercel-storage.com/a.jpg" })?.url,
    "https://blob.vercel-storage.com/a.jpg");
  assert.equal(normalizePublicPhoto({ id: PHOTO, user_id: AWA, url: "javascript:alert(1)" }), null);

  /* Identifiants publics dérivés : négatifs, stables, distincts des profils locaux. */
  const awa = row(AWA);
  const numeric = publicNumericId(AWA);
  assert.ok(numeric < 0 && Number.isSafeInteger(numeric));
  assert.equal(numeric, publicNumericId(AWA));
  assert.notEqual(numeric, publicNumericId(MOUSSA));
  assert.equal(usernameFor(AWA, "Awa Ouédraogo").startsWith("awa_ouedraogo_"), true);
  assert.equal(profileHref({ id: numeric, publicId: AWA }), `/profile/${AWA}`);
  assert.equal(profileHref({ id: 7 }), "/profile/7");
  assert.ok(defaultAvatarDataUrl("Awa").startsWith("data:image/svg+xml;utf8,"));

  /* Compte sans photo : carte « profil » avec avatar par défaut, jamais de post vide. */
  const withoutPhoto = publicProfileCard(awa, []);
  assert.equal(withoutPhoto.id, `public-profile:${AWA}`);
  assert.equal(withoutPhoto.profileOnly, true);
  assert.equal(withoutPhoto.photos.length, 1);
  assert.ok(withoutPhoto.photos[0].url.startsWith("data:image/svg+xml;utf8,"));
  assert.equal(withoutPhoto.user.remote, true);
  assert.equal(withoutPhoto.user.publicId, AWA);
  assert.equal(withoutPhoto.user.id, numeric);

  /* Compte avec photos : seules les URL https valides sont publiées. */
  const withPhoto = publicProfileCard(row(MOUSSA, { name: "Moussa Sawadogo", gender: "male", age: 30, avatar_url: "https://blob.vercel-storage.com/avatar.jpg" }), [
    { id: PHOTO, user_id: MOUSSA, url: "https://blob.vercel-storage.com/photo-1.jpg", caption: "Pissy", created_at: "2026-12-02T10:00:00.000Z" },
    { id: "photo-invalide", user_id: MOUSSA, url: "data:image/jpeg;base64,AAAA", caption: "", created_at: "2026-12-02T10:00:00.000Z" },
  ]);
  assert.equal(withPhoto.id, `public:${MOUSSA}`);
  assert.equal(withPhoto.profileOnly, false);
  assert.equal(withPhoto.photos.length, 1);
  assert.equal(withPhoto.photos[0].url, "https://blob.vercel-storage.com/photo-1.jpg");
  assert.equal(withPhoto.user.avatar, "https://blob.vercel-storage.com/avatar.jpg");

  /* Recherche publique : tous les comptes, y compris sans photo, insensible aux accents. */
  const seedLike: FeedCard = {
    id: "seed:-201", isOwn: false, profileOnly: false,
    user: { id: -201, name: "Fatou Kaboré", age: 26, city: "Bobo-Dioulasso", quartier: "Sarfalao", bio: "", avatar: "https://example.invalid/f.jpg", gender: "female" },
    photos: [{ id: 1, userId: -201, url: "https://example.invalid/f.jpg", caption: "", local: false, createdAt: "2026-01-01T00:00:00.000Z" }],
    liked: false, hasStory: false,
  };
  const cards = [withoutPhoto, withPhoto, seedLike];
  assert.deepEqual(filterDiscoveryCards(cards, { query: "ouedraogo" }).map((c) => c.id), [withoutPhoto.id], "le compte sans photo reste trouvable");
  assert.deepEqual(filterDiscoveryCards(cards, { query: "sawadogo" }).map((c) => c.id), [withPhoto.id]);
  assert.deepEqual(filterDiscoveryCards(cards, { exactAge: 30 }).map((c) => c.id), [withPhoto.id]);
  assert.deepEqual(filterDiscoveryCards(cards, { query: "kabore", exactAge: 26 }).map((c) => c.id), [seedLike.id]);
  assert.deepEqual(filterDiscoveryCards(cards, { query: "kabore", exactAge: 30 }), []);

  /* Messages d’erreur clairs en français (connexion e-mail / mot de passe). */
  assert.match(authErrorMessage({ code: "invalid_credentials", message: "Invalid login credentials" }), /Adresse e-mail ou mot de passe incorrect/);
  assert.match(authErrorMessage({ code: "email_not_confirmed", message: "Email not confirmed" }), /pas encore confirmée/);
  assert.match(authErrorMessage({ code: "user_already_exists", message: "User already registered" }), /compte existe déjà/);
  assert.match(authErrorMessage({ code: "weak_password", message: "Password should be at least 6 characters" }), /au moins 8 caractères/);
  assert.match(authErrorMessage({ code: "over_email_send_rate_limit", message: "email rate limit exceeded" }), /Trop de tentatives/);
  assert.match(authErrorMessage(new TypeError("Failed to fetch")), /Connexion au service impossible/);
  assert.match(authErrorMessage({ code: "provider_disabled", message: "unsupported provider" }), /moyen de connexion/);
  assert.match(callbackErrorMessage("access_denied"), /annulée/);
  assert.match(callbackErrorMessage("otp_expired"), /expiré/);
  assert.equal(callbackErrorMessage("autre-chose"), "");

  /* Fiche complète du compte connecté : champs privés conservés + critère d’onboarding. */
  const own = normalizeOwnProfile({
    id: AWA, name: "Awa Ouédraogo", age: 27, gender: "female", city: "Ouagadougou", quartier: "Pissy",
    country: "BF", interests: ["Cuisine", "Voyage"], looking_for: "serious",
    onboarding_completed: false, discovery: { gender: "male", minAge: 24, maxAge: 40 },
    created_at: "2026-12-01T10:00:00.000Z", email: "prive@example.invalid",
  });
  assert.ok(own);
  assert.deepEqual(own.interests, ["Cuisine", "Voyage"]);
  assert.equal(own.looking_for, "serious");
  assert.equal(own.onboarding_completed, false);
  assert.deepEqual(own.discovery, { gender: "male", minAge: 24, maxAge: 40 });
  assert.equal("email" in (own as object), false, "l’e-mail n’est jamais exposé");
  assert.equal(ownProfileNeedsOnboarding(own), true, "onboarding_completed=false fait foi");
  assert.equal(ownProfileNeedsOnboarding({ ...own, onboarding_completed: true }), false);
  // Ancienne base sans colonne : repli sur les informations obligatoires.
  assert.equal(ownProfileNeedsOnboarding({ ...own, onboarding_completed: null }), false);
  assert.equal(ownProfileNeedsOnboarding({ ...own, onboarding_completed: null, quartier: "" }), true);
  assert.equal(ownProfileNeedsOnboarding({ ...own, onboarding_completed: null, name: "Membre" }), true);
  assert.equal(ownProfileNeedsOnboarding({ ...own, onboarding_completed: null, age: null }), true);
  assert.equal(normalizeOwnProfile({ id: "pas-un-uuid", name: "X" }), null);

  console.log("OK: profils publics (recherche, compte sans photo, avatar par défaut), fiche propriétaire et messages d’erreur français.");
}
check();
