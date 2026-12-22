"use client";

import { getBrowserSupabase } from "@/lib/supabase/client";
import { isLookingFor, normalizeInterests } from "@/lib/profile";
import {
  OWN_PROFILE_COLUMNS, OWN_PROFILE_MIN_COLUMNS, PUBLIC_PHOTO_COLUMNS, PUBLIC_PROFILE_COLUMNS, UUID_RE,
  normalizeOwnProfile, normalizePublicPhoto, normalizePublicProfile, publicProfileCard, usernameFor,
  type OwnProfileRow, type PublicPhotoKind, type PublicPhotoRow, type PublicProfileRow,
} from "@/lib/publicProfileShared";
import type { FeedCard, User } from "@/lib/types";

type ProfileSyncUser = Pick<User, "name" | "avatar" | "bio" | "age" | "gender" | "city" | "quartier" | "country">
  & Partial<Pick<User, "interests" | "lookingFor" | "onboardingDone">>;

function isMissingProfileColumn(error: { code?: string; message?: string } | null) {
  return error?.code === "42703" || error?.code === "PGRST204" ||
    /column .* (interests|looking_for|onboarding_completed|discovery|updated_at).* does not exist|could not find the '(interests|looking_for|onboarding_completed|discovery|updated_at)' column/i.test(error?.message || "");
}

function isNetworkFailure(error: { name?: string; message?: string; status?: number } | null) {
  if (!error) return false;
  return error.name === "AuthRetryableFetchError" || error.name === "TypeError" || error.status === 0 ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(error.message || "");
}

/**
 * Fiche du compte connecté lue dans Supabase pour `user.id`.
 * 1) RPC `get_my_profile()` (SECURITY DEFINER) : renvoie uniquement la ligne
 *    dont l’id correspond à `auth.uid()`, y compris les champs privés
 *    (`looking_for`, `discovery`, `onboarding_completed`).
 * 2) Repli : lecture directe de `public.profiles` par `id` (RLS SELECT).
 * Retourne `null` uniquement si la ligne n’existe réellement pas ; une panne
 * réseau ou une erreur de lecture lève une erreur claire pour ne jamais faire
 * croire à tort que le profil est neuf.
 */
export async function fetchOwnProfile(userId: string): Promise<OwnProfileRow | null> {
  const client = getBrowserSupabase();
  if (!client) throw new Error("Le service de profil est momentanément indisponible.");
  if (!UUID_RE.test(userId)) throw new Error("Identifiant de compte invalide.");
  try {
    const { data, error } = await client.rpc("get_my_profile").maybeSingle();
    if (!error && data) {
      const own = normalizeOwnProfile(data as Record<string, unknown>);
      if (own && own.id === userId) return own;
    }
  } catch { /* RPC absente ou hors ligne : le repli ci-dessous tranche */ }

  try {
    let result = await client.from("profiles").select(OWN_PROFILE_COLUMNS).eq("id", userId).maybeSingle();
    if (result.error && isMissingProfileColumn(result.error)) {
      result = await client.from("profiles").select(OWN_PROFILE_MIN_COLUMNS).eq("id", userId).maybeSingle();
    }
    if (result.error) {
      if (isNetworkFailure(result.error)) throw new Error("Connexion au service impossible. Vérifiez votre accès Internet puis réessayez.");
      throw new Error("Votre profil n’a pas pu être chargé pour le moment. Réessayez dans un instant.");
    }
    if (!result.data) return null;
    return normalizeOwnProfile(result.data as Record<string, unknown>);
  } catch (e) {
    if (e instanceof Error && /Connexion au service|profil n’a pas pu/.test(e.message)) throw e;
    throw new Error("Connexion au service impossible. Vérifiez votre accès Internet puis réessayez.");
  }
}

