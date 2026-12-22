import { isLookingFor, normalizeInterests } from "@/lib/profile";
import type { FeedCard, LookingFor, Person, Photo } from "@/lib/types";

/** Colonnes publiques de la table Supabase `profiles` (jamais l’e-mail). */
export const PUBLIC_PROFILE_COLUMNS =
  "id, name, username, avatar_url, bio, age, gender, city, quartier, country, interests, created_at, updated_at";

/**
 * Colonnes lisibles directement par le propriétaire connecté (repli si la
 * fonction RPC `get_my_profile()` n’est pas encore installée). Les champs
 * privés (`looking_for`, `onboarding_completed`, `discovery`) ne sont jamais
 * accordés en SELECT direct : ils passent uniquement par la RPC propriétaire.
 */
export const OWN_PROFILE_COLUMNS = PUBLIC_PROFILE_COLUMNS;

/** Colonnes communes aux anciennes installations (avant les centres d’intérêt). */
export const OWN_PROFILE_MIN_COLUMNS =
  "id, name, username, avatar_url, bio, age, gender, city, quartier, country, created_at, updated_at";

export const PUBLIC_PHOTO_COLUMNS = "id, user_id, url, caption, created_at";

export type PublicPhotoKind = "photo" | "story" | "avatar";

export type PublicProfileRow = {
  id: string;
  name: string;
  username: string;
  avatar_url: string | null;
  bio: string | null;
  age: number | null;
  gender: string | null;
  city: string | null;
  quartier: string | null;
  country: string | null;
  created_at: string;
  updated_at?: string;
};

/** Fiche complète du compte connecté (colonnes publiques + champs privés). */
export type OwnProfileRow = PublicProfileRow & {
  interests: string[];
  looking_for: LookingFor | null;
  onboarding_completed: boolean | null;
  discovery: Record<string, unknown> | null;
};

export type PublicPhotoRow = {
  id: string;
  user_id: string;
  url: string;
  caption: string | null;
  created_at: string;
};

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nom d’utilisateur public stable : prénom/nom normalisé + suffixe de l’UUID. */
export function usernameFor(id: string, name: string) {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "membre";
  return `${base}_${id.replace(/-/g, "").slice(0, 6)}`;
}

/**
 * Identifiant numérique stable et négatif dérivé de l’UUID Supabase : il permet
 * de réutiliser les cartes du fil et les clés React sans jamais entrer en
 * collision avec les profils locaux/catalogue (identifiants positifs).
 */
export function publicNumericId(id: string): number {
  const hex = id.replace(/[^0-9a-f]/gi, "").slice(0, 12).padEnd(12, "0");
  const value = parseInt(hex, 16);
  return -(Number.isFinite(value) ? value % 2_000_000_000 : 0) - 2_000_000_001;
}

