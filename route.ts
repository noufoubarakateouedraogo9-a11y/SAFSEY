import { NextRequest, NextResponse } from "next/server";
import { callbackErrorMessage } from "@/lib/authMessages";
import { getCallbackSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  return value;
}

/**
 * Origine publique réelle de la requête : Vercel et les reverse proxies
 * exposent le domaine public dans x-forwarded-host / x-forwarded-proto, tandis
 * que nextUrl peut contenir 0.0.0.0 en interne.
 */
function publicOrigin(request: NextRequest) {
  const current = request.nextUrl;
  const forwardedHost = (request.headers.get("x-forwarded-host") || "").split(",")[0].trim();
  const hostHeader = (request.headers.get("host") || "").trim();
  const host = forwardedHost || hostHeader || current.host;
  if (!/^(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::\d{1,5})?$/i.test(host) || host.includes("..")) {
    return current.origin;
  }
  const forwardedProto = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase();
  const proto = forwardedProto === "https" ? "https" : forwardedProto === "http" ? "http" :
    current.protocol === "https:" ? "https" :
      /^(localhost|127\.0\.0\.1)(?::|$)/i.test(host) ? "http" : "https";
  return `${proto}://${host}`;
}

type TokenType = "signup" | "recovery" | "invite" | "magiclink" | "email_change" | "email";

/** Confirmation d’e-mail, récupération et changement d’adresse : code PKCE échangé côté serveur. */
export async function GET(request: NextRequest) {
  const current = request.nextUrl;
  const origin = publicOrigin(request);
  const next = safeNext(current.searchParams.get("next"));
  const finishUrl = new URL("/auth/finish", origin);
  finishUrl.searchParams.set("next", next);
  const response = NextResponse.redirect(finishUrl, { headers: { "Cache-Control": "private, no-store" } });

  const fail = (message: string) => {
    const url = new URL("/auth/finish", origin);
    url.searchParams.set("next", next);
    url.searchParams.set("error", message);
    response.headers.set("Location", url.toString());
    // Conserve d’éventuels cookies d’auth déjà posés/effacés par Supabase.
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };

  const providerError = current.searchParams.get("error") || current.searchParams.get("error_code");
  if (providerError) {
    const code = providerError.toLowerCase();
    return fail(callbackErrorMessage(code) ||
      (code === "access_denied" ? "Connexion annulée. Vous pouvez réessayer." : "La connexion a été refusée par le service. Réessayez."));
  }

  const client = getCallbackSupabase(request, response);
  if (!client) return fail("Le service de connexion n’est pas configuré sur ce site. Réessayez dans un instant.");

  try {
    const code = current.searchParams.get("code");
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) {
        const lower = error.message.toLowerCase();
        const message = /expired|invalid|not valid/i.test(lower)
          ? "Ce lien de connexion a expiré ou a déjà été utilisé. Demandez un nouveau lien."
          : "Connexion Supabase impossible. Vérifiez votre connexion puis réessayez.";
        return fail(message);
      }
      return response;
    }

    const tokenHash = current.searchParams.get("token_hash");
    const tokenType = current.searchParams.get("type") as TokenType | null;
    if (tokenHash && tokenType && ["signup", "recovery", "invite", "magiclink", "email_change", "email"].includes(tokenType)) {
      const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: tokenType });
      if (error) return fail("Ce lien a expiré ou n’est pas valide. Demandez un nouveau lien.");
      return response;
    }

    return fail("Lien expiré ou invalide. Réessayez la connexion.");
  } catch {
    return fail("La connexion a échoué. Vérifiez votre accès Internet puis réessayez.");
  }
}
