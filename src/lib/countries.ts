import { TIER_PRICES, type PlanTier } from "@/lib/plan";

/**
 * Catalogue des pays couverts par SAFSEY, devises et moyens de paiement.
 *
 *  - UEMOA (XOF) : Bénin, Burkina Faso, Côte d’Ivoire, Guinée-Bissau, Mali, Niger, Sénégal, Togo.
 *  - CEMAC (XAF) : Cameroun, Gabon, Guinée équatoriale, République centrafricaine,
 *                  République du Congo, Tchad.
 *  - Guinée (GNF) : Orange Money et Mobile Money local.
 *
 * Les tarifs de base sont exprimés en XOF (voir TIER_PRICES dans src/lib/plan.ts).
 * La conversion vers la devise du pays se fait via la table EXCHANGE_RATES
 * ci-dessous : modifier un taux suffit à mettre à jour tous les tarifs affichés,
 * les montants attendus dans les captures et les revenus de l’administration.
 */

export type CurrencyCode = "XOF" | "XAF" | "GNF";
export type ZoneId = "UEMOA" | "CEMAC" | "GUINEE";
export type PaymentMethod = "Orange Money" | "Wave" | "Mobile Money local";

export type Country = {
  code: string;
  name: string;
  currency: CurrencyCode;
  zone: ZoneId;
};

export const COUNTRIES: readonly Country[] = [
  { code: "BJ", name: "Bénin", currency: "XOF", zone: "UEMOA" },
  { code: "BF", name: "Burkina Faso", currency: "XOF", zone: "UEMOA" },
  { code: "CI", name: "Côte d’Ivoire", currency: "XOF", zone: "UEMOA" },
  { code: "GW", name: "Guinée-Bissau", currency: "XOF", zone: "UEMOA" },
  { code: "ML", name: "Mali", currency: "XOF", zone: "UEMOA" },
  { code: "NE", name: "Niger", currency: "XOF", zone: "UEMOA" },
  { code: "SN", name: "Sénégal", currency: "XOF", zone: "UEMOA" },
  { code: "TG", name: "Togo", currency: "XOF", zone: "UEMOA" },
  { code: "CM", name: "Cameroun", currency: "XAF", zone: "CEMAC" },
  { code: "GA", name: "Gabon", currency: "XAF", zone: "CEMAC" },
  { code: "GQ", name: "Guinée équatoriale", currency: "XAF", zone: "CEMAC" },
  { code: "CF", name: "République centrafricaine", currency: "XAF", zone: "CEMAC" },
  { code: "CG", name: "République du Congo", currency: "XAF", zone: "CEMAC" },
  { code: "TD", name: "Tchad", currency: "XAF", zone: "CEMAC" },
  { code: "GN", name: "Guinée", currency: "GNF", zone: "GUINEE" },
] as const;

/** Pays par défaut pour les anciens comptes créés avant le champ Pays. */
export const DEFAULT_COUNTRY = "BF";

export const CURRENCIES: Record<CurrencyCode, { code: CurrencyCode; label: string; name: string }> = {
  XOF: { code: "XOF", label: "FCFA", name: "Franc CFA (UEMOA)" },
  XAF: { code: "XAF", label: "FCFA", name: "Franc CFA (CEMAC)" },
  GNF: { code: "GNF", label: "GNF", name: "Franc guinéen" },
};

export const ZONE_INFO: Record<ZoneId, { label: string; currency: CurrencyCode }> = {
  UEMOA: { label: "UEMOA — FCFA (XOF)", currency: "XOF" },
  CEMAC: { label: "CEMAC — FCFA (XAF)", currency: "XAF" },
  GUINEE: { label: "Guinée — GNF", currency: "GNF" },
};

export const ZONE_ORDER: readonly ZoneId[] = ["UEMOA", "CEMAC", "GUINEE"];

/** Pays regroupés par zone, prêts pour les listes déroulantes d’inscription. */
export const COUNTRY_GROUPS = ZONE_ORDER.map((zone) => ({
  id: zone,
  label: ZONE_INFO[zone].label,
  currency: ZONE_INFO[zone].currency,
  countries: COUNTRIES.filter((country) => country.zone === zone),
}));

const normalizeKey = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Recherche un pays par code ISO (BF, GN…) ou par nom (« Guinée », « Côte d’Ivoire »). */
export function findCountry(value: string | null | undefined): Country | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const byCode = COUNTRIES.find((country) => country.code === upper);
  if (byCode) return byCode;
  const key = normalizeKey(raw);
  return COUNTRIES.find((country) => normalizeKey(country.name) === key) ?? null;
}

/** Code pays valide ou pays par défaut (Burkina Faso) pour les anciennes données. */
export function normalizeCountry(value: string | null | undefined): string {
  return findCountry(value)?.code ?? DEFAULT_COUNTRY;
}

/** Retourne le code pays correspondant à une saisie, ou null si elle est inconnue. */
export function countryFromInput(value: unknown): string | null {
  return typeof value === "string" ? findCountry(value)?.code ?? null : null;
}

export function countryByCode(value: string | null | undefined): Country {
  return findCountry(typeof value === "string" ? value.toUpperCase() : "") ?? COUNTRIES.find((country) => country.code === DEFAULT_COUNTRY)!;
}

export function countryName(value: string | null | undefined): string {
  return countryByCode(value).name;
}

export function normalizeCurrency(value: unknown): CurrencyCode {
  return value === "XAF" || value === "GNF" || value === "XOF" ? value : "XOF";
}

export function currencyOfCountry(countryCode: string | null | undefined): CurrencyCode {
  return countryByCode(countryCode).currency;
}

