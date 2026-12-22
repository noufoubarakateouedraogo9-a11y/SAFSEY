import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Stockage modulaire des photos :
 *   STORAGE_PROVIDER=blob | supabase | vps | local (défaut : auto)
 *   - blob (prioritaire en auto dès que `BLOB_READ_WRITE_TOKEN` est défini) :
 *     Vercel Blob en accès public (`access: 'public'`, quota 1 Go). L’envoi
 *     compressé côté client passe par /api/blob/upload (route dédiée).
 *   - supabase : le navigateur envoie directement vers Supabase Storage (bucket
 *     `SUPABASE_STORAGE_BUCKET` ou `safsey-photos`, 1 Go gratuit).
 *   - vps : `VPS_STORAGE_URL` (base des fichiers), `VPS_STORAGE_SECRET`
 *     (jeton Bearer attendu par le serveur de fichiers), et éventuellement
 *     `VPS_STORAGE_PUBLIC_URL`. POST/DELETE relaient l’envoi vers le VPS.
 *   - local : repli IndexedDB dans le navigateur (aucune variable requise).
 */
type Provider = "blob" | "supabase" | "vps" | "local";

const BUCKET_FALLBACK = "safsey-photos";
const MAX_BYTES = 8 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3",
  "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a",
};

function bucketName() {
  return (process.env.SUPABASE_STORAGE_BUCKET || process.env.NEXT_PUBLIC_STORAGE_BUCKET || BUCKET_FALLBACK).trim() || BUCKET_FALLBACK;
}

function vpsBase() {
  return (process.env.VPS_STORAGE_URL || process.env.STORAGE_VPS_URL || "").trim().replace(/\/+$/, "");
}

function vpsSecret() {
  return (process.env.VPS_STORAGE_SECRET || process.env.STORAGE_VPS_SECRET || "").trim();
}

function publicBase() {
  return (process.env.VPS_STORAGE_PUBLIC_URL || process.env.VPS_STORAGE_URL || process.env.STORAGE_VPS_URL || "").trim().replace(/\/+$/, "");
}

function blobReady() {
  return Boolean((process.env.BLOB_READ_WRITE_TOKEN || "").trim());
}

function resolveProvider(): Provider {
  const requested = (process.env.STORAGE_PROVIDER || "").trim().toLowerCase();
  const base = vpsBase();
  const vpsReady = Boolean(base && vpsSecret());
  if (requested === "local") return "local";
  if (requested === "blob") return blobReady() ? "blob" : "local";
  if (requested === "vps") return vpsReady ? "vps" : "local";
  if (requested === "supabase") return getSupabaseConfig() ? "supabase" : "local";
  // Auto : Vercel Blob si le jeton est présent, sinon VPS, Supabase Storage, local.
  if (blobReady()) return "blob";
  if (vpsReady) return "vps";
  return getSupabaseConfig() ? "supabase" : "local";
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Vérifie le jeton Supabase de l’appelant et retourne son identifiant. */
async function verifiedUserId(request: NextRequest): Promise<string | null> {
  const config = getSupabaseConfig();
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!config || !token) return null;
  try {
    const client = createClient(config.url, config.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
  } catch { return null; }
}

export async function GET() {
  const provider = resolveProvider();
  return json({
    provider,
    bucket: provider === "supabase" ? bucketName() : provider === "blob" ? "vercel-blob" : "",
    available: provider !== "local",
  });
}

export async function POST(request: NextRequest) {
  if (resolveProvider() !== "vps") return json({ error: "Le stockage VPS n’est pas activé." }, 400);
  const userId = await verifiedUserId(request);
  if (!userId) return json({ error: "Session expirée. Reconnectez-vous pour publier." }, 401);
  let form: FormData;
  try { form = await request.formData(); }
  catch { return json({ error: "Formulaire d’envoi invalide." }, 400); }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Aucun fichier reçu." }, 400);
  if (file.size > MAX_BYTES) return json({ error: "Le fichier dépasse 8 Mo." }, 413);
  const baseType = (file.type || "").split(";")[0].trim().toLowerCase();
  const extension = EXTENSIONS[baseType];
  if (!extension) return json({ error: "Format non pris en charge (JPEG, PNG, WebP, MP3, WebM, OGG ou M4A)." }, 415);
  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  try {
    const upstream = await fetch(`${vpsBase()}/${path}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${vpsSecret()}`, "Content-Type": baseType, "Cache-Control": "public, max-age=31536000, immutable" },
      body: Buffer.from(await file.arrayBuffer()),
      cache: "no-store",
    });
    if (!upstream.ok) return json({ error: `Le serveur de stockage a refusé le fichier (${upstream.status}).` }, 502);
    return json({ ok: true, provider: "vps", path, url: `${publicBase()}/${path}` });
  } catch {
    return json({ error: "Serveur de stockage injoignable. Réessayez dans un instant." }, 502);
  }
}

export async function DELETE(request: NextRequest) {
  if (resolveProvider() !== "vps") return json({ error: "Le stockage VPS n’est pas activé." }, 400);
  const userId = await verifiedUserId(request);
  if (!userId) return json({ error: "Session expirée." }, 401);
  const path = request.nextUrl.searchParams.get("path") || "";
  if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(path) || !path.startsWith(`${userId}/`)) {
    return json({ error: "Chemin de fichier invalide." }, 400);
  }
  try {
    await fetch(`${vpsBase()}/${path}`, { method: "DELETE", headers: { Authorization: `Bearer ${vpsSecret()}` }, cache: "no-store" });
  } catch { /* suppression au mieux */ }
  return json({ ok: true });
}
