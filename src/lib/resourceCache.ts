"use client";

import { api } from "@/lib/client";

/**
 * Cache mémoire des réponses `/api/*` (profils, fil) partagé entre les écrans.
 *
 * Objectif : ouvrir un profil ou revenir sur Découvrir doit être instantané.
 * Les données applicatives vivent dans le navigateur ; la requête n’a donc pas
 * de latence réseau, mais le cycle montage + requête + rendu provoquait un
 * écran de chargement visible à chaque ouverture. Le cache est volontairement
 * de courte durée et vidé dès que le compte connecté change.
 */
const TTL_MS = 20_000;
const MAX_ENTRIES = 60;
type Entry = { at: number; data: unknown };
const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

export function readResourceCache<T>(path: string): T | undefined {
  const hit = entries.get(path);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL_MS) {
    entries.delete(path);
    return undefined;
  }
  return hit.data as T;
}

export function writeResourceCache(path: string, data: unknown) {
  entries.delete(path);
  entries.set(path, { at: Date.now(), data });
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

export function clearResourceCache() {
  entries.clear();
}

/** Précharge une réponse en arrière-plan, sans jamais lever d’erreur visible. */
export function prefetchResource<T>(path: string) {
  if (entries.has(path) || inflight.has(path)) return;
  const request = api<T>(path)
    .then((data) => { writeResourceCache(path, data); return data; })
    .catch(() => undefined)
    .finally(() => { inflight.delete(path); });
  inflight.set(path, request);
}
