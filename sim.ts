/**
 * Paramètres de simulation, uniquement destinés aux tests.
 *
 * En production, les délais sont ceux demandés : 60 minutes avant le premier
 * message, 30 minutes avant chaque réponse. `?test=fast` (ou le mode test de
 * l’administration) accélère l’horloge sans modifier les messages ni les règles.
 */
const KEY = "noir.test.speed";
const MAX_SPEED = 720;

export const FIRST_MESSAGE_DELAY = 60 * 60 * 1000;
export const REPLY_DELAY = 30 * 60 * 1000;
/** Délai avant qu’un message envoyé soit marqué « Vu » (affiché aux membres Premium). */
export const READ_RECEIPT_DELAY = 2 * 60 * 1000;
/** Délai avant qu’un profil du catalogue accepte une demande d’amitié. */
export const FRIEND_ACCEPT_DELAY = 8 * 1000;

export function clockSpeed() {
  try {
    const value = Number(window.localStorage.getItem(KEY));
    return Number.isFinite(value) && value > 1 ? Math.min(MAX_SPEED, Math.round(value)) : 1;
  } catch {
    return 1;
  }
}

export function setClockSpeed(speed: number) {
  try {
    const value = Math.min(MAX_SPEED, Math.max(1, Math.round(speed)));
    if (value === 1) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(value));
  } catch { /* stockage indisponible : délais normaux */ }
}

/** Applique `?test=fast` / `?test=normal` puis nettoie l’URL. */
export function applyTestModeFromUrl() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const mode = url.searchParams.get("test");
  if (mode !== "fast" && mode !== "normal" && mode !== "off") return;
  setClockSpeed(mode === "fast" ? 120 : 1);
  url.searchParams.delete("test");
  window.history.replaceState(null, "", url.toString());
}

export function scaledDelay(ms: number) {
  return Math.max(1000, Math.round(ms / clockSpeed()));
}
