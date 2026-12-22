import assert from "node:assert/strict";
import { getSupabaseConfig } from "../src/lib/supabase/config";
import { billingFromRow, fallbackBilling } from "../src/lib/supabase/subscription";
import { DAY, FREE_DAYS_PER_MONTH, PAID_PERIOD_DAYS, canInteract, hasPremium, planStatus, priceFor, normalizeTier, EPHEMERAL_HOURS } from "../src/lib/plan";

async function check() {
  const before = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  assert.equal(getSupabaseConfig(), null);

  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co/";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_example";
  assert.equal(getSupabaseConfig()?.url, "https://example.supabase.co");

  const now = Date.parse("2026-01-01T00:00:00.000Z");

  // A new row starts with a 1-day discovery trial (read-only).
  const trial = billingFromRow({ status: "trial", expires_at: new Date(now + DAY).toISOString() }, now);
  assert.equal(trial.status, "trial");
  assert.equal(trial.plan, "trial");
  assert.equal(trial.tier, "standard");
  assert.equal(trial.daysLeft, 1);
  assert.equal(trial.freeDays, FREE_DAYS_PER_MONTH);

  // An explicit locked row requires payment.
  const locked = billingFromRow({ status: "locked", expires_at: new Date(now).toISOString() }, now);
  assert.equal(locked.status, "locked");
  assert.equal(locked.plan, "locked");
  assert.equal(locked.daysLeft, 0);
  assert.equal(locked.freeDays, FREE_DAYS_PER_MONTH);
  assert.equal(locked.source, "supabase");

  // A paid month credits 30 days + 3 free days; Standard by default, Premium when stored.
  assert.equal(PAID_PERIOD_DAYS, 33);
  const active = billingFromRow({ status: "active", expires_at: new Date(now + PAID_PERIOD_DAYS * DAY).toISOString() }, now);
  assert.equal(active.status, "active");
  assert.equal(active.plan, "paid");
  assert.equal(active.tier, "standard");
  assert.equal(active.daysLeft, PAID_PERIOD_DAYS);
  const premium = billingFromRow({ status: "active", tier: "premium", expires_at: new Date(now + PAID_PERIOD_DAYS * DAY).toISOString() }, now);
  assert.equal(premium.tier, "premium");
  assert.equal(premium.status, "active");
  assert.equal(billingFromRow({ status: "active", tier: "gold", expires_at: new Date(now + DAY).toISOString() }, now).tier, "standard");
  assert.equal(normalizeTier("premium"), "premium");
  assert.equal(normalizeTier(undefined), "standard");

  const expired = billingFromRow({ status: "active", expires_at: new Date(now - DAY).toISOString() }, now);
  assert.equal(expired.status, "expired");
  assert.equal(expired.plan, "locked");
  assert.equal(expired.daysLeft, 0);

  // An unreadable expiry is never treated as active.
  assert.equal(billingFromRow({ status: "active", expires_at: "not-a-date" }, now).status, "expired");

  // No Supabase table: the local 1-day trial still applies, then locks.
  const fallbackTrial = fallbackBilling(new Date(now).toISOString(), now);
  assert.equal(fallbackTrial.status, "trial");
  assert.equal(fallbackTrial.tier, "standard");
  assert.equal(fallbackTrial.source, "fallback");
  assert.equal(fallbackTrial.daysLeft, 1);
  const fallbackLocked = fallbackBilling(new Date(now - 2 * DAY).toISOString(), now);
  assert.equal(fallbackLocked.status, "locked");
  assert.equal(fallbackLocked.daysLeft, 0);

  // Access rule: only a paid active subscription unlocks interactions; the discovery day is read-only.
  assert.equal(canInteract("trial"), false);
  assert.equal(canInteract("locked"), false);
  assert.equal(canInteract("expired"), false);
  assert.equal(canInteract("active"), true);
  assert.equal(hasPremium("active", "standard"), false);
  assert.equal(hasPremium("active", "premium"), true);
  assert.equal(hasPremium("trial", "premium"), false);
  assert.equal(hasPremium("expired", "premium"), false);
  assert.equal(planStatus({ plan: "trial", planExpiresAt: new Date(now + DAY).toISOString() }, now), "trial");
  assert.equal(planStatus({ plan: "trial", planExpiresAt: new Date(now - DAY).toISOString() }, now), "expired");
  assert.equal(planStatus({ plan: "locked", planExpiresAt: null }, now), "locked");
  assert.equal(planStatus({ plan: "paid", planExpiresAt: new Date(now + DAY).toISOString() }, now), "active");
  assert.equal(planStatus({ plan: "paid", planExpiresAt: new Date(now - DAY).toISOString() }, now), "expired");

  // Pricing per gender and tier (FCFA per month).
  assert.equal(priceFor("male", "standard"), 500);
  assert.equal(priceFor("female", "standard"), 350);
  assert.equal(priceFor("male", "premium"), 1000);
  assert.equal(priceFor("female", "premium"), 700);
  assert.equal(priceFor("other", "standard"), 500);
  const ephemeralChoices: readonly number[] = EPHEMERAL_HOURS;
  assert.ok(ephemeralChoices.includes(24) && ephemeralChoices.includes(90 * 24) && ephemeralChoices[0] === 0);

  if (before.url) process.env.NEXT_PUBLIC_SUPABASE_URL = before.url; else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (before.key) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = before.key; else delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  console.log("OK: env optionnel, essai découverte lecture seule, Standard/Premium, tarifs.");
}
check().catch((error) => { console.error(error); process.exitCode = 1; });
