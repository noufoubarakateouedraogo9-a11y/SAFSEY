import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Authentification de l’espace /admin, uniquement côté serveur.
 *
 * - `ADMIN_PASSWORD` est la variable d’environnement dédiée : aucun mot de
 *   passe, code PIN ou secret n’est embarqué dans le bundle client.
 * - `ADMIN_SESSION_SECRET` est facultatif ; à défaut, le mot de passe sert de
 *   clé de signature. Le cookie est httpOnly, signé (HMAC SHA-256) et expire
 *   au bout de 8 heures.
 */
export const ADMIN_COOKIE = "safsey_admin";
export const ADMIN_MAX_AGE = 8 * 60 * 60;

export function adminPassword() {
  return (process.env.ADMIN_PASSWORD || "").trim();
}

export function adminConfigured() {
  return adminPassword().length >= 8;
}

function secret() {
  return (process.env.ADMIN_SESSION_SECRET || adminPassword()).trim();
}

export function passwordMatches(input: unknown) {
  const expected = adminPassword();
  if (!expected || typeof input !== "string") return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createAdminSession(now = Date.now()) {
  const exp = Math.floor(now / 1000) + ADMIN_MAX_AGE;
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  const signature = createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyAdminSession(token: string | null | undefined, now = Date.now()) {
  if (!adminConfigured() || !token) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = createHmac("sha256", secret()).update(payload).digest("base64url");
  const received = Buffer.from(signature);
  const reference = Buffer.from(expected);
  if (received.length !== reference.length || !timingSafeEqual(received, reference)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof data.exp === "number" && data.exp * 1000 > now;
  } catch {
    return false;
  }
}

export function adminCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_MAX_AGE,
  };
}
