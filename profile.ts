import type { LookingFor } from "@/lib/types";

/** Limites des centres d’intérêt enregistrés sur le profil. */
export const MAX_INTERESTS = 12;
export const MAX_INTEREST_LENGTH = 24;
export const MAX_INTERESTS_INPUT = 240;

/** Choix proposés pendant le parcours post-inscription et dans l’édition du profil. */
export const LOOKING_FOR_OPTIONS: { value: LookingFor; label: string; hint: string }[] = [
  { value: "serious", label: "Relation sérieuse", hint: "Construire quelque chose de stable, à deux." },
  { value: "marriage", label: "Mariage", hint: "Trouver la bonne personne pour la vie." },
  { value: "night", label: "Pour une nuit", hint: "Une rencontre sans lendemain, en toute complicité." },
  { value: "friendship", label: "Amitié", hint: "De nouvelles rencontres, sans pression." },
];

/** Suggestions affichées à l’étape « centres d’intérêt » (saisie libre en plus). */
export const INTEREST_SUGGESTIONS = [
  "Cuisine", "Voyage", "Commerçant", "Entrepreneur",
  "Musique", "Sport", "Lecture", "Mode",
  "Cinéma", "Danse", "Photographie", "Business",
  "Famille", "Nature", "Séries", "Restaurants",
  "Études", "Bénévolat",
];

export function isLookingFor(value: unknown): value is LookingFor {
  return typeof value === "string" && LOOKING_FOR_OPTIONS.some((option) => option.value === value);
}

export function lookingForLabel(value?: string | null) {
  return LOOKING_FOR_OPTIONS.find((option) => option.value === value)?.label ?? "";
}

/** Nettoie une liste de centres d’intérêt (tableau ou texte séparé par des virgules). */
export function normalizeInterests(value: unknown): string[] {
  const raw: string[] = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/[,;\n]/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const label = item.replace(/\s+/g, " ").trim().slice(0, MAX_INTEREST_LENGTH);
    if (label.length < 2) continue;
    const key = label.toLocaleLowerCase("fr");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(label);
    if (result.length >= MAX_INTERESTS) break;
  }
  return result;
}
