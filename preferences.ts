"use client";

import { deviceKey } from "@/lib/theme";
import { pushDiscoveryPrefs } from "@/lib/publicProfiles";
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark" | "system";
export type Preferences = {
  theme: Theme;
  autoplay: boolean;
  reducedMotion: boolean;
  messages: boolean;
  matches: boolean;
};
export type Filters = {
  gender: "all" | "male" | "female";
  minAge: number;
  maxAge: number;
  location: string;
  /** Recherche par nom (accessible à tous, visiteurs compris). */
  query: string;
  /** Âge exact (18–80) ou null : remplace la plage âge min./max. */
  exactAge: number | null;
};
export const defaultFilters: Filters = { gender: "all", minAge: 18, maxAge: 80, location: "", query: "", exactAge: null };
const defaults: Preferences = { theme: "light", autoplay: true, reducedMotion: false, messages: true, matches: true };
const eventName = "noir-preferences";
const memory = new Map<string, string>();

function read(key: string) {
  if (memory.has(key)) return memory.get(key)!;
  try { return localStorage.getItem(key) ?? ""; }
  catch { return ""; }
}
function save(key: string, value: object) {
  const serialized = JSON.stringify(value);
  try { localStorage.setItem(key, serialized); memory.delete(key); }
  catch { memory.set(key, serialized); }
  window.dispatchEvent(new Event(eventName));
}
function parse(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}
function preferences(raw: string): Preferences {
  const p = parse(raw);
  const prefs = { ...defaults };
  if (p.theme === "light" || p.theme === "dark" || p.theme === "system") prefs.theme = p.theme;
  for (const key of ["autoplay", "reducedMotion", "messages", "matches"] as const) {
    if (typeof p[key] === "boolean") prefs[key] = p[key];
  }
  return prefs;
}
function subscribe(listener: () => void) {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}
const serverValue = () => "";

export function useDevicePreferences() {
  const raw = useSyncExternalStore(subscribe, () => read(deviceKey), serverValue);
  return preferences(raw);
}

export function updatePreferences(change: Partial<Preferences>) {
  const next = { ...preferences(read(deviceKey)), ...change };
  save(deviceKey, next);
  apply(next);
}

const discoveryKey = (userId?: number) => `noir.discovery.${userId || 0}`;
const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Borne les filtres de découverte relus du stockage local ou de la fiche Supabase. */
function sanitizeFilters(p: Record<string, unknown>): Filters {
  const min = Number.isInteger(p.minAge) && (p.minAge as number) >= 18 && (p.minAge as number) <= 80 ? p.minAge as number : 18;
  const exact = Number.isInteger(p.exactAge) && (p.exactAge as number) >= 18 && (p.exactAge as number) <= 80 ? p.exactAge as number : null;
  return {
    gender: p.gender === "male" || p.gender === "female" ? p.gender : "all",
    minAge: min,
    maxAge: Number.isInteger(p.maxAge) && (p.maxAge as number) >= min && (p.maxAge as number) <= 80 ? p.maxAge as number : 80,
    location: typeof p.location === "string" ? p.location.slice(0, 60) : "",
    query: typeof p.query === "string" ? p.query.slice(0, 40) : "",
    exactAge: exact,
  };
}

/**
 * Filtres de découverte actuellement enregistrés sur cet appareil pour ce
 * compte (utilisés pour les recopier sur la fiche Supabase).
 */
export function localDiscoveryFilters(userId: number): Filters {
  return sanitizeFilters(parse(read(discoveryKey(userId))));
}

/**
 * Applique les préférences de découverte enregistrées sur la fiche Supabase du
 * membre (retrouvées sur un autre appareil) au stockage local de CE compte.
 * Sans préférence distante, les filtres locaux existants sont conservés.
 */
export function hydrateDiscovery(userId: number, discovery: unknown) {
  if (!userId || !discovery || typeof discovery !== "object" || Array.isArray(discovery)) return;
  save(discoveryKey(userId), sanitizeFilters(discovery as Record<string, unknown>));
}

export function useDiscovery(userId?: number, publicId?: string) {
  const key = discoveryKey(userId);
  const raw = useSyncExternalStore(subscribe, () => read(key), serverValue);
  const filters = sanitizeFilters(parse(raw));
  const setFilters = (value: Filters) => {
    save(key, value);
    // Mémorise aussi les préférences sur la fiche Supabase du compte connecté.
    if (publicId && UUID_LIKE.test(publicId)) void pushDiscoveryPrefs(publicId, value);
  };
  return { filters, setFilters };
}

function apply(p: Preferences) {
  const dark = p.theme === "dark" || (p.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.motion = p.reducedMotion ? "reduce" : "allow";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#101011" : "#ffffff");
}

export function observeAppearance() {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const sync = () => apply(preferences(read(deviceKey)));
  sync();
  const stop = subscribe(sync);
  media.addEventListener("change", sync);
  return () => { stop(); media.removeEventListener("change", sync); };
}
