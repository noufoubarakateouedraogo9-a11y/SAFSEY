import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import * as local from "../src/lib/localStore";
import { filterDiscoveryCards, normalizeText, parseExactAge } from "../src/lib/discovery";
import { DAY, HOUR, FREE_DAYS_PER_MONTH, PAID_PERIOD_DAYS, canInteract, hasPremium, planStatus, priceFor } from "../src/lib/plan";
import {
  COUNTRIES, COUNTRY_GROUPS, convertFromXof, convertToXof, countryByCode, currencyMatch, formatMoney,
  isPaymentMethodAllowed, normalizeCountry, paymentMethodsForCountry, priceForCountry,
} from "../src/lib/countries";
import { captureHash } from "../src/lib/captureHash";
import { amountMatches } from "../src/lib/proofCheck";
import { FRIEND_ACCEPT_DELAY, FIRST_MESSAGE_DELAY, READ_RECEIPT_DELAY, REPLY_DELAY } from "../src/lib/sim";
import type { BillingState } from "../src/lib/supabase/subscription";
import type { FeedCard } from "../src/lib/types";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, "window", { value: { localStorage: storage, dispatchEvent: () => true }, configurable: true });

const JPEG = "data:image/jpeg;base64,/9j/2Q==";
/** Capture JPEG unique et valide (en-tête FF D8 FF) pour chaque preuve : l’anti-doublon compare les empreintes. */
const captureFor = (seed: string) => `data:image/jpeg;base64,${Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(`safsey-capture-${seed}`, "utf8"),
]).toString("base64")}`;
const active = (tier: "standard" | "premium" = "standard", days = PAID_PERIOD_DAYS): BillingState => ({
  status: "active", plan: "paid", tier, expiresAt: new Date(Date.now() + days * DAY).toISOString(),
  daysLeft: days, freeDays: FREE_DAYS_PER_MONTH, source: "supabase",
});
const locked = (): BillingState => ({
  status: "locked", plan: "locked", tier: "standard", expiresAt: new Date().toISOString(),
  daysLeft: 0, freeDays: FREE_DAYS_PER_MONTH, source: "supabase",
});

const uid = (n: number) => `00000000-0000-4000-8000-000000000${String(n).padStart(3, "0")}`;

function woman(n: number, age = 27) {
  return local.syncMember({
    id: uid(n), email: `awa${n}@example.invalid`,
    createdAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    metadata: { name: `Awa ${n}`, gender: "female", age, quartier: "Pissy" },
  });
}
function man(n: number) {
  return local.syncMember({
    id: uid(n), email: `ousmane${n}@example.invalid`,
    createdAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    metadata: { name: `Ousmane ${n}`, gender: "male", age: 30, quartier: "Karpala" },
  });
}

