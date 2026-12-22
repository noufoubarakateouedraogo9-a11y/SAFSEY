"use client";

import { getBrowserSupabase } from "@/lib/supabase/client";
import { DAY, FREE_DAYS_PER_MONTH, PAID_PERIOD_DAYS, TRIAL_DAYS, normalizeTier, type PlanTier } from "@/lib/plan";

/**
 * L’abonnement est stocké dans Supabase, table public.subscriptions, clé
 * auth.uid(). Le navigateur n’utilise que la clé anon ; les politiques RLS
 * limitent chaque ligne à son propriétaire (voir supabase/schema.sql).
 *
 * Règle produit : les interactions nécessitent un abonnement payé actif.
 * Chaque mois payé crédite 30 jours + 3 jours offerts, soit 33 jours d’accès,
 * en formule Standard ou Premium.
 */
export type SubscriptionStatus = "trial" | "locked" | "active" | "expired";

export type SubscriptionRow = {
  user_id: string;
  status: SubscriptionStatus;
  plan: "trial" | "locked" | "paid";
  tier?: string | null;
  started_at: string;
  expires_at: string;
  updated_at: string;
};

export type BillingState = {
  status: SubscriptionStatus;
  plan: "trial" | "locked" | "paid";
  tier: PlanTier;
  expiresAt: string;
  daysLeft: number;
  freeDays: number;
  source: "supabase" | "fallback";
};

export class SubscriptionError extends Error {
  constructor(message: string, public code = "subscription_unavailable") { super(message); }
}

const ROW_COLUMNS = "status, plan, tier, expires_at, started_at, updated_at, user_id";
const LEGACY_COLUMNS = "status, plan, expires_at, started_at, updated_at, user_id";

function clientOrThrow() {
  const client = getBrowserSupabase();
  if (!client) throw new SubscriptionError("Le service d’abonnement est momentanément indisponible.", "supabase_missing");
  return client;
}

function isMissingTable(error: { code?: string; message?: string } | null) {
  return error?.code === "42P01" || error?.code === "PGRST205" || /relation .*subscriptions.* does not exist/i.test(error?.message || "");
}

function isMissingTier(error: { code?: string; message?: string } | null) {
  return error?.code === "42703" || error?.code === "PGRST204" || /column .*tier.* does not exist|could not find the 'tier' column/i.test(error?.message || "");
}

export function billingFromRow(row: Pick<SubscriptionRow, "status" | "expires_at"> & { tier?: string | null }, now = Date.now()): BillingState {
  const end = Date.parse(row.expires_at);
  const expiresAt = Number.isFinite(end) ? new Date(end).toISOString() : new Date(now).toISOString();
  const daysLeft = Number.isFinite(end) ? Math.max(0, Math.ceil((end - now) / DAY)) : 0;
  const running = Number.isFinite(end) && end > now;
  const status: SubscriptionStatus = row.status === "active" ? (running ? "active" : "expired") :
    row.status === "trial" ? (running ? "trial" : "expired") : "locked";
  const tier = normalizeTier(row.tier);
  return {
    status,
    plan: status === "active" ? "paid" : status === "trial" ? "trial" : "locked",
    tier,
    expiresAt,
    daysLeft,
    freeDays: FREE_DAYS_PER_MONTH,
    source: "supabase",
  };
}

/**
 * Repli quand l’abonnement Supabase est momentanément illisible : le compte
 * conserve sa journée de découverte calculée depuis l’inscription, puis se verrouille.
 */
export function fallbackBilling(createdAt?: string | null, now = Date.now()): BillingState {
  const start = Date.parse(createdAt ?? "");
  const end = (Number.isFinite(start) ? start : now) + TRIAL_DAYS * DAY;
  const running = end > now;
  return {
    status: running ? "trial" : "locked",
    plan: running ? "trial" : "locked",
    tier: "standard",
    expiresAt: new Date(end).toISOString(),
    daysLeft: Math.max(0, Math.ceil((end - now) / DAY)),
    freeDays: FREE_DAYS_PER_MONTH,
    source: "fallback",
  };
}

export async function getSubscription(userId: string): Promise<BillingState> {
  const client = clientOrThrow();
  let result = await client
    .from("subscriptions")
    .select(ROW_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle<SubscriptionRow>();
  if (result.error && isMissingTier(result.error)) {
    // Compatibilité avec une table créée avant l’arrivée des formules.
    result = await client
      .from("subscriptions")
      .select(LEGACY_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle<SubscriptionRow>();
  }
  const { data, error } = result;

  if (error) {
    if (isMissingTable(error)) {
      throw new SubscriptionError(
        "La table Supabase « subscriptions » est absente. Exécutez le fichier supabase/schema.sql dans l’éditeur SQL Supabase.",
        "subscription_table_missing",
      );
    }
    throw new SubscriptionError(`Statut d’abonnement indisponible : ${error.message}`, "subscription_read_failed");
  }
  if (!data) {
    // Première connexion : journée de découverte de 1 jour, puis abonnement requis.
    const nowIso = new Date().toISOString();
    const trialEnd = new Date(Date.now() + TRIAL_DAYS * DAY).toISOString();
    let created = await client
      .from("subscriptions")
      .insert({ user_id: userId, status: "trial", plan: "trial", tier: "standard", started_at: nowIso, expires_at: trialEnd })
      .select(ROW_COLUMNS)
      .single<SubscriptionRow>();
    if (created.error && isMissingTier(created.error)) {
      created = await client
        .from("subscriptions")
        .insert({ user_id: userId, status: "trial", plan: "trial", started_at: nowIso, expires_at: trialEnd })
        .select(LEGACY_COLUMNS)
        .single<SubscriptionRow>();
    }
    if (created.error) {
      if (isMissingTable(created.error)) {
        throw new SubscriptionError(
          "La table Supabase « subscriptions » est absente. Exécutez le fichier supabase/schema.sql dans l’éditeur SQL Supabase.",
          "subscription_table_missing",
        );
      }
      throw new SubscriptionError(`Création de l’abonnement impossible : ${created.error.message}`, "subscription_insert_failed");
    }
    return billingFromRow(created.data);
  }
  return billingFromRow(data);
}

/**
 * Active un mois payé (30 jours + 3 jours offerts) dans la formule choisie.
 * Si un abonnement est encore actif, la période restante est conservée.
 */
export async function activateSubscription(userId: string, tier: PlanTier = "standard", days = PAID_PERIOD_DAYS, now = Date.now()): Promise<BillingState> {
  const client = clientOrThrow();
  const current = await getSubscription(userId);
  const currentEnd = Date.parse(current.expiresAt);
  const stillRunning = current.status === "active" || current.status === "trial";
  const base = stillRunning && Number.isFinite(currentEnd) ? Math.max(now, currentEnd) : now;
  const expiresAt = new Date(base + days * DAY).toISOString();
  const { data, error } = await client
    .from("subscriptions")
    .update({ status: "active", plan: "paid", tier, expires_at: expiresAt, updated_at: new Date(now).toISOString() })
    .eq("user_id", userId)
    .select(ROW_COLUMNS)
    .single<SubscriptionRow>();
  if (error) {
    if (isMissingTier(error)) {
      throw new SubscriptionError(
        "La colonne « tier » manque dans la table subscriptions. Réexécutez supabase/schema.sql dans l’éditeur SQL Supabase.",
        "subscription_tier_missing",
      );
    }
    throw new SubscriptionError(`Activation de l’abonnement impossible : ${error.message}`, "subscription_update_failed");
  }
  return billingFromRow(data, now);
}
