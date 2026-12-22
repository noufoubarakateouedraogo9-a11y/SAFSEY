/**
 * Traduit les erreurs Supabase Auth (inscription, connexion e-mail/mot de
 * passe, confirmation et récupération) en messages clairs et actionnables en
 * français. Les messages techniques restent connus du développeur via le code
 * d’erreur Supabase.
 */
const AUTH_UNAVAILABLE = "Le service de connexion est momentanément indisponible. Vérifiez votre connexion puis réessayez.";

export function authErrorMessage(error: unknown): string {
  if (!error) return "La connexion a échoué. Réessayez dans un instant.";
  const e = error as { code?: unknown; message?: unknown; status?: unknown; name?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const raw = typeof e.message === "string" ? e.message : "";
  const lower = raw.toLowerCase();

  if (code === "invalid_credentials" || /invalid login credentials/i.test(lower)) {
    return "Adresse e-mail ou mot de passe incorrect. Vérifiez vos informations ou utilisez « Mot de passe oublié ? ».";
  }
  if (code === "email_not_confirmed" || /email not confirmed/i.test(lower)) {
    return "Votre adresse e-mail n’est pas encore confirmée. Ouvrez le lien reçu par e-mail (vérifiez aussi les courriers indésirables), puis reconnectez-vous.";
  }
  if (code === "user_already_exists" || code === "email_exists" || /already registered|already been registered|user already exists/i.test(lower)) {
    return "Un compte existe déjà avec cette adresse e-mail. Connectez-vous ou réinitialisez votre mot de passe.";
  }
  if (code === "weak_password" || /password should be|weak password|password is too short/i.test(lower)) {
    return "Mot de passe trop faible : choisissez au moins 8 caractères, avec lettres et chiffres.";
  }
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || /rate limit|too many requests/i.test(lower)) {
    return "Trop de tentatives en peu de temps. Patientez quelques minutes avant de réessayer.";
  }
  if (code === "email_address_invalid" || /invalid email|unable to validate email/i.test(lower)) {
    return "Adresse e-mail invalide. Saisissez une adresse complète, par exemple nom@exemple.bf.";
  }
  if (code === "signup_disabled" || /signups? not allowed|signup is disabled/i.test(lower)) {
    return "Les nouvelles inscriptions sont momentanément fermées. Réessayez plus tard.";
  }
  if (code === "provider_disabled" || /provider is not enabled|unsupported provider/i.test(lower)) {
    return "Ce moyen de connexion n’est pas activé sur le service. Utilisez votre adresse e-mail et votre mot de passe.";
  }
  if (code === "otp_expired" || /link is invalid or has expired|expired/i.test(lower)) {
    return "Ce lien a expiré ou a déjà été utilisé. Demandez un nouveau lien et rouvrez-le dans le même navigateur.";
  }
  if (code === "same_password" || /should be different from the old password/i.test(lower)) {
    return "Choisissez un mot de passe différent de l’ancien.";
  }
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(lower)) {
    return "Connexion au service impossible. Vérifiez votre accès Internet puis réessayez.";
  }
  if (/redirect(_to)? .*not allowed|redirect_uri/i.test(lower)) {
    return "L’adresse de retour n’est pas autorisée par le service. Vérifiez les Redirect URLs configurées dans Supabase.";
  }
  if (/auth session missing/i.test(lower)) {
    return "Votre session a expiré. Reconnectez-vous.";
  }
  if (e.name === "AuthRetryableFetchError" || e.status === 0) return AUTH_UNAVAILABLE;
  if (raw && !/supabase|postgrest|jwt|token|json|http/i.test(raw)) return raw;
  return "La connexion a échoué. Vérifiez vos informations puis réessayez.";
}

/** Message court affiché dans /auth/finish selon le paramètre d’erreur du callback e-mail. */
export function callbackErrorMessage(code: string | null): string {
  switch ((code || "").toLowerCase()) {
    case "access_denied":
      return "La connexion a été annulée. Vous pouvez réessayer ou utiliser votre adresse e-mail.";
    case "email_not_confirmed":
      return "Votre adresse e-mail doit d’abord être confirmée. Ouvrez le lien reçu par e-mail.";
    case "link_expired":
    case "otp_expired":
      return "Ce lien de connexion a expiré. Demandez-en un nouveau.";
    case "unavailable":
      return AUTH_UNAVAILABLE;
    default:
      return "";
  }
}
