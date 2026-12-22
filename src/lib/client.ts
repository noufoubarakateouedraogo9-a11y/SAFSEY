import * as local from "@/lib/localStore";
import { LocalError } from "@/lib/localStore";

export class APIError extends Error {
  constructor(message: string, public readonly status: number, public readonly code: string) { super(message); }
}
export const errorMessage = (e: unknown) => e instanceof Error ? e.message : "Une erreur est survenue.";

/**
 * Every data operation below is resolved by the browser (localStorage, plus
 * IndexedDB for local fallback media). Supabase Auth, the Supabase
 * subscriptions table and the configured photo storage (Supabase Storage by
 * default, or a VPS) use the network — see src/lib/storage.ts and
 * src/app/api/storage/route.ts.
 */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  let body: Record<string, unknown> = {};
  if (init?.body) {
    try {
      const input = JSON.parse(String(init.body));
      if (input && typeof input === "object" && !Array.isArray(input)) body = input;
    } catch { throw new APIError("Formulaire invalide.", 400, "invalid_body"); }
  }
  const url = new URL(path, "http://local");
  const p = url.pathname;
  try {
    let result: unknown;
    switch (`${method} ${p}`) {
      case "GET /api/feed": result = local.feed(); break;
      case "GET /api/stories": result = local.storiesList(); break;
      case "POST /api/stories": result = await local.createStory(body); break;
      case "DELETE /api/stories": result = await local.deleteStory(body); break;
      case "POST /api/stories/view": result = local.viewStory(body); break;
      case "POST /api/photos": result = await local.createPhoto(body); break;
      case "DELETE /api/photos": result = await local.deletePhoto(body); break;
      case "GET /api/profile":
        result = local.getProfile(url.searchParams.has("id") ? Number(url.searchParams.get("id")) : local.currentUser()?.id ?? 0);
        break;
      case "PATCH /api/profile": result = local.updateProfile(body); break;
      case "POST /api/profile/boost": result = local.boostProfile(); break;
      case "POST /api/actions": result = local.action(body); break;
      case "GET /api/friends": result = local.friendsList(); break;
      case "POST /api/share": result = local.shareProfile(body); break;
      case "POST /api/messages/ephemeral": result = local.setEphemeral(body); break;
      case "GET /api/messages":
        result = url.searchParams.has("with")
          ? local.messagesList(Number(url.searchParams.get("with")))
          : local.messagesList();
        break;
      case "POST /api/messages": result = local.sendMessage(body); break;
      case "DELETE /api/messages": result = await local.deleteMessage(body); break;
      case "POST /api/reports": result = local.reportProfile(body); break;
      case "GET /api/reports": result = local.reportsList(); break;
      case "GET /api/announcements": result = local.announcementsList(); break;
      case "GET /api/invite":
        result = url.searchParams.has("code") ? local.lookupInvite(url.searchParams.get("code")!) : local.inviteGet();
        break;
      case "POST /api/invite": result = local.invitePost(body); break;
      case "GET /api/admin": result = local.adminGet(); break;
      case "POST /api/admin": result = await local.adminPost(body); break;
      case "GET /api/subscription/proofs": result = local.proofsList(); break;
      case "GET /api/subscription/references": result = { references: local.usedReferences() }; break;
      case "POST /api/subscription/proofs": result = await local.createProof(body); break;
      case "GET /api/settings": result = local.settingsGet(); break;
      case "PATCH /api/settings": result = local.settingsPatch(body); break;
      case "POST /api/settings": result = local.settingsPost(body); break;
      default: throw new APIError("Opération inconnue.", 404, "not_found");
    }
    if (method !== "GET" && p !== "/api/stories/view") {
      window.dispatchEvent(new Event(local.LOCAL_CHANGE));
    }
    return result as T;
  } catch (e) {
    if (e instanceof LocalError) {
      if (["not_registered", "expired", "restricted", "banned"].includes(e.code)) {
        window.dispatchEvent(new Event("noir-access"));
      }
      throw new APIError(e.message, e.status, e.code);
    }
    throw e;
  }
}
export const post = <T>(path: string, body: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body) });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const remove = <T>(path: string, body: unknown) => api<T>(path, { method: "DELETE", body: JSON.stringify(body) });

/** Compress in the browser before storing the image locally or uploading it. */
export async function fileToDataUrl(file: File, max = 1200) {
  if (!/^image\/(jpeg|png|webp|avif|heic|heif|gif)$/i.test(file.type)) throw new Error("Choisissez une image compatible (JPEG, PNG ou WebP).");
  if (file.size > 25 * 1024 * 1024) throw new Error("L’image dépasse 25 Mo.");
  const source = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = source;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Ce format d’image n’est pas lisible sur cet appareil."));
      if (img.decode) img.decode().catch(() => reject(new Error("Ce format d’image n’est pas lisible sur cet appareil.")));
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("Image invalide.");
    const ratio = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Lecture de l’image impossible.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let result = canvas.toDataURL("image/jpeg", 0.82);
    if (result.length > 2_700_000) result = canvas.toDataURL("image/jpeg", 0.64);
    if (result.length > 2_700_000) throw new Error("Cette image est trop lourde. Choisissez-en une plus petite.");
    return result;
  } finally { URL.revokeObjectURL(source); }
}
export function timeAgo(value: string) {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} j`;
}
export const locationOf = (p: { quartier: string; city: string }) => Array.from(new Set([p.quartier, p.city].filter(Boolean))).join(", ");
export const dateLabel = (d: string | null) => d ? new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "—";
