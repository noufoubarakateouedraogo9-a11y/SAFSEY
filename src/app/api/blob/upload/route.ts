import { NextRequest, NextResponse } from "next/server";
import { del, put } from "@vercel/blob";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Envoi des photos compressées vers Vercel Blob (accès public) puis
 * enregistrement de l’URL publique dans Supabase `public.profile_photos`.
 *
 * Variables Vercel requises :
 *  - BLOB_READ_WRITE_TOKEN (créé avec le store Blob du projet, quota 1 Go)
 *  - NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY
 *
 * Le jeton du membre (Authorization: Bearer <access_token>) est vérifié auprès
 * de Supabase et les politiques RLS limitent l’insertion à son propre profil.
 */
const MAX_BYTES = 6 * 1024 * 1024;
const MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function blobToken() {
  return (process.env.BLOB_READ_WRITE_TOKEN || "").trim();
}

async function verifyRequest(request: NextRequest) {
  const config = getSupabaseConfig();
  const blob = blobToken();
  if (!config) return { error: "Supabase n’est pas configuré sur ce serveur (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY)." };
  if (!blob) return { error: "Le stockage Vercel Blob n’est pas activé (BLOB_READ_WRITE_TOKEN manquant)." };
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return { error: "Reconnectez-vous pour publier votre photo." };
  try {
    const verifier = createClient(config.url, config.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await verifier.auth.getUser(token);
    if (error || !data.user) return { error: "Votre session a expiré. Reconnectez-vous puis réessayez." };
    const supabase = createClient(config.url, config.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    return { userId: data.user.id, supabase, blob };
  } catch {
    return { error: "Vérification de votre session impossible pour le moment." };
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyRequest(request);
  if (!auth.supabase || !auth.userId || !auth.blob) return json({ error: auth.error || "Accès refusé." }, 401);

  let form: FormData;
  try { form = await request.formData(); }
  catch { return json({ error: "Formulaire d’envoi invalide." }, 400); }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Aucune photo reçue." }, 400);
  if (file.size <= 0) return json({ error: "Fichier vide." }, 400);
  if (file.size > MAX_BYTES) return json({ error: "La photo compressée dépasse 6 Mo. Choisissez une image plus légère." }, 413);
  const mime = (file.type || "").split(";")[0].trim().toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) return json({ error: "Format de photo non pris en charge (JPEG, PNG ou WebP)." }, 415);
  const caption = String(form.get("caption") || "").trim().slice(0, 140);
  const rawKind = String(form.get("kind") || "photo");
  const kind = rawKind === "story" || rawKind === "avatar" ? rawKind : "photo";
  const pathname = `profiles/${auth.userId}/${crypto.randomUUID()}.${ext}`;

  let uploaded: { url: string; pathname: string };
  try {
    uploaded = await put(pathname, file, {
      access: "public", token: auth.blob, contentType: mime, addRandomSuffix: false,
    });
  } catch {
    return json({ error: "Envoi vers Vercel Blob impossible pour le moment. Réessayez dans un instant." }, 502);
  }

  try {
    const { data, error } = await auth.supabase
      .from("profile_photos")
      .insert({ user_id: auth.userId, url: uploaded.url, caption, kind })
      .select("id")
      .single();
    if (error) {
      // La photo ne doit pas rester orpheline dans le Blob si la ligne échoue.
      await del(uploaded.url, { token: auth.blob }).catch(() => {});
      return json({ error: "Photo envoyée mais impossible de l’enregistrer dans Supabase (table profile_photos ou RLS absente)." }, 500);
    }
    return json({ ok: true, url: uploaded.url, path: uploaded.pathname, id: data?.id });
  } catch {
    await del(uploaded.url, { token: auth.blob }).catch(() => {});
    return json({ error: "Enregistrement de la photo impossible dans Supabase." }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await verifyRequest(request);
  if (!auth.supabase || !auth.userId || !auth.blob) return json({ error: auth.error || "Accès refusé." }, 401);
  const url = request.nextUrl.searchParams.get("url") || "";
  let pathname = "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") throw new Error("https requis");
    pathname = parsed.pathname;
  } catch { return json({ error: "URL de photo invalide." }, 400); }
  if (!pathname.startsWith(`/profiles/${auth.userId}/`)) {
    return json({ error: "Vous ne pouvez supprimer que vos propres photos." }, 403);
  }
  try { await del(url, { token: auth.blob }); } catch { /* déjà supprimé */ }
  try {
    await auth.supabase.from("profile_photos").delete().eq("user_id", auth.userId).eq("url", url);
  } catch { /* nettoyage au mieux */ }
  return json({ ok: true });
}