/** Avatar par défaut (initiale sur fond neutre) pour un compte sans photo. */
export function defaultAvatarDataUrl(name: string) {
  const initial = (Array.from((name || "").trim())[0] || "?").replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="#e8e8ea"/><text x="180" y="218" font-size="124" text-anchor="middle" font-family="Arial" fill="#222">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Adresse publique d’un profil : UUID Supabase pour les comptes distants, id local sinon. */
export function profileHref(user: { id: number; publicId?: string }) {
  return user.publicId ? `/profile/${user.publicId}` : `/profile/${user.id}`;
}

/** Nettoie une ligne Supabase avant usage public (champs bornés, URL https uniquement). */
export function normalizePublicProfile(row: Partial<PublicProfileRow>): PublicProfileRow | null {
  if (!row || typeof row.id !== "string" || !UUID_RE.test(row.id)) return null;
  const rawAge = typeof row.age === "number" ? row.age : Number(row.age);
  const age = Number.isInteger(rawAge) && rawAge >= 18 && rawAge <= 80 ? rawAge : null;
  const https = (value: unknown) => typeof value === "string" && /^https:\/\/[^\s]+$/i.test(value) ? value.slice(0, 1500) : null;
  const text = (value: unknown, max = 80) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const name = text(row.name, 40) || text(row.username, 40) || "Membre";
  return {
    id: row.id,
    name,
    username: text(row.username, 40) || usernameFor(row.id, name),
    avatar_url: https(row.avatar_url),
    bio: text(row.bio, 180),
    age,
    gender: row.gender === "female" || row.gender === "male" ? row.gender : null,
    city: text(row.city, 60),
    quartier: text(row.quartier, 60),
    country: text(row.country, 8),
    created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date(0).toISOString(),
    updated_at: typeof row.updated_at === "string" ? row.updated_at : undefined,
  };
}

/**
 * Normalise la fiche du compte connecté : champs publics bornés + centres
 * d’intérêt, intention, parcours et préférences privées. Retourne null si la
 * ligne n’a pas d’UUID Supabase valide.
 */
export function normalizeOwnProfile(row: Partial<OwnProfileRow> & Record<string, unknown>): OwnProfileRow | null {
  const base = normalizePublicProfile(row);
  if (!base) return null;
  const rawDiscovery = row.discovery;
  const discovery = rawDiscovery && typeof rawDiscovery === "object" && !Array.isArray(rawDiscovery)
    ? rawDiscovery as Record<string, unknown> : null;
  return {
    ...base,
    interests: normalizeInterests(row.interests),
    looking_for: isLookingFor(row.looking_for) ? row.looking_for : null,
    onboarding_completed: typeof row.onboarding_completed === "boolean" ? row.onboarding_completed : null,
    discovery,
  };
}

/**
 * Critère clair du parcours post-inscription : `onboarding_completed` dans
 * Supabase fait foi. Pour une ancienne base sans cette colonne, on se rabat
 * sur la présence des informations obligatoires du profil.
 */
export function ownProfileNeedsOnboarding(
  row: Pick<OwnProfileRow, "onboarding_completed" | "name" | "age" | "gender" | "city" | "quartier">,
): boolean {
  if (typeof row.onboarding_completed === "boolean") return !row.onboarding_completed;
  return !(row.age && row.gender && row.city?.trim() && row.quartier?.trim() && row.name && row.name !== "Membre");
}

/** Normalise une ligne `profile_photos` publique (URL https obligatoire). */
export function normalizePublicPhoto(row: Partial<PublicPhotoRow>): PublicPhotoRow | null {
  if (!row || typeof row.id !== "string" || typeof row.user_id !== "string" || !UUID_RE.test(row.user_id)) return null;
  if (typeof row.url !== "string" || !/^https:\/\/[^\s]+$/i.test(row.url)) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    url: row.url.slice(0, 1500),
    caption: typeof row.caption === "string" ? row.caption.trim().slice(0, 140) : "",
    created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date(0).toISOString(),
  };
}

/** Convertit une ligne publique en `Person` compatible avec les cartes du fil. */
export function publicPerson(row: PublicProfileRow): Person {
  return {
    id: publicNumericId(row.id),
    publicId: row.id,
    remote: true,
    name: row.name,
    age: row.age ?? 25,
    city: row.city ?? "",
    quartier: row.quartier ?? "",
    bio: row.bio ?? "",
    avatar: row.avatar_url || defaultAvatarDataUrl(row.name),
    gender: row.gender === "female" ? "female" : "male",
    interests: [],
    online: false,
  };
}

/**
 * Carte de découverte d’un profil public : ses photos publiées, ou son avatar
 * par défaut s’il n’en a pas. Une carte possède toujours une image valide
 * (jamais de publication vide dans le fil).
 */
export function publicProfileCard(row: PublicProfileRow, photos: PublicPhotoRow[] = []): FeedCard {
  const user = publicPerson(row);
  const list: Photo[] = photos.filter((p) => /^https:\/\//i.test(p.url)).slice(0, 8).map((p, index) => ({
    id: publicNumericId(`${row.id}:${p.id}`) - index,
    userId: user.id,
    url: p.url,
    caption: p.caption ?? "",
    local: false,
    createdAt: p.created_at,
  }));
  const base = { isOwn: false, user, liked: false, hasStory: false };
  if (list.length) return { ...base, id: `public:${row.id}`, profileOnly: false, photos: list };
  return {
    ...base,
    id: `public-profile:${row.id}`,
    profileOnly: true,
    photos: [{
      id: user.id, userId: user.id, url: user.avatar, caption: "", local: false,
      createdAt: row.created_at || new Date().toISOString(),
    }],
  };
}