/**
 * Miroir public du profil dans Supabase (`public.profiles`) pour la recherche
 * et les pages de profil accessibles à tous, même sans photo ni connexion.
 *
 * - `create: true` est réservé au parcours d’INSCRIPTION : la ligne (ou sa
 *   complétion) peut être créée si le trigger SQL n’a pas tourné.
 * - Par défaut (`create: false`), on ne fait qu’une MISE À JOUR de la ligne
 *   existante : une CONNEXION ne crée jamais de nouvelle ligne de profil.
 * L’e-mail n’est jamais envoyé par le client (stocké uniquement par le trigger).
 * L’avatar n’est remplacé que par une URL https publique (Vercel Blob, Supabase
 * Storage ou VPS), jamais par une image locale encodée en base64.
 */
export async function syncPublicProfile(user: ProfileSyncUser, options: { create?: boolean } = {}) {
  const client = getBrowserSupabase();
  if (!client) return false;
  let id = "";
  let email = "";
  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return false;
    id = data.user.id;
    email = data.user.email || "";
  } catch { return false; }
  if (!id) return false;
  const name = String(user.name || "Membre").trim().slice(0, 40) || "Membre";
  const row: Record<string, unknown> = {
    name,
    username: usernameFor(id, name),
    bio: String(user.bio || "").slice(0, 180),
    age: Number.isInteger(user.age) && user.age >= 18 && user.age <= 80 ? user.age : null,
    gender: user.gender === "female" ? "female" : "male",
    city: String(user.city || "").slice(0, 60) || null,
    quartier: String(user.quartier || "").slice(0, 60) || null,
    country: String(user.country || "").slice(0, 8) || null,
    interests: normalizeInterests(user.interests ?? []),
    looking_for: isLookingFor(user.lookingFor) ? user.lookingFor : null,
    onboarding_completed: user.onboardingDone === true,
    updated_at: new Date().toISOString(),
  };
  if (typeof user.avatar === "string" && /^https:\/\/[^\s]+$/i.test(user.avatar)) row.avatar_url = user.avatar.slice(0, 1500);

  const legacyRow = () => {
    const legacy: Record<string, unknown> = { ...row };
    delete legacy.interests;
    delete legacy.looking_for;
    delete legacy.onboarding_completed;
    return legacy;
  };

  try {
    // 1) Mise à jour de sa propre ligne uniquement (RLS + GRANT update).
    let updated = await client.from("profiles").update(row).eq("id", id).select("id");
    if (updated.error && isMissingProfileColumn(updated.error)) {
      updated = await client.from("profiles").update(legacyRow()).eq("id", id).select("id");
    }
    if (!updated.error && Array.isArray(updated.data) && updated.data.length) return true;

    // 2) Aucune ligne mise à jour : jamais d’insertion hors inscription.
    if (!options.create) return false;

    const insert: Record<string, unknown> = { id, ...row };
    if (email) insert.email = email;
    delete insert.updated_at;
    let inserted = await client.from("profiles").insert(insert);
    if (inserted.error && isMissingProfileColumn(inserted.error)) {
      const legacyInsert: Record<string, unknown> = { id, ...legacyRow() };
      delete legacyInsert.updated_at;
      if (email) legacyInsert.email = email;
      inserted = await client.from("profiles").insert(legacyInsert);
    }
    if (!inserted.error) return true;
    // Course avec le trigger SQL : la ligne vient d’exister, une mise à jour suffit.
    const retry = await client.from("profiles").update(row).eq("id", id).select("id");
    return !retry.error && Array.isArray(retry.data) && retry.data.length > 0;
  } catch { return false; }
}

/** Mémorise les préférences de découverte du membre dans sa fiche Supabase. */
export async function pushDiscoveryPrefs(userId: string, discovery: unknown) {
  const client = getBrowserSupabase();
  if (!client || !UUID_RE.test(userId)) return false;
  if (!discovery || typeof discovery !== "object" || Array.isArray(discovery)) return false;
  try {
    const { error } = await client.from("profiles")
      .update({ discovery, updated_at: new Date().toISOString() }).eq("id", userId);
    return !error;
  } catch { return false; }
}

