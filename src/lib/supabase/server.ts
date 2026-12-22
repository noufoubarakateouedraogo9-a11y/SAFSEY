import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

/** Callback adapter writes PKCE session cookies to the redirect response. */
export function getCallbackSupabase(request: NextRequest, response: NextResponse) {
  const config = getSupabaseConfig();
  if (!config) return null;
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(items) {
        items.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        });
        response.headers.set("Cache-Control", "private, no-store");
      },
    },
  });
}