export function zoneOfCountry(countryCode: string | null | undefined): ZoneId {
  return countryByCode(countryCode).zone;
}

/* ---------------- Conversion configurable ---------------- */

/**
 * Table de conversion configurable : 1 XOF = taux dans la devise cible.
 *  - XOF / XAF : parité fixe (1 EUR = 655,957 FCFA).
 *  - GNF : taux indicatif 1 XOF = 14,5 GNF. Ajustez GNF_PER_XOF selon le cours.
 */
export const GNF_PER_XOF = 14.5;
export const EXCHANGE_RATES: Record<CurrencyCode, number> = {
  XOF: 1,
  XAF: 1,
  GNF: GNF_PER_XOF,
};

/**
 * Arrondi appliqué après conversion (multiple le plus proche, arrondi supérieur
 * pour ne jamais sous-facturer). En GNF, les montants tombent sur des multiples
 * de 500 : 5 500 / 7 500 / 10 500 / 14 500 GNF.
 */
export const ROUNDING_STEP: Record<CurrencyCode, number> = { XOF: 1, XAF: 1, GNF: 500 };

export function convertFromXof(amountXof: number, currency: CurrencyCode): number {
  const rate = EXCHANGE_RATES[currency] ?? 1;
  const step = ROUNDING_STEP[currency] ?? 1;
  const raw = amountXof * rate;
  return step > 1 ? Math.ceil(raw / step) * step : Math.round(raw);
}

/** Conversion inverse (devise locale → XOF) pour consolider les revenus admin. */
export function convertToXof(amount: number, currency: CurrencyCode): number {
  const rate = EXCHANGE_RATES[currency] ?? 1;
  return Math.round((Number(amount) || 0) / rate);
}

export function formatNumber(amount: number): string {
  return Math.round(Number(amount) || 0).toLocaleString("fr-FR");
}

export function formatMoney(amount: number, currency: CurrencyCode = "XOF", withCode = false): string {
  const info = CURRENCIES[currency] ?? CURRENCIES.XOF;
  const suffix = withCode && info.label !== info.code ? ` (${info.code})` : "";
  return `${formatNumber(amount)} ${info.label}${suffix}`;
}

/** Montant mensuel dans la devise du pays (Standard ou Premium, selon le genre). */
export function priceForCountry(
  countryCode: string | null | undefined,
  gender?: string,
  tier: PlanTier = "standard",
): number {
  const base = gender === "female" ? TIER_PRICES[tier].female : TIER_PRICES[tier].male;
  return convertFromXof(base, currencyOfCountry(countryCode));
}

/** Supplément mensuel Premium par rapport à Standard, dans la devise du pays. */
export function upgradePriceForCountry(countryCode: string | null | undefined, gender?: string): number {
  return Math.max(0, priceForCountry(countryCode, gender, "premium") - priceForCountry(countryCode, gender, "standard"));
}

/* ---------------- Moyens de paiement ---------------- */

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["Orange Money", "Wave", "Mobile Money local"] as const;

/**
 * Moyens proposés selon la zone :
 *  - UEMOA / CEMAC (XOF / XAF) : Orange Money, Wave et Mobile Money local (dépôt manuel).
 *  - Guinée (GNF) : Orange Money et Mobile Money local (dépôt manuel).
 */
export const ZONE_METHODS: Record<ZoneId, readonly PaymentMethod[]> = {
  UEMOA: ["Orange Money", "Wave", "Mobile Money local"],
  CEMAC: ["Orange Money", "Wave", "Mobile Money local"],
  GUINEE: ["Orange Money", "Mobile Money local"],
};

export function paymentMethodsForCountry(countryCode: string | null | undefined): readonly PaymentMethod[] {
  return ZONE_METHODS[zoneOfCountry(countryCode)];
}

export function isPaymentMethodAllowed(countryCode: string | null | undefined, method: string): method is PaymentMethod {
  return (paymentMethodsForCountry(countryCode) as readonly string[]).includes(method);
}

export function methodHint(method: PaymentMethod, countryCode?: string | null): string {
  if (method === "Mobile Money local") {
    return `Dépôt manuel depuis votre opérateur mobile local${countryCode ? ` (${countryName(countryCode)})` : ""} : choisissez « Mobile Money local » uniquement si Wave ou Orange Money n’est pas disponible.`;
  }
  if (method === "Wave") return "Dépôt Wave vers le numéro indiqué, puis capture du message de paiement.";
  return "Dépôt Orange Money vers le numéro indiqué, puis capture du message de paiement.";
}

/* ---------------- Détection de devise dans l’OCR ---------------- */

/**
 * Vérifie que la devise attendue figure sur la capture.
 *  - true  : la devise attendue est reconnue ;
 *  - false : une autre devise est clairement lisible (incohérence → refus) ;
 *  - null  : aucune devise lisible (doute → vérification manuelle).
 */
export function currencyMatch(text: string, currency: CurrencyCode): boolean | null {
  const upper = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const has = (pattern: RegExp) => pattern.test(upper);
  const fcfa = /\bFCFA\b/.test(upper) || /F\s*CFA/.test(upper) || has(/\bXOF\b/) || has(/\bXAF\b/) || has(/\bCFA\b/);
  const gnf = has(/\bGNF\b/) || has(/\bFG\b/) || has(/\bFRANCS?\s+GUINEENS?\b/);
  const other = has(/\bEUR\b/) || has(/\bUSD\b/) || upper.includes("€") || upper.includes("$");
  if (currency === "GNF") {
    if (gnf) return true;
    if (fcfa || other) return false;
    return null;
  }
  if (fcfa) return true;
  if (gnf || other) return false;
  return null;
}