/** Enregistre l’URL publique d’une photo (Vercel Blob, Supabase Storage ou VPS) dans `profile_photos`. */
export async function savePublicPhoto(url: string, caption = "", kind: PublicPhotoKind = "photo") {
  const client = getBrowserSupabase();
  if (!client || typeof url !== "string" || !/^https:\/\/[^\s]+$/i.test(url)) return false;
  try {
    const { data, error: userError } = await client.auth.getUser();
    const userId = data.user?.id;
    if (userError || !userId) return false;
    const { error } = await client.from("profile_photos").insert({
      user_id: userId, url: url.slice(0, 1200), caption: caption.trim().slice(0, 140), kind,
    });
    return !error;
  } catch { return false; }
}

/** Met à jour l’URL publique de l’avatar dans `profiles` (photo de profil). */
export async function syncPublicAvatar(url: string) {
  const client = getBrowserSupabase();
  if (!client || !/^https:\/\/[^\s]+$/i.test(url)) return false;
  try {
    const { data, error: userError } = await client.auth.getUser();
    const userId = data.user?.id;
    if (userError || !userId) return false;
    const { error } = await client.from("profiles").update({ avatar_url: url.slice(0, 1500), updated_at: new Date().toISOString() }).eq("id", userId);
    return !error;
  } catch { return false; }
}

/** Tous les profils publics (RLS SELECT publique), les plus récents d’abord. */
export async function fetchPublicProfiles(limit = 200): Promise<PublicProfileRow[]> {
  const client = getBrowserSupabase();
  if (!client || limit <= 0) return [];
  try {
    const { data, error } = await client.from("profiles").select(PUBLIC_PROFILE_COLUMNS)
      .order("created_at", { ascending: false }).limit(Math.min(limit, 500));
    if (error || !Array.isArray(data)) return [];
    return (data as Partial<PublicProfileRow>[]).map(normalizePublicProfile).filter((row): row is PublicProfileRow => !!row);
  } catch { return []; }
}

/** Photos publiées (hors avatars et stories) pour une liste de profils. */
export async function fetchPublicPhotos(userIds: string[]): Promise<Record<string, PublicPhotoRow[]>> {
  const client = getBrowserSupabase();
  const ids = [...new Set(userIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!client || !ids.length) return {};
  try {
    const { data, error } = await client.from("profile_photos").select(PUBLIC_PHOTO_COLUMNS)
      .in("user_id", ids).eq("kind", "photo").order("created_at", { ascending: false }).limit(1000);
    if (error || !Array.isArray(data)) return {};
    const map: Record<string, PublicPhotoRow[]> = {};
    for (const raw of data as Partial<PublicPhotoRow>[]) {
      const photo = normalizePublicPhoto(raw);
      if (!photo) continue;
      (map[photo.user_id] ||= []).push(photo);
    }
    return map;
  } catch { return {}; }
}

/** Profil public unique avec ses photos ; null si introuvable ou hors ligne. */
export async function fetchPublicProfile(id: string): Promise<{ profile: PublicProfileRow; photos: PublicPhotoRow[] } | null> {
  const client = getBrowserSupabase();
  if (!client || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const { data, error } = await client.from("profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id", id).maybeSingle();
    if (error || !data) return null;
    const profile = normalizePublicProfile(data as Partial<PublicProfileRow>);
    if (!profile) return null;
    const map = await fetchPublicPhotos([profile.id]);
    return { profile, photos: map[profile.id] ?? [] };
  } catch { return null; }
}

/** Alimente le fil de découverte avec tous les comptes publics Supabase (avec ou sans photo). */
export async function fetchPublicFeedCards(excludePublicIds: string[] = [], limit = 120): Promise<FeedCard[]> {
  const rows = (await fetchPublicProfiles(limit)).filter((row) => !excludePublicIds.includes(row.id));
  if (!rows.length) return [];
  const photos = await fetchPublicPhotos(rows.map((row) => row.id));
  return rows.map((row) => publicProfileCard(row, photos[row.id] ?? []));
}