async function check() {
  /* 0. Avant inscription, les 40 profils restent visibles et consultables sans compte. */
  const visitorCards = local.feed().cards;
  assert.equal(visitorCards.length, 40);
  assert.equal(visitorCards.filter((card) => card.user.gender === "female").length, 30);
  assert.equal(visitorCards.filter((card) => card.user.gender === "male").length, 10);
  assert.equal(local.storiesList().stories.length, 0);
  const publicProfile = local.getProfile(-201).profile;
  assert.equal(publicProfile.user.gender, "male");
  assert.equal(publicProfile.premiumStats, null);
  assert.equal("followers" in publicProfile, false);
  assert.equal("likesReceived" in publicProfile, false);
  assert.ok(local.feed().cards.some((card) => card.user.premium), "des profils Premium portent le badge bleu");
  assert.ok(local.feed().cards.some((card) => card.boosted), "des profils Premium sont mis en avant");

  /* 1. Un nouvel inscrit reçoit 1 journée de découverte (lecture seule, sans interaction). */
  const me = woman(1);
  assert.equal(me.plan, "trial");
  assert.equal(planStatus(me), "trial");
  assert.equal(canInteract("trial"), false);
  assert.equal(canInteract("locked"), false);
  assert.equal(canInteract("expired"), false);
  assert.equal(canInteract("active"), true);
  assert.equal(local.feed().cards.filter((card) => !card.isOwn).length, 10);
  assert.ok(local.feed().cards.every((card) => card.isOwn || card.user.gender === "male"));
  // Toute action réservée est refusée pendant l’essai découverte (le modal s’ouvre côté UI).
  assert.throws(() => local.action({ type: "like", toId: -201 }), /abonnement/i);
  assert.throws(() => local.action({ type: "friend_request", toId: -201 }), /abonnement/i);
  assert.throws(() => local.sendMessage({ toId: -201, body: "Bonjour" }), /abonnement/i);
  assert.throws(() => local.shareProfile({ profileId: -202, friendId: -201 }), /abonnement/i);
  await assert.rejects(() => local.createPhoto({ url: "", preview: JPEG, caption: "Essai" }), /abonnement/i);
  assert.equal(local.getProfile(-202).profile.premiumStats, null);

  /* 2. Premier message automatique exactement une heure après l’inscription. */
  const now = Date.now();
  const inscribedAt = Date.parse(me.createdAt);
  assert.equal(FIRST_MESSAGE_DELAY, 60 * 60_000);
  assert.equal(local.runScheduler(now).sent, 0);
  assert.equal(local.runScheduler(inscribedAt + FIRST_MESSAGE_DELAY - 60_000).sent, 0);
  assert.equal(local.runScheduler(inscribedAt + FIRST_MESSAGE_DELAY + 60_000).sent, 2);

  /* 3. L’abonnement Standard payé débloque les interactions (sans les fonctions Premium). */
  local.setBilling(active("standard"));
  const inbox = local.messagesList();
  assert.equal(inbox.conversations.length, 2);
  assert.ok(inbox.conversations.every((conversation) => conversation.user.gender === "male"));
  assert.equal(local.sessionPayload().unread, 2);
  assert.equal(hasPremium("active", "standard"), false);
  assert.equal(hasPremium("active", "premium"), true);

  /* 4. Réponse 30 minutes après le message du membre, jamais avant. */
  const partner = inbox.conversations[0].user;
  const thread = local.messagesList(partner.id);
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0].fromId, partner.id);
  assert.equal(thread.readReceipts, false);
  assert.equal(thread.premium, false);
  const sent = local.sendMessage({ toId: partner.id, body: "Bonsoir, ça va ?" });
  assert.equal(sent.message.fromId, 1);
  assert.equal(REPLY_DELAY, 30 * 60_000);
  assert.equal(local.runScheduler(Date.now() + 29 * 60_000).sent, 0);
  assert.equal(local.runScheduler(Date.now() + 31 * 60_000).sent, 1);
  const replied = local.messagesList(partner.id);
  assert.equal(replied.messages.length, 3);
  assert.equal(replied.messages.at(-1)?.fromId, partner.id);
  assert.match(replied.messages.at(-1)?.body ?? "", /\?$/);
  // Les fonctions Premium restent verrouillées en Standard.
  assert.throws(() => local.setEphemeral({ toId: partner.id, hours: 24 }), /Premium/);
  assert.throws(() => local.boostProfile(), /Premium/);
  assert.throws(() => local.settingsPatch({ discreetMode: true }), /Premium/);
  assert.equal(local.getProfile(1).profile.premiumStats, null);
  assert.equal(local.getProfile(partner.id).profile.premiumStats, null);

  /* 5. Règle de ciblage : jamais deux personnes du même genre. */
  assert.throws(() => local.sendMessage({ toId: -101, body: "Bonjour" }), /préférences/);
  const other = inbox.conversations[1].user;
  const swapped = man(2);
  assert.equal(swapped.plan, "trial");
  assert.ok(local.feed().cards.every((card) => card.isOwn || card.user.gender === "female"));
  local.setBilling(active("standard"));
  assert.throws(() => local.sendMessage({ toId: partner.id, body: "Bonjour" }), /préférences/);
  // Un homme inscrit reçoit uniquement des profils féminins (f01–f30).
  local.runScheduler(Date.now() + 61 * 60_000);
  const menInbox = local.messagesList();
  assert.equal(menInbox.conversations.length, 2);
  assert.ok(menInbox.conversations.every((conversation) => conversation.user.gender === "female"));
  assert.ok(menInbox.conversations.every((conversation) => conversation.user.id >= -130 && conversation.user.id <= -101));

  /* 6. Rotation : un inscrit suivant n’hérite pas des mêmes profils (2 max). */
  const third = woman(3);
  assert.equal(third.plan, "trial");
  local.setBilling(active("standard"));
  local.runScheduler(Date.now() + 61 * 60_000);
  const women = local.messagesList().conversations.map((conversation) => conversation.user.id);
  assert.equal(women.length, 2);
  assert.ok(women.every((id) => id !== partner.id && id !== other.id));

  /* 7. Écrire en premier à un profil : il répond 30 min plus tard, sans opener à 60 min. */
  local.clearActiveIdentity();
  woman(5);
  local.setBilling(active("standard"));
  const first = new Date(Date.now()).toISOString();
  const direct = local.sendMessage({ toId: -210, body: "Salut, tu es disponible ?" });
  assert.equal(direct.message.fromId, 1);
  local.runScheduler(Date.now() + 29 * 60_000);
  assert.equal(local.messagesList(-210).messages.length, 1, "pas de réponse avant 30 minutes");
  // 30 minutes plus tard : le destinataire répond (et les messages d’ouverture des autres profils attribués partent aussi).
  assert.ok(local.runScheduler(Date.now() + 31 * 60_000).sent >= 1);
  const directThread = local.messagesList(-210);
  assert.equal(directThread.messages.length, 2);
  assert.equal(directThread.messages.at(-1)?.fromId, -210);
  assert.equal(local.runScheduler(Date.parse(first) + 2 * HOUR).sent, 0, "aucun second opener après une réponse");

  /* 8. Amitié : demande, acceptation automatique, statut « Vous êtes amis », retrait. */
  local.clearActiveIdentity();
  woman(1);
  local.setBilling(active("standard"));
  // La conversation avec partner existe déjà dans le stockage de ce compte.
  const requested = local.action({ type: "friend_request", toId: partner.id });
  assert.equal(requested.friendStatus, "pending_sent");
  assert.equal(local.getProfile(partner.id).profile.friendship, "pending_sent");
  assert.equal(local.friendsList().friends.length, 0);
  assert.equal(local.friendsList().pending.length, 1);
  assert.equal(local.friendsList().pending[0].direction, "sent");
  local.runScheduler(Date.now() + FRIEND_ACCEPT_DELAY + 250);
  const accepted = local.getProfile(partner.id).profile;
  assert.equal(accepted.friendship, "friends");
  assert.ok(accepted.friendsSince);
  const friends = local.friendsList();
  assert.equal(friends.friends.length, 1);
  assert.equal(friends.friends[0].id, partner.id);

  /* 9. Partage d’un profil à un ami : carte « profil » dans la messagerie. */
  const sharedTarget = other.id;
  const shared = local.shareProfile({ profileId: sharedTarget, friendId: partner.id });
  assert.equal(shared.message.kind, "profile");
  assert.equal(shared.message.profileId, sharedTarget);
  const partnerThread = local.messagesList(partner.id);
  assert.ok(partnerThread.messages.some((message) => message.kind === "profile" && message.profileId === sharedTarget));
  assert.equal(local.getProfile(sharedTarget).profile.sharedByMe, true);
  assert.equal(local.getProfile(partner.id).profile.sharedByMe, false);
  const nonFriend = [-202, -203, -204].find((id) => id !== partner.id && id !== sharedTarget)!;
  assert.throws(() => local.shareProfile({ profileId: sharedTarget, friendId: nonFriend }), /ami/);

  /* 10. Premium : badge, stats (visiteurs, likes, partages), boost, éphémères, Vu, mode discret. */
  local.setBilling(active("premium", PAID_PERIOD_DAYS));
  assert.equal(local.currentUser()?.premium, true);
  assert.equal(local.currentUser()?.planTier, "premium");
  const own = local.getProfile(1).profile;
  assert.ok(own.premiumStats);
  assert.ok(own.premiumStats!.likesReceived > 0);
  assert.ok(own.premiumStats!.profileViews > 0);
  assert.ok(own.premiumStats!.shares > 0);
  assert.ok(own.premiumStats!.visitors.length > 0);
  assert.ok(own.premiumStats!.likedBy.every((person) => !!person.on));
  assert.ok(own.premiumStats!.sharedBy.length > 0);
  const seedStats = local.getProfile(partner.id).profile.premiumStats;
  assert.ok(seedStats && seedStats.likesReceived > 0 && seedStats.visitors.length > 0);
  const boosted = local.boostProfile();
  assert.ok(Date.parse(boosted.boostUntil) > Date.now() + 23 * HOUR);
  const discreet = local.settingsPatch({ discreetMode: true });
  assert.equal(discreet.privacy.discreetMode, true);
  assert.equal(local.getProfile(1).profile.user.online, false);

  // Messages éphémères : 24 h, affichage de l’échéance, suppression automatique.
  const ephemeralSet = local.setEphemeral({ toId: sharedTarget, hours: 24 });
  assert.equal(ephemeralSet.ephemeralHours, 24);
  assert.equal(local.messagesList(sharedTarget).ephemeralHours, 24);
  const expiring = local.sendMessage({ toId: sharedTarget, body: "Message qui disparaît" });
  assert.ok(expiring.message.expiresAt);
  assert.ok(Math.abs(Date.parse(expiring.message.expiresAt!) - Date.now() - 24 * HOUR) < 10_000);
  assert.equal(expiring.message.priority, true);
  // Accusé de lecture « Vu » (délai court, sans attendre la réponse de 30 min).
  assert.equal(READ_RECEIPT_DELAY, 2 * 60_000);
  local.runScheduler(Date.now() + READ_RECEIPT_DELAY + 5_000);
  const afterRead = local.messagesList(sharedTarget);
  assert.ok(afterRead.readReceipts);
  assert.ok(afterRead.messages.find((message) => message.id === expiring.message.id)?.readAt);
  // Après 25 h, le message éphémère a disparu automatiquement.
  const purge = local.runScheduler(Date.now() + 25 * HOUR);
  assert.ok(purge.purged >= 1);
  assert.equal(local.messagesList(sharedTarget).messages.some((message) => message.id === expiring.message.id), false);
  assert.equal(local.setEphemeral({ toId: sharedTarget, hours: 0 }).ephemeralHours, null);
  assert.throws(() => local.setEphemeral({ toId: sharedTarget, hours: 12 }), /invalide/);
  for (const hours of [48, 72, 168, 720, 2160]) assert.equal(local.setEphemeral({ toId: sharedTarget, hours }).ephemeralHours, hours);

  /* 11. Retour en Standard : les fonctions Premium se reverrouillent. */
  local.setBilling(active("standard"));
  assert.equal(local.getProfile(1).profile.premiumStats, null);

  /* 12. Publication : repli local, stockage distant Supabase Storage, preuves par formule. */
  local.clearActiveIdentity();
  woman(4);
  await assert.rejects(() => local.createPhoto({ url: "", preview: JPEG, caption: "Essai" }), /abonnement/i);
  local.setBilling(active("standard"));
  const published = await local.createPhoto({ url: "", preview: JPEG, caption: "Ma première photo" });
  assert.equal(published.ok, true);
  assert.match(published.photo.url, /^idb:/);
  assert.ok(local.feed().cards.some((card) => card.isOwn && !card.profileOnly));
  const remote = await local.createPhoto({
    url: "https://project.supabase.co/storage/v1/object/public/noir-photos/user/photo.jpg",
    remote: { provider: "supabase", path: "user/photo.jpg" }, caption: "Photo distante",
  });
  assert.equal(remote.photo.url, "https://project.supabase.co/storage/v1/object/public/noir-photos/user/photo.jpg");
  const ownProfile = local.getProfile(1).profile;
  assert.equal(ownProfile.photos.length, 2);
  await local.deletePhoto({ id: remote.photo.id });
  assert.equal(local.getProfile(1).profile.photos.length, 1);

  // Preuves de paiement : montant selon le genre et la formule.
  for (const [gender, tier, amount] of [["female", "standard", 350], ["female", "premium", 700], ["male", "standard", 500], ["male", "premium", 1000]] as const) {
    assert.equal(priceFor(gender, tier), amount);
  }
  local.clearActiveIdentity();
  woman(6);
  local.setBilling(locked());
  const autoOk = (reference: string, overrides: Record<string, unknown> = {}) => ({
    status: "approved", reference, verification: "Tous les contrôles automatiques sont conformes.", createdAt: new Date().toISOString(),
    nameOk: true, numberOk: true, amountOk: true, currencyOk: true, dateOk: true, referenceOk: true, integrityOk: true, suspicious: false,
    checks: [{ label: "Nom du bénéficiaire", ok: true, detail: "Nom reconnu." }],
    ...overrides,
  });
  // Capture/photo et analyse automatique obligatoires (aucune saisie texte de preuve).
  await assert.rejects(() => local.createProof({ method: "Wave", tier: "standard" }), /capture|photo/i);
  await assert.rejects(() => local.createProof({ method: "Wave", tier: "standard", capture: captureFor("sans-auto") }), /analyse automatique/i);
  // Analyse incertaine → en attente de vérification manuelle (validée par l’admin plus bas).
  const proof = await local.createProof({ method: "Wave", tier: "premium", capture: captureFor("wave-001"), auto: autoOk("WAVE-001", { status: "pending", verification: "Analyse automatique incertaine." }) });
  assert.equal(proof.proof.tier, "premium");
  assert.equal(proof.proof.amount, 700);
  assert.equal(proof.proof.currency, "XOF");
  assert.equal(proof.status, "pending");
  assert.equal(proof.proof.auto, false);
  await assert.rejects(() => local.createProof({ method: "Wave", tier: "gold", capture: JPEG, auto: autoOk("WAVE-002") }), /formule/);
  // Acceptation automatique uniquement si tous les contrôles sont explicitement réussis.
  const partial = await local.createProof({ method: "Wave", tier: "standard", capture: captureFor("wave-partiel"), auto: autoOk("WAVE-PARTIEL", { integrityOk: false }) });
  assert.equal(partial.status, "pending");
  assert.equal(partial.proof.auto, false);
  // Refus automatique : anomalie claire → refusée, abonnement non activé.
  const refusedAuto = await local.createProof({ method: "Orange Money", tier: "standard", capture: captureFor("om-ko"), auto: autoOk("OM-KO", { status: "refused", amountOk: false, verification: "Montant incorrect." }) });
  assert.equal(refusedAuto.status, "refused");
  assert.equal(planStatus(local.currentUser()!), "locked");
  // Acceptation automatique : tous les contrôles réussis → abonnement activé immédiatement.
  const autoProof = await local.createProof({ method: "Wave", tier: "standard", capture: captureFor("wave-auto-001"), auto: autoOk("WAVE-AUTO-001") });
  assert.equal(autoProof.status, "approved");
  assert.equal(autoProof.proof.auto, true);
  assert.equal(planStatus(local.currentUser()!), "active");
  assert.equal(local.currentUser()?.planTier, "standard");
  // Référence déjà utilisée : refus automatique, même avec une analyse « conforme ».
  const reused = await local.createProof({ method: "Wave", tier: "premium", capture: captureFor("wave-reuse-ref"), auto: autoOk("WAVE-AUTO-001") });
  assert.equal(reused.status, "refused");
  assert.match(reused.verification, /déjà été utilisée/);
  // Une référence refusée n’est pas consommée : elle peut être renvoyée avec une preuve conforme.
  const afterRefused = await local.createProof({ method: "Orange Money", tier: "standard", capture: captureFor("om-ko-2"), auto: autoOk("OM-KO") });
  assert.equal(afterRefused.status, "approved");

  /* 12 bis. Multi-pays : catalogue, conversion automatique XOF/XAF/GNF et anti-doublon de capture. */
  assert.equal(COUNTRIES.length, 15);
  assert.equal(COUNTRY_GROUPS.length, 3);
  assert.equal(COUNTRY_GROUPS[0].countries.length, 8, "8 pays UEMOA (XOF)");
  assert.equal(COUNTRY_GROUPS[1].countries.length, 6, "6 pays CEMAC (XAF)");
  assert.equal(COUNTRY_GROUPS[2].countries.length, 1, "Guinée (GNF)");
  assert.equal(countryByCode("BF").currency, "XOF");
  assert.equal(countryByCode("CM").currency, "XAF");
  assert.equal(countryByCode("GN").currency, "GNF");
  assert.equal(normalizeCountry("inconnu"), "BF");
  assert.equal(normalizeCountry("Guinée"), "GN");
  assert.equal(normalizeCountry("côte d'ivoire"), "CI");
  assert.equal(normalizeCountry("GQ"), "GQ");
  // Tarifs de base inchangés en XOF, parité XAF, conversion GNF arrondie au multiple de 500 supérieur.
  for (const [gender, tier, amount] of [["female", "standard", 350], ["female", "premium", 700], ["male", "standard", 500], ["male", "premium", 1000]] as const) {
    assert.equal(priceForCountry("BF", gender, tier), amount, "XOF");
    assert.equal(priceForCountry("SN", gender, tier), amount, "XOF");
    assert.equal(priceForCountry("CM", gender, tier), amount, "XAF (parité)");
  }
  assert.equal(priceForCountry("GN", "female", "standard"), 5500);
  assert.equal(priceForCountry("GN", "male", "standard"), 7500);
  assert.equal(priceForCountry("GN", "female", "premium"), 10500);
  assert.equal(priceForCountry("GN", "male", "premium"), 14500);
  assert.equal(convertFromXof(500, "GNF"), 7500);
  assert.equal(convertToXof(7500, "GNF"), 517);
  assert.ok(formatMoney(7500, "GNF").replace(/\s/g, " ").includes("7 500 GNF"));
  assert.ok(formatMoney(500, "XOF", true).replace(/\s/g, " ").includes("500 FCFA (XOF)"));
  // Moyens de paiement par zone : Wave/Orange Money + Mobile Money local en XOF/XAF, Orange Money en Guinée.
  assert.deepEqual([...paymentMethodsForCountry("BF")], ["Orange Money", "Wave", "Mobile Money local"]);
  assert.deepEqual([...paymentMethodsForCountry("CM")], ["Orange Money", "Wave", "Mobile Money local"]);
  assert.deepEqual([...paymentMethodsForCountry("GN")], ["Orange Money", "Mobile Money local"]);
  assert.equal(isPaymentMethodAllowed("GN", "Wave"), false);
  assert.equal(isPaymentMethodAllowed("BF", "Wave"), true);
  assert.equal(isPaymentMethodAllowed("CM", "Mobile Money local"), true);
  // Contrôles OCR purs : montant converti et devise.
  assert.equal(amountMatches("Dépôt de 7 500 GNF le 17/12/2026", 7500), true);
  assert.equal(amountMatches("Montant: 15.000 GNF", 15000), true);
  assert.equal(amountMatches("Montant: 15000 GNF", 15000), true);
  assert.equal(amountMatches("Montant: 75000 GNF", 7500), false);
  assert.equal(amountMatches("Montant: 500 FCFA", 7500), false);
  assert.equal(currencyMatch("Paiement 7 500 GNF", "GNF"), true);
  assert.equal(currencyMatch("Paiement 7 500 FG", "GNF"), true);
  assert.equal(currencyMatch("Paiement 500 FCFA", "GNF"), false);
  assert.equal(currencyMatch("Paiement 500 FCFA", "XOF"), true);
  assert.equal(currencyMatch("Paiement 500 FCFA", "XAF"), true);
  assert.equal(currencyMatch("Paiement 7 500 GNF", "XAF"), false);
  assert.equal(currencyMatch("Paiement 500", "XOF"), null);
  assert.equal(captureHash("data:image/jpeg;base64,AAAA"), captureHash("data:image/jpeg;base64,AAAA"));
  assert.notEqual(captureHash("data:image/jpeg;base64,AAAA"), captureHash("data:image/jpeg;base64,AAAB"));

  // Membre inscrit en Guinée : devise GNF, Orange Money, tarif converti.
  local.clearActiveIdentity();
  const guin = local.syncMember({
    id: uid(60), email: "guinee60@example.invalid",
    metadata: { name: "Mariama G.", gender: "female", age: 26, country: "GN", city: "Conakry", quartier: "Ratoma" },
  });
  assert.equal(guin.country, "GN");
  local.setBilling(locked());
  // Wave n’est pas proposé en Guinée.
  await assert.rejects(() => local.createProof({ method: "Wave", tier: "standard", capture: captureFor("gn-wave"), auto: autoOk("GN-WAVE") }), /paiement/i);
  // Analyse incohérente avec le tarif GNF (montant/devise FCFA) → refus automatique.
  const badAmount = await local.createProof({ method: "Orange Money", tier: "standard", capture: captureFor("gn-bad-amount"), auto: autoOk("GN-BAD", { amount: 350, currency: "XOF" }) });
  assert.equal(badAmount.status, "refused");
  assert.match(badAmount.verification, /incohérent/i);
  // Preuve GNF conforme : 5 500 GNF (Standard femme), validée automatiquement.
  const gnCapture = captureFor("gn-ok");
  const gnProof = await local.createProof({ method: "Orange Money", tier: "standard", capture: gnCapture, auto: autoOk("GN-OK-001", { amount: 5500, currency: "GNF" }) });
  assert.equal(gnProof.status, "approved");
  assert.equal(gnProof.proof.amount, 5500);
  assert.equal(gnProof.proof.currency, "GNF");
  assert.equal(gnProof.proof.country, "GN");
  assert.equal(gnProof.proof.captureHash, captureHash(gnCapture));
  // Même capture renvoyée avec une nouvelle référence → refus automatique (empreinte).
  const dupHash = await local.createProof({ method: "Orange Money", tier: "premium", capture: gnCapture, auto: autoOk("GN-OK-002", { amount: 10500, currency: "GNF" }) });
  assert.equal(dupHash.status, "refused");
  assert.match(dupHash.verification, /capture a déjà été envoyée/i);
  assert.ok(local.usedCaptureHashes().includes(captureHash(gnCapture)));
  // Devise non lue (doute) : jamais de validation automatique, passage en vérification manuelle.
  const noCurrency = await local.createProof({ method: "Orange Money", tier: "premium", capture: captureFor("gn-no-currency"), auto: autoOk("GN-NOCUR", { amount: 10500, currency: "GNF", currencyOk: null }) });
  assert.equal(noCurrency.status, "pending");
  assert.equal(noCurrency.proof.auto, false);
  // Preuve GNF non conforme (devise FCFA lisible) → refus automatique.
  const wrongCurrency = await local.createProof({ method: "Orange Money", tier: "premium", capture: captureFor("gn-wrong-cur"), auto: autoOk("GN-WRONGCUR", { amount: 10500, currency: "GNF", currencyOk: false }) });
  assert.equal(wrongCurrency.status, "refused");

  /* 13. Inscription : Ville et Quartier libres, choix initiaux du parcours post-inscription. */
  local.clearActiveIdentity();
  const freeCity = local.syncMember({
    id: uid(80), email: "libre80@example.invalid",
    metadata: { name: "Salimata K.", gender: "female", age: 26, country: "CI", city: "  Koudougou  ", quartier: "  Secteur 4  " },
  });
  assert.equal(freeCity.city, "Koudougou");
  assert.equal(freeCity.quartier, "Secteur 4");
  assert.equal(freeCity.country, "CI");
  assert.equal(freeCity.onboardingDone, false, "un nouveau compte doit passer par le parcours post-inscription");
  assert.deepEqual(freeCity.interests, []);
  assert.equal(freeCity.lookingFor, null);
  // Sans pays ni ville fournis : Burkina Faso (XOF) et valeur neutre de ville.
  const noCity = local.syncMember({
    id: uid(81), email: "sansville81@example.invalid",
    metadata: { name: "Awa Sans Ville", gender: "female", age: 28, quartier: "Tanghin" },
  });
  assert.equal(noCity.city, "Burkina Faso");
  assert.equal(noCity.country, "BF");

  /* 14. Parcours post-inscription et édition du profil accessibles même en essai / verrouillé. */
  local.clearActiveIdentity();
  const p7 = woman(7);
  assert.equal(p7.onboardingDone, false);
  assert.equal(p7.city, "Burkina Faso");
  // En essai découverte, les interactions restent bloquées mais le profil est modifiable.
  assert.throws(() => local.action({ type: "like", toId: -201 }), /abonnement/i);
  const updated = local.updateProfile({
    interests: ["Cuisine", " cuisine ", "Voyage", "a", 42, "x".repeat(40)],
    lookingFor: "night", onboardingDone: true,
  });
  assert.equal(updated.ok, true);
  assert.deepEqual(updated.user.interests, ["Cuisine", "Voyage", "x".repeat(24)]);
  assert.equal(updated.user.lookingFor, "night");
  assert.equal(updated.user.onboardingDone, true);
  assert.equal(local.sessionPayload().me?.onboardingDone, true);
  // Limite de 12 centres d’intérêt.
  const many = local.updateProfile({ interests: Array.from({ length: 20 }, (_, i) => `Intérêt ${i + 1}`) });
  assert.equal(many.user.interests?.length, 12);
  // Intention invalide refusée, valeur vide acceptée puis effacée.
  assert.throws(() => local.updateProfile({ lookingFor: "gold" }), /options/i);
  assert.equal(local.updateProfile({ lookingFor: "" }).user.lookingFor, null);
  assert.equal(local.updateProfile({ lookingFor: "marriage" }).user.lookingFor, "marriage");
  // Ville / quartier libres modifiables, toujours sans liste fermée ; pays modifiable dans le catalogue.
  assert.equal(local.updateProfile({ city: "Bobo-Dioulasso", quartier: "Accartville" }).ok, true);
  assert.throws(() => local.updateProfile({ city: "X" }), /Ville|ville|quartier/i);
  assert.throws(() => local.updateProfile({ country: "Atlantide" }), /pays/i);
  assert.equal(local.updateProfile({ country: "GN" }).user.country, "GN");
  assert.equal(local.updateProfile({ country: "BF" }).user.country, "BF");
  // Un profil modifié localement n’est plus écrasé par les métadonnées d’inscription.
  local.setBilling(locked());
  const relocked = local.syncMember({
    id: uid(7), email: "awa7@example.invalid", metadata: { name: "Awa 7", gender: "female", age: 31, city: "Ouagadougou", quartier: "Pissy" },
  });
  assert.equal(relocked.city, "Bobo-Dioulasso");
  assert.equal(relocked.quartier, "Accartville");
  assert.equal(relocked.age, 27);
  // Même verrouillé (essai terminé), le membre peut compléter son profil.
  assert.equal(local.updateProfile({ onboardingDone: false }).user.onboardingDone, false);
  assert.equal(local.updateProfile({ onboardingDone: true }).user.onboardingDone, true);

  /* 15. Migration d’un ancien profil : le parcours post-inscription n’est pas réimposé. */
  local.clearActiveIdentity();
  const legacyUid = uid(90);
  const legacyProfile = {
    id: 1, name: "Ancien Membre", email: "ancien@example.invalid", gender: "female", age: 29,
    quartier: "Gounghin", city: "Ouagadougou", bio: "", avatar: "", inviteCode: "ANCIEN1",
    plan: "paid", planTier: "standard", planExpiresAt: new Date(Date.now() + 10 * DAY).toISOString(),
    restricted: false, banned: false, active: true, createdAt: new Date(Date.now() - 40 * DAY).toISOString(),
    discoverable: true, showQuartier: true, matchesOnly: false, discreetMode: false,
  };
  storage.setItem(`noir.local.v4.${legacyUid}`, JSON.stringify({ schemaVersion: 4, profile: legacyProfile }));
  local.setActiveIdentity({ id: legacyUid, email: legacyProfile.email });
  const migrated = local.currentUser();
  assert.ok(migrated);
  assert.equal(migrated!.country, "BF");
  assert.equal(migrated!.onboardingDone, true);
  assert.deepEqual(migrated!.interests, []);
  assert.equal(migrated!.lookingFor, null);
  // Intention corrompue dans une ancienne donnée → null, valeur valide conservée.
  storage.setItem(`noir.local.v4.${legacyUid}`, JSON.stringify({ schemaVersion: 4, profile: { ...legacyProfile, lookingFor: "gold" } }));
  assert.equal(local.currentUser()?.lookingFor, null);
  storage.setItem(`noir.local.v4.${legacyUid}`, JSON.stringify({ schemaVersion: 4, profile: { ...legacyProfile, lookingFor: "friendship", interests: ["Sport", "Lecture"] } }));
  assert.equal(local.currentUser()?.lookingFor, "friendship");
  assert.deepEqual(local.currentUser()?.interests, ["Sport", "Lecture"]);

  /* 16. Recherche par nom + filtre par âge exact (accessibles aux visiteurs). */
  local.clearActiveIdentity();
  const allVisitorCards = local.feed().cards;
  assert.equal(allVisitorCards.length, 40);
  assert.equal(normalizeText("  Awa Traoré "), "awa traore");
  assert.equal(parseExactAge("24"), 24);
  assert.equal(parseExactAge(24), 24);
  assert.equal(parseExactAge(" 27 "), 27);
  assert.equal(parseExactAge(17), null);
  assert.equal(parseExactAge(81), null);
  assert.equal(parseExactAge("24.5"), null);
  assert.equal(parseExactAge("abc"), null);
  assert.equal(parseExactAge(""), null);
  const awa = allVisitorCards.filter((card) => card.user.name === "Awa Traoré")[0];
  assert.ok(awa);
  const byName = filterDiscoveryCards(allVisitorCards, { query: "  AWA   " });
  assert.ok(byName.some((card) => card.user.name === "Awa Traoré"));
  assert.ok(byName.every((card) => normalizeText(card.user.name).includes("awa")));
  assert.ok(filterDiscoveryCards(allVisitorCards, { query: "traore" }).some((card) => card.id === awa.id), "accents ignorés");
  assert.equal(filterDiscoveryCards(allVisitorCards, { query: "zzzz-introuvable" }).length, 0);
  const age24 = filterDiscoveryCards(allVisitorCards, { exactAge: 24 });
  assert.ok(age24.length > 0);
  assert.ok(age24.every((card) => card.user.age === 24));
  assert.ok(age24.some((card) => card.id === awa.id));
  assert.deepEqual(filterDiscoveryCards(allVisitorCards, { exactAge: "24" }).map((card) => card.id), age24.map((card) => card.id));
  // L’âge exact remplace la plage min./max.
  const conflicting = filterDiscoveryCards(allVisitorCards, { exactAge: 24, minAge: 30, maxAge: 40 });
  assert.deepEqual(conflicting.map((card) => card.id), age24.map((card) => card.id));
  // Âge exact invalide ou hors plage : aucun résultat.
  for (const bad of ["17", 17, "81", "abc", "24.5"]) {
    assert.equal(filterDiscoveryCards(allVisitorCards, { exactAge: bad }).length, 0);
  }
  assert.equal(filterDiscoveryCards(allVisitorCards, { query: "awa", exactAge: 99 }).length, 0);
  // Sans âge exact ni recherche, le filtre de plage reste actif.
  assert.ok(filterDiscoveryCards(allVisitorCards, { minAge: 18, maxAge: 80, exactAge: null }).length === 40);
  assert.ok(filterDiscoveryCards(allVisitorCards, { minAge: 30, maxAge: 30, exactAge: null }).every((card) => card.user.age === 30));
  // Combinaisons : nom + âge exact + genre + lieu.
  const men24 = filterDiscoveryCards(allVisitorCards, { exactAge: 24, gender: "male" });
  assert.ok(men24.length > 0 && men24.every((card) => card.user.gender === "male" && card.user.age === 24));
  assert.ok(filterDiscoveryCards(allVisitorCards, { query: "awa", location: "dassasgho" }).some((card) => card.id === awa.id));
  // Les publications du membre (isOwn) restent dans le fil mais suivent recherche et âge exact.
  const ownCard = {
    id: "profile:1", isOwn: true, profileOnly: true, liked: false, hasStory: false, boosted: false, sharedByMe: false, photos: [],
    user: { id: 1, name: "Awa Moi", age: 30, gender: "female", city: "Ouagadougou", quartier: "Pissy", bio: "", avatar: "", interests: [] },
  } as unknown as FeedCard;
  const mix = [ownCard, ...allVisitorCards];
  assert.ok(filterDiscoveryCards(mix, { query: "awa" }).some((card) => card.isOwn));
  assert.ok(filterDiscoveryCards(mix, { exactAge: 30 }).some((card) => card.isOwn));
  assert.equal(filterDiscoveryCards(mix, { exactAge: 24 }).some((card) => card.isOwn), false);
  assert.equal(filterDiscoveryCards(mix, { query: "ousmane" }).some((card) => card.isOwn), false);
  assert.equal(filterDiscoveryCards(mix, {}).some((card) => card.isOwn), true);

  /* 17. « Ce que je recherche » : visible de soi et des seuls membres Premium actifs. */
  local.clearActiveIdentity();
  const visitorFeed = local.feed().cards;
  assert.ok(visitorFeed.every((card) => card.user.lookingFor === undefined), "un visiteur ne reçoit jamais l’intention");
  assert.equal("lookingFor" in local.getProfile(-205).profile.user, false);

  const v8 = woman(8);
  assert.equal(v8.onboardingDone, false);
  local.updateProfile({ interests: ["Cuisine"], lookingFor: "night", onboardingDone: true });
  // Essai découverte : soi-même voit son intention, jamais celle des autres.
  assert.equal(local.getProfile(1).profile.user.lookingFor, "night");
  assert.ok(local.feed().cards.filter((card) => !card.isOwn).every((card) => card.user.lookingFor === undefined));
  assert.equal(local.getProfile(-205).profile.user.lookingFor, undefined);
  // Standard actif : toujours rien sur les autres profils.
  local.setBilling(active("standard"));
  assert.ok(local.feed().cards.filter((card) => !card.isOwn).every((card) => card.user.lookingFor === undefined));
  assert.equal(local.getProfile(-205).profile.user.lookingFor, undefined);
  assert.equal(local.getProfile(-201).profile.user.lookingFor, undefined);
  // Premium actif : toutes les intentions des autres profils sont révélées, y compris « Pour une nuit ».
  local.setBilling(active("premium"));
  const premiumSeeds = local.feed().cards.filter((card) => !card.isOwn);
  assert.equal(premiumSeeds.length, 10);
  assert.ok(premiumSeeds.every((card) => card.user.gender === "male"));
  assert.ok(premiumSeeds.every((card) => typeof card.user.lookingFor === "string"));
  assert.ok(premiumSeeds.some((card) => card.user.lookingFor === "night"), "« Pour une nuit » est visible par un Premium actif");
  assert.equal(local.getProfile(-205).profile.user.lookingFor, "night");
  assert.equal(local.getProfile(-205).profile.user.lookingFor, premiumSeeds.find((card) => card.user.id === -205)?.user.lookingFor);
  assert.equal(local.getProfile(1).profile.user.lookingFor, "night", "chacun voit toujours sa propre intention");
  // Premium expiré : la révélation disparaît à nouveau.
  local.setBilling({ ...active("premium"), status: "expired" as const, expiresAt: new Date(Date.now() - DAY).toISOString(), daysLeft: 0 });
  assert.ok(local.feed().cards.filter((card) => !card.isOwn).every((card) => card.user.lookingFor === undefined));
  assert.equal(local.getProfile(-205).profile.user.lookingFor, undefined);

  /* 18. Messages vocaux (120 s), signalements, blocage et administration multi-comptes. */
  local.clearActiveIdentity();
  woman(9);
  local.setBilling(active("standard"));
  const voiceKey = "idb:00000000-0000-4000-8000-000000000999";
  const voice = local.sendMessage({ toId: -201, voice: { duration: 120, url: voiceKey, key: voiceKey } });
  assert.equal(voice.message.kind, "voice");
  assert.equal(voice.message.voice?.duration, 120);
  assert.equal(voice.message.voice?.localKey, voiceKey);
  assert.ok(local.messagesList(-201).messages.some((message) => message.kind === "voice" && message.id === voice.message.id));
  assert.throws(() => local.sendMessage({ toId: -201, voice: { duration: 121, url: voiceKey, key: voiceKey } }), /2 minutes/);
  assert.throws(() => local.sendMessage({ toId: -201, voice: { duration: 0, url: voiceKey, key: voiceKey } }), /2 minutes/);
  assert.throws(() => local.sendMessage({ toId: -201, voice: { duration: 30 } }), /enregistré/i);
  const remoteVoice = local.sendMessage({
    toId: -201,
    voice: { duration: 8, url: "https://project.supabase.co/storage/v1/object/public/noir-photos/u/vocal.webm", remote: { provider: "supabase", path: "u/vocal.webm" } },
  });
  assert.match(remoteVoice.message.voice?.url ?? "", /^https:\/\//);
  await local.deleteMessage({ id: voice.message.id });
  assert.equal(local.messagesList(-201).messages.some((message) => message.id === voice.message.id), false);

  // Signalement : motifs imposés, précision obligatoire pour « Autre », doublon mis à jour.
  const reported = local.reportProfile({ profileId: -202, reason: "scam", details: "Demande un code Wave" });
  assert.equal(reported.ok, true);
  const updatedReport = local.reportProfile({ profileId: -202, reason: "fake", details: "Photos volées" });
  assert.equal(updatedReport.updated, true);
  assert.equal(local.reportsList().reports.filter((report) => report.profileId === -202).length, 1);
  assert.throws(() => local.reportProfile({ profileId: -203, reason: "gold" }), /motif/);
  assert.throws(() => local.reportProfile({ profileId: -203, reason: "other" }), /Précisez/);
  assert.throws(() => local.reportProfile({ profileId: -101, reason: "spam" }), /préférences/);

  // Blocage immédiat : profil masqué de Découvrir, puis déblocage depuis les paramètres.
  local.settingsPost({ action: "block", userId: -202 });
  assert.ok(local.settingsGet().blocked.some((person) => person.id === -202));
  assert.equal(local.feed().cards.some((card) => card.user.id === -202), false);
  assert.throws(() => local.sendMessage({ toId: -202, body: "Bonjour" }), /bloqué/);
  local.settingsPost({ action: "unblock", userId: -202 });
  assert.equal(local.settingsGet().blocked.some((person) => person.id === -202), false);
  assert.ok(local.feed().cards.some((card) => card.user.id === -202));

  // Administration : agrégation de tous les comptes de l’appareil, validation manuelle.
  const admin = local.adminGet();
  assert.ok(admin.tables.users.length >= 3);
  assert.ok(admin.stats.users >= 3 && admin.stats.pendingProofs >= 1);
  const pendingProof = admin.tables.proofs.find((proof) => proof.reference === "WAVE-001");
  assert.ok(pendingProof && pendingProof.status === "pending");
  await local.adminPost({ action: "approve-proof", uid: pendingProof.uid, id: pendingProof.id });
  local.setActiveIdentity({ id: pendingProof.uid, email: pendingProof.userEmail });
  const approvedMember = local.currentUser();
  assert.ok(approvedMember);
  assert.equal(approvedMember!.planTier, "premium");
  assert.equal(approvedMember!.premium, true);
  assert.equal(planStatus(approvedMember!), "active");
  assert.equal(local.proofsList().proofs.find((proof) => proof.id === pendingProof.id)?.status, "approved");

  // Refus motivé : le motif est conservé et visible dans l’historique du membre.
  local.setActiveIdentity({ id: uid(9), email: "awa9@example.invalid" });
  const refusedProof = await local.createProof({ method: "Orange Money", tier: "standard", capture: captureFor("om-refus"), auto: autoOk("OM-REFUS", { status: "pending", verification: "Analyse automatique incertaine." }) });
  await assert.rejects(() => local.adminPost({ action: "refuse-proof", uid: uid(9), id: refusedProof.proof.id }), /motif/);
  await local.adminPost({ action: "refuse-proof", uid: uid(9), id: refusedProof.proof.id, note: "Dépôt non reçu" });
  const refused = local.proofsList().proofs.find((proof) => proof.id === refusedProof.proof.id);
  assert.equal(refused?.status, "refused");
  assert.equal(refused?.reviewNote, "Dépôt non reçu");

  // Abonnement offert illimité, badge forcé/retiré, restriction puis bannissement.
  await local.adminPost({ action: "activate", uid: uid(9), tier: "premium", days: 0 });
  assert.equal(local.currentUser()?.unlimited, true);
  assert.equal(local.currentUser()?.planExpiresAt, null);
  await local.adminPost({ action: "set-badge", uid: uid(9), badge: "off" });
  assert.equal(local.currentUser()?.premium, false);
  await local.adminPost({ action: "set-badge", uid: uid(9), badge: "on" });
  assert.equal(local.currentUser()?.premium, true);
  await local.adminPost({ action: "moderate", uid: uid(9), days: 1 });
  assert.equal(local.currentUser()?.restricted, true);
  assert.throws(() => local.sendMessage({ toId: -201, body: "Restreint" }), /restreint/);
  await local.adminPost({ action: "unrestrict", uid: uid(9) });
  await local.adminPost({ action: "ban", uid: uid(9) });
  assert.equal(local.currentUser()?.banned, true);
  await local.adminPost({ action: "unban", uid: uid(9) });
  assert.equal(local.currentUser()?.banned, false);

  // Profils de démonstration : masquage et boost administratifs.
  await local.adminPost({ action: "toggle-seed-hidden", id: -203 });
  assert.equal(local.feed().cards.some((card) => card.user.id === -203), false);
  await local.adminPost({ action: "toggle-seed-hidden", id: -203 });
  assert.ok(local.feed().cards.some((card) => card.user.id === -203));
  await local.adminPost({ action: "toggle-seed-boost", id: -203 });
  assert.equal(local.feed().cards.find((card) => card.user.id === -203)?.boosted, true);
  await local.adminPost({ action: "toggle-seed-boost", id: -203 });

  // Annonces et traitement d’un signalement.
  await local.adminPost({ action: "add-announcement", title: "Maintenance", body: "Retour à 20 h" });
  const announcement = local.announcementsList().announcements[0];
  assert.equal(announcement.title, "Maintenance");
  await local.adminPost({ action: "delete-announcement", id: announcement.id });
  assert.equal(local.announcementsList().announcements.some((item) => item.id === announcement.id), false);
  const openReport = local.reportsList().reports.find((report) => report.profileId === -202)!;
  await local.adminPost({ action: "review-report", uid: uid(9), id: openReport.id, note: "Profil masqué" });
  assert.equal(local.reportsList().reports.find((report) => report.id === openReport.id)?.status, "reviewed");

  /* 19. Parrainage nominatif : liens uniques, entrées en direct et inscriptions attribuées. */
  const refAdmin = await local.adminPost({ action: "create-referral", name: "Awa Ouédraogo" });
  const created = refAdmin.tables.referrals.find((item) => item.name === "Awa Ouédraogo")!;
  assert.ok(created && /^[A-Z0-9]{5,16}$/.test(created.code));
  assert.equal(created.visits, 0);
  assert.deepEqual(created.signups, []);
  // Doublon (casse, accents et espaces ignorés) refusé.
  await assert.rejects(() => local.adminPost({ action: "create-referral", name: "  awa   OUEDRAOGO " }), /existe déjà/);
  // Un second lien pour une autre personne reçoit un code unique.
  const refAdmin2 = await local.adminPost({ action: "create-referral", name: "Moussa Kaboré" });
  const second = refAdmin2.tables.referrals.find((item) => item.name === "Moussa Kaboré")!;
  assert.notEqual(second.code, created.code);
  // Ouverture du lien : reconnu (casse ignorée) et compté en direct.
  assert.deepEqual(local.lookupInvite(created.code.toLowerCase()), { person: null, referral: { name: "Awa Ouédraogo", code: created.code } });
  assert.equal(local.invitePost({ code: created.code }).counted, true);
  assert.equal(local.invitePost({ code: created.code }).counted, true);
  assert.equal(local.invitePost({ code: "INCONNU99" }).counted, false);
  let table = local.adminGet();
  assert.equal(table.tables.referrals.find((item) => item.code === created.code)?.visits, 2);
  assert.equal(table.stats.referralVisits, 2);
  assert.equal(table.stats.inviteClicks, 2);
  assert.equal(table.stats.referralSignups, 0);
  // Inscription via le lien : attribuée au parrain avec le nom et l’e-mail du filleul.
  local.rememberReferral(created.code);
  local.clearActiveIdentity();
  local.syncMember({ id: uid(93), email: "filleul93@example.invalid", metadata: { name: "Salamata Filleule", gender: "female", age: 25, quartier: "Dassasgho" } });
  table = local.adminGet();
  const afterSignup = table.tables.referrals.find((item) => item.code === created.code)!;
  assert.equal(afterSignup.signups.length, 1);
  assert.equal(afterSignup.signups[0].uid, uid(93));
  assert.equal(afterSignup.signups[0].name, "Salamata Filleule");
  assert.equal(afterSignup.signups[0].email, "filleul93@example.invalid");
  assert.equal(table.tables.referrals.find((item) => item.code === second.code)?.signups.length, 0);
  assert.equal(table.stats.referralSignups, 1);
  // Le lien est consommé une seule fois : une inscription suivante sans nouveau lien n’est pas attribuée.
  local.clearActiveIdentity();
  local.syncMember({ id: uid(94), email: "filleul94@example.invalid", metadata: { name: "Autre Membre", gender: "female", age: 28, quartier: "Pissy" } });
  assert.equal(local.adminGet().tables.referrals.find((item) => item.code === created.code)?.signups.length, 1);
  // Un second filleul via le second lien est attribué au bon parrain.
  local.rememberReferral(second.code);
  local.clearActiveIdentity();
  local.syncMember({ id: uid(95), email: "filleul95@example.invalid", metadata: { name: "Filleul Deux", gender: "male", age: 31, quartier: "Karpala" } });
  table = local.adminGet();
  assert.equal(table.tables.referrals.find((item) => item.code === second.code)?.signups.length, 1);
  assert.equal(table.tables.referrals.find((item) => item.code === second.code)?.signups[0].uid, uid(95));
  assert.equal(table.stats.referralSignups, 2);
  // Suppression d’un lien de parrainage.
  await local.adminPost({ action: "delete-referral", id: second.id });
  assert.equal(local.adminGet().tables.referrals.some((item) => item.id === second.id), false);
  // Lien personnel d’un membre : clics comptés et visibles dans son profil.
  local.clearActiveIdentity();
  const member7 = woman(7);
  local.invitePost({ code: member7.inviteCode });
  local.invitePost({ code: member7.inviteCode });
  assert.equal(local.inviteGet().clicks, 2);
  assert.equal(local.getProfile(member7.id).profile.inviteClicks, 2);
  assert.equal(local.lookupInvite(member7.inviteCode).person?.id, member7.id);

  /* 20. Effacement local complet. */
  await local.deleteLocalData();
  assert.equal(local.currentUser(), null);
  assert.equal(local.sessionPayload().me, null);

  console.log("OK: 40 profils visibles, essai lecture seule, Standard/Premium, amitié/partage, éphémères, délais 60 min / 30 min, stockage modulaire, Ville/Quartier libres, parcours post-inscription, recherche par nom + âge exact, intentions visibles Premium actif uniquement, vocaux 2 min, signalements, blocage, validation manuelle et administration multi-comptes.");
}

check().catch((error) => { console.error(error); process.exitCode = 1; });
