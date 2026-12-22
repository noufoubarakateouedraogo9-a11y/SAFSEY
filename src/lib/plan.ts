export const DAY = 86_400_000;
export const HOUR = 3_600_000;
/** Durée payée d’un mois d’abonnement. */
export const PLAN_DAYS = 30;
/** Jours offerts inclus dans chaque mois payé. */
export const FREE_DAYS_PER_MONTH = 3;
/** Période réellement créditée lors d’une activation : 30 jours + 3 offerts. */
export const PAID_PERIOD_DAYS = PLAN_DAYS + FREE_DAYS_PER_MONTH;
/** Journée de découverte accordée après l’inscription (sans interaction payante). */
export const TRIAL_DAYS = 1;
export const DEPOSIT_NUMBER = "65 88 28 44";
export const DEPOSIT_BENEFICIARY = "Noufou Barakate Ouédraogo";

export type AccessStatus = "visitor" | "trial" | "locked" | "active" | "expired" | "restricted" | "banned";
export type PlanTier = "standard" | "premium";

/**
 * Tarifs mensuels de base en XOF (zone UEMOA). Les pays CEMAC utilisent le XAF
 * à parité et la Guinée le GNF après conversion (voir src/lib/countries.ts).
 * Premium = Standard + 500 (H) / + 350 (F).
 */
export const TIER_PRICES: Record<PlanTier, { male: number; female: number }> = {
  standard: { male: 500, female: 350 },
  premium: { male: 1000, female: 700 },
};
/** Supplément mensuel pour passer de Standard à Premium. */
export const TIER_UPGRADE = { male: 500, female: 350 } as const;

export const TIER_LABELS: Record<PlanTier, string> = { standard: "Standard", premium: "Premium" };

/** Durées proposées pour les messages éphémères Premium (en heures). 0 = désactivé. */
export const EPHEMERAL_HOURS = [0, 24, 48, 72, 168, 720, 2160] as const;
export const EPHEMERAL_LABELS: Record<number, string> = {
  24: "24 h", 48: "48 h", 72: "72 h", 168: "7 jours", 720: "30 jours", 2160: "90 jours",
};

type Plan = { plan: string; planExpiresAt?: Date | string | null };

export function daysLeft(account: Plan, now = Date.now()) {
  const end = new Date(account.planExpiresAt ?? 0).getTime();
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - now) / DAY)) : 0;
}

/**
 * « trial »  : journée de découverte après l’inscription (consultation libre).
 * « locked » : jamais abonné ou essai terminé, paiement requis avant toute action.
 * « active » : abonnement payé en cours (Standard ou Premium).
 * « expired »: accès arrivé à échéance (essai ou abonnement).
 */
export function planStatus(account: Plan, now = Date.now()): "trial" | "locked" | "active" | "expired" {
  const end = new Date(account.planExpiresAt ?? 0).getTime();
  const running = Number.isFinite(end) && end > now;
  if (account.plan === "paid") return running ? "active" : "expired";
  if (account.plan === "trial") return running ? "trial" : "expired";
  return "locked";
}

export function accessStatus(account: (Plan & { active: boolean; restricted: boolean; banned: boolean }) | null): AccessStatus {
  if (!account) return "visitor";
  if (!account.active || account.banned) return "banned";
  if (account.restricted) return "restricted";
  return planStatus(account);
}

/**
 * Toute action (liker, écrire, demande d’amitié, partager, publier) exige un
 * abonnement payé actif. La journée de découverte et la consultation libre ne
 * donnent accès qu’à la lecture des profils.
 */
export function canInteract(status: ReturnType<typeof accessStatus>) {
  return status === "active";
}

/** Les fonctions Premium ne sont actives que pour un abonnement payé Premium en cours. */
export function hasPremium(status: ReturnType<typeof accessStatus>, tier?: string | null) {
  return status === "active" && tier === "premium";
}

export function normalizeTier(value: unknown): PlanTier {
  return value === "premium" ? "premium" : "standard";
}

export function priceFor(gender?: string, tier: PlanTier = "standard") {
  return gender === "female" ? TIER_PRICES[tier].female : TIER_PRICES[tier].male;
}

export function tierLabel(tier?: string | null) {
  return tier === "premium" ? "Premium" : "Standard";
}
