"use client";

import { LOCAL_CHANGE, runScheduler } from "@/lib/localStore";

/** Événement émis quand un profil vient d’envoyer un message. */
export const MESSAGES_EVENT = "noir-messages";

/**
 * Horloge persistante des conversations. Les échéances sont stockées dans
 * localStorage : fermer l’onglet ne perd rien, et au retour les messages en
 * retard sont envoyés (une heure après l’inscription, dix minutes après une
 * réponse). Le minuteur ne fait que vérifier l’échéance, il ne recompte jamais.
 */
export function startMessageEngine() {
  const tick = () => {
    try {
      const { sent, accepted, purged } = runScheduler();
      if (!sent && !accepted && !purged) return;
      // Toute évolution (message, amitié acceptée, éphémère supprimé) rafraîchit l’interface.
      window.dispatchEvent(new Event(LOCAL_CHANGE));
      if (sent) window.dispatchEvent(new Event(MESSAGES_EVENT));
    } catch {
      // Stockage indisponible ou données en cours de réécriture : nouvel essai au prochain tick.
    }
  };
  tick();
  const timer = window.setInterval(() => { if (!document.hidden) tick(); }, 15_000);
  const onVisible = () => { if (!document.hidden) tick(); };
  window.addEventListener("focus", onVisible);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", onVisible);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
