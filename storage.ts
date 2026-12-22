"use client";

import { getBrowserSupabase } from "@/lib/supabase/client";

/**
 * Stockage modulaire des photos publiées par les membres.
 *
 * - « blob » (prioritaire dès que `BLOB_READ_WRITE_TOKEN` est défini) :
 *   Vercel Blob en accès public (`access: 'public'`), quota 1 Go. L’image est
 *   compressée côté client (WebP/JPEG) avant l’envoi vers `/api/blob/upload`.
 * - « supabase » : Supabase Storage (bucket `safsey-photos`, 1 Go gratuit).
 * - « vps » : serveur Linux personnel (`STORAGE_PROVIDER=vps`, `VPS_STORAGE_URL`,
 *   `VPS_STORAGE_SECRET`), relayé par /api/storage.
 * - « local » : repli automatique sur IndexedDB quand aucune variable n’est
 *   configurée (build et développement sans compte distant).
 *
 * Le choix du fournisseur est calculé côté serveur par /api/storage : aucune
 * variable secrète n’est exposée au navigateur.
 */
export type StorageProvider = "blob" | "supabase" | "vps" | "local";

export type StorageInfo = {
  provider: StorageProvider;
  bucket: string;
  available: boolean;
};

export type RemoteMediaRef = { provider: "blob" | "supabase" | "vps"; path: string };

export type UploadedMedia = {
  url: string;
  remote: RemoteMediaRef;
};

export const LOCAL_STORAGE_INFO: StorageInfo = { provider: "local", bucket: "", available: false };

/** Interroge la configuration serveur ; sans réponse, le repli local reste disponible. */
export async function getStorageInfo(): Promise<StorageInfo> {
  try {
    const response = await fetch("/api/storage", { cache: "no-store" });
    if (!response.ok) return LOCAL_STORAGE_INFO;
    const data = await response.json() as Partial<StorageInfo>;
    if (data.provider === "blob" || data.provider === "supabase" || data.provider === "vps" || data.provider === "local") {
      return {
        provider: data.provider,
        bucket: typeof data.bucket === "string" ? data.bucket : "",
        available: data.provider !== "local" && data.available !== false,
      };
    }
  } catch { /* hors ligne ou route absente : stockage local */ }
  return LOCAL_STORAGE_INFO;
}

/** Convertit une data URL JPEG/PNG/WebP validée en Blob pour l’envoi distant. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
  if (!match) throw new Error("Image invalide. Choisissez une autre photo.");
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: match[1].toLowerCase() });
}

async function accessToken() {
  const client = getBrowserSupabase();
  if (!client) return { client: null, token: "", userId: "" };
  const { data } = await client.auth.getSession();
  return { client, token: data.session?.access_token || "", userId: data.session?.user.id || "" };
}

/**
 * Envoie une photo vers le fournisseur configuré. Retourne null si aucun
 * stockage distant n’est disponible : l’appelant enregistre alors l’image
 * dans IndexedDB comme auparavant.
 */
