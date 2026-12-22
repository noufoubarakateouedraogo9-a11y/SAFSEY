export type SupabasePublicConfig = { url: string; anonKey: string };

/** The anon key is publishable by design. Never put a service-role or secret key here. */
export function getSupabaseConfig(): SupabasePublicConfig | null {
  // Compatible avec les noms posés par Vercel / l’intégration Supabase.
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_PROJECT_URL)?.trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_KEY
  )?.trim();
  if (!url || !anonKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && parsed.hostname === "localhost")) return null;
    return { url: parsed.origin, anonKey };
  } catch { return null; }
}
