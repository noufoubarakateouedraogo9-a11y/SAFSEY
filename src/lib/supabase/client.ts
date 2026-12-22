"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

let instance: SupabaseClient | null = null;

/** Singleton so the PKCE verifier and browser session share the same cookie storage. */
export function getBrowserSupabase(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config) return null;
  if (!instance) instance = createBrowserClient(config.url, config.anonKey, { auth: { flowType: "pkce" } });
  return instance;
}
