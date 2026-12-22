import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE, adminConfigured, adminCookieOptions, createAdminSession, passwordMatches,
} from "@/lib/adminAuth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const attempts = new Map<string, { count: number; until: number }>();
const WINDOW = 10 * 60_000;
const LIMIT = 8;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!adminConfigured()) {
    return json({ error: "L’espace d’administration n’est pas configuré sur ce serveur." }, 503);
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const entry = attempts.get(ip);
  if (entry && entry.until > now && entry.count >= LIMIT) {
    return json({ error: "Trop de tentatives. Réessayez dans quelques minutes." }, 429);
  }
  let password = "";
  try {
    const body = await request.json() as { password?: unknown };
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return json({ error: "Formulaire invalide." }, 400);
  }
  if (!passwordMatches(password)) {
    const next = entry && entry.until > now ? { count: entry.count + 1, until: entry.until } : { count: 1, until: now + WINDOW };
    attempts.set(ip, next);
    return json({ error: "Accès refusé." }, 401);
  }
  attempts.delete(ip);
  const response = json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, createAdminSession(), adminCookieOptions());
  return response;
}
