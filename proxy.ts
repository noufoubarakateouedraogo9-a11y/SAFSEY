import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

/**
 * Rafraîchit la session Supabase (cookies PKCE httpOnly) à chaque navigation
 * et à chaque rechargement de page. Indispensable sur Vercel pour que le
 * membre reste connecté après un rafraîchissement ou un retour sur le site.
 */
export async function proxy(request: NextRequest) {
  const config = getSupabaseConfig();
  if (!config) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(items) {
        items.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        items.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  try {
    // getUser() valide le jeton auprès de Supabase et déclenche le refresh du
    // refresh token si nécessaire ; les nouveaux cookies sont reportés ci-dessus.
    await supabase.auth.getUser();
  } catch { /* hors ligne : la page suivante gère l’état visiteur */ }

  return response;
}

export const config = {
  matcher: [
    // Toutes les pages et routes /auth, sauf fichiers statiques et images.
    "/((?!_next/static|_next/image|api/|favicon.ico|icon-|apple-icon|sw.js|manifest.webmanifest|profiles/|.*\\.(?:png|jpe?g|webp|svg|ico|woff2?)$).*)",
  ],
};
