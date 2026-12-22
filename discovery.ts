import type { FeedCard } from "@/lib/types";

export type DiscoveryCriteria = {
  /** Recherche par nom (insensible aux accents, à la casse et aux espaces). */
  query?: string;
  /** Âge exact saisi dans le champ dédié (18–80). Vide = aucun filtre d’âge exact. */
  exactAge?: number | string | null;
  minAge?: number;
  maxAge?: number;
  gender?: "all" | "male" | "female";
  location?: string;
};

/** Normalise un texte pour comparer noms et lieux sans tenir compte des accents. */
export const normalizeText = (value: string) => value
  .trim()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase();

/** Retourne l’âge exact saisi s’il est valide (entier entre 18 et 80), sinon null. */
export function parseExactAge(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const text = typeof value === "number" ? String(value) : String(value).trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  const age = Number(text);
  return Number.isInteger(age) && age >= 18 && age <= 80 ? age : null;
}

function hasExactAgeInput(value: DiscoveryCriteria["exactAge"]) {
  if (value === null || value === undefined) return false;
  return typeof value === "number" ? Number.isFinite(value) : String(value).trim() !== "";
}

/**
 * Applique la recherche par nom et le filtre par âge exact (accessibles à tous,
 * visiteurs compris) en plus des préférences de découverte.
 *
 * - Un âge exact valide remplace la plage âge min./max. ; une valeur hors plage
 *   ne laisse passer aucun profil.
 * - Les publications du membre (isOwn) restent dans le fil, mais suivent aussi
 *   la recherche par nom et l’âge exact lorsqu’ils sont renseignés.
 */
export function filterDiscoveryCards(cards: FeedCard[], criteria: DiscoveryCriteria = {}): FeedCard[] {
  const needle = normalizeText(criteria.query ?? "");
  const exactInput = hasExactAgeInput(criteria.exactAge);
  const exact = exactInput ? parseExactAge(criteria.exactAge) : null;
  const minAge = criteria.minAge ?? 18;
  const maxAge = criteria.maxAge ?? 80;
  const gender = criteria.gender ?? "all";
  const location = normalizeText(criteria.location ?? "");

  return cards.filter(({ user, isOwn }) => {
    const matchesName = !needle || normalizeText(user.name).includes(needle);
    if (isOwn) {
      const matchesOwnExact = !exactInput || (exact !== null && user.age === exact);
      return matchesName && matchesOwnExact;
    }
    const matchesAge = exactInput ? exact !== null && user.age === exact : user.age >= minAge && user.age <= maxAge;
    const matchesGender = gender === "all" || user.gender === gender;
    const userLocation = normalizeText([user.quartier, user.city].filter(Boolean).join(", "));
    const matchesLocation = !location || userLocation.includes(location);
    return matchesName && matchesAge && matchesGender && matchesLocation;
  });
}