export async function uploadUserPhoto(file: Blob, info?: StorageInfo, caption = "", kind: "photo" | "story" | "avatar" = "photo"): Promise<UploadedMedia | null> {
  const config = info ?? await getStorageInfo();
  if (!config.available || config.provider === "local") return null;

  // Vercel Blob : envoi relayé par /api/blob/upload (jeton côté serveur), puis
  // URL publique enregistrée dans Supabase `profile_photos`.
  if (config.provider === "blob") {
    const { token } = await accessToken();
    if (!token) throw new Error("Reconnectez-vous pour publier votre photo.");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const form = new FormData();
    const named = file instanceof File ? file : new File([file], `photo.${ext}`, { type: file.type || "image/jpeg" });
    form.append("file", named);
    form.append("caption", caption.trim().slice(0, 140));
    form.append("kind", kind);
    const response = await fetch("/api/blob/upload", {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,
    });
    const payload = await response.json().catch(() => ({})) as { url?: string; error?: string };
    if (!response.ok || !payload.url) {
      throw new Error(payload.error || "Envoi de la photo vers Vercel Blob impossible pour le moment.");
    }
    return { url: payload.url, remote: { provider: "blob", path: payload.url } };
  }

  if (config.provider === "supabase") {
    const client = getBrowserSupabase();
    if (!client) return null;
    const { data: userData } = await client.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return null;
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const bucket = config.bucket || "safsey-photos";
    const { error } = await client.storage.from(bucket).upload(path, file, {
      contentType: file.type || "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) throw new Error(`Envoi de la photo impossible : ${error.message}`);
    const { data } = client.storage.from(bucket).getPublicUrl(path);
    if (!data.publicUrl) throw new Error("URL publique de la photo indisponible.");
    return { url: data.publicUrl, remote: { provider: "supabase", path } };
  }

  // Fournisseur VPS : le navigateur envoie le fichier à /api/storage qui relaie.
  const { token } = await accessToken();
  if (!token) throw new Error("Reconnectez-vous pour publier votre photo.");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const form = new FormData();
  const blob = file instanceof File ? file : new File([file], `photo.${ext}`, { type: file.type || "image/jpeg" });
  form.append("file", blob);
  const response = await fetch("/api/storage", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  const payload = await response.json().catch(() => ({})) as { url?: string; path?: string; error?: string };
  if (!response.ok || !payload.url || !payload.path) {
    throw new Error(payload.error || "Envoi de la photo impossible pour le moment.");
  }
  return { url: payload.url, remote: { provider: "vps", path: payload.path } };
}

function audioExtension(type: string) {
  const base = (type || "").toLowerCase();
  if (base.includes("webm")) return "webm";
  if (base.includes("ogg")) return "ogg";
  if (base.includes("mpeg")) return "mp3";
  if (base.includes("mp4") || base.includes("m4a") || base.includes("aac")) return "m4a";
  return "webm";
}

/**
 * Envoie un message vocal (120 s maximum) vers le fournisseur configuré.
 * Retourne null sans stockage distant : l’appelant conserve alors l’audio
 * dans IndexedDB, comme pour les photos.
 */
export async function uploadUserAudio(file: Blob, info?: StorageInfo): Promise<UploadedMedia | null> {
  const config = info ?? await getStorageInfo();
  if (!config.available || config.provider === "local") return null;
  // Les messages vocaux restent locaux lorsque les photos partent sur Blob.
  if (config.provider === "blob") return null;
  const extension = audioExtension(file.type);
  const contentType = file.type || "audio/webm";

  if (config.provider === "supabase") {
    const client = getBrowserSupabase();
    if (!client) return null;
    const { data: userData } = await client.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return null;
    const path = `${userId}/vocal-${crypto.randomUUID()}.${extension}`;
    const bucket = config.bucket || "safsey-photos";
    const { error } = await client.storage.from(bucket).upload(path, file, { contentType, upsert: false });
    if (error) throw new Error("Envoi du message vocal impossible pour le moment.");
    const { data } = client.storage.from(bucket).getPublicUrl(path);
    if (!data.publicUrl) throw new Error("Adresse du message vocal indisponible.");
    return { url: data.publicUrl, remote: { provider: "supabase", path } };
  }

  const { token } = await accessToken();
  if (!token) throw new Error("Reconnectez-vous pour envoyer un message vocal.");
  const form = new FormData();
  const blob = file instanceof File ? file : new File([file], `vocal.${extension}`, { type: contentType });
  form.append("file", blob);
  const response = await fetch("/api/storage", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  const payload = await response.json().catch(() => ({})) as { url?: string; path?: string; error?: string };
  if (!response.ok || !payload.url || !payload.path) {
    throw new Error(payload.error || "Envoi du message vocal impossible pour le moment.");
  }
  return { url: payload.url, remote: { provider: "vps", path: payload.path } };
}

/** Supprime au mieux un fichier distant ; n’échoue jamais la suppression locale. */
export async function deleteRemoteMedia(remote: RemoteMediaRef | null | undefined) {  if (!remote) return;
  try {
    if (remote.provider === "blob") {
      const { token } = await accessToken();
      if (!token) return;
      await fetch(`/api/blob/upload?url=${encodeURIComponent(remote.path)}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` },
      });
    } else if (remote.provider === "supabase") {
      const client = getBrowserSupabase();
      if (!client) return;
      const config = await getStorageInfo();
      const bucket = config.bucket || "safsey-photos";
      await client.storage.from(bucket).remove([remote.path]);
    } else if (remote.provider === "vps") {
      const { token } = await accessToken();
      if (!token) return;
      await fetch(`/api/storage?path=${encodeURIComponent(remote.path)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    }
  } catch { /* nettoyage au mieux : la publication locale reste supprimée */ }
}
