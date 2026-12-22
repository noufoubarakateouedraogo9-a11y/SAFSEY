import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ADMIN_COOKIE, adminConfigured, verifyAdminSession } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (!adminConfigured()) {
    return NextResponse.json({ authorized: false, configured: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const authorized = verifyAdminSession(token);
  return NextResponse.json({ authorized, configured: true }, { status: authorized ? 200 : 401, headers: { "Cache-Control": "no-store" } });
}
