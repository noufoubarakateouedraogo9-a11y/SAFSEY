/**
 * Couche de données locale : profils, photos, stories, amitiés, partages,
 * conversations et preuves de paiement. L’authentification, l’abonnement
 * (Standard / Premium) et le stockage distant des photos passent par Supabase
 * ou par le fournisseur configuré (voir src/app/api/storage/route.ts).
 *
 * Les métadonnées vivent dans localStorage ; les images restent dans IndexedDB
 * lorsque le stockage distant n’est pas configuré. Chaque compte Supabase a son
 * propre compartiment.
 *
 * Les profils du catalogue (src/lib/seed/profiles.ts) sont des personnes
 * fictives livrées avec l’application. Ils n’écrivent qu’aux membres du genre
 * opposé, et seulement 1 à 2 profils par nouvel inscrit (rotation équitable).
 */
import {
  accessStatus, canInteract, DAY, HOUR, PAID_PERIOD_DAYS, PLAN_DAYS, planStatus, daysLeft, TRIAL_DAYS,
  hasPremium, normalizeTier, EPHEMERAL_HOURS, type PlanTier,
} from "@/lib/plan";
import {
  convertToXof, countryFromInput, currencyOfCountry, formatMoney, isPaymentMethodAllowed, normalizeCountry,
  normalizeCurrency, priceForCountry, type CurrencyCode,
} from "@/lib/countries";
import { captureHash } from "@/lib/captureHash";
import { deleteLocalPhoto, putPreview } from "@/lib/local";
import { isLookingFor, normalizeInterests } from "@/lib/profile";
import { type BillingState } from "@/lib/supabase/subscription";
import { openerMessage, replyMessage } from "@/lib/seed/conversation";
import { oppositeGender, seedsFor, SEED_BY_ID, SEED_PROFILES, type SeedProfile } from "@/lib/seed/profiles";
import { FIRST_MESSAGE_DELAY, REPLY_DELAY, READ_RECEIPT_DELAY, FRIEND_ACCEPT_DELAY, scaledDelay } from "@/lib/sim";
import { hydrateDiscovery } from "@/lib/preferences";
import { ownProfileNeedsOnboarding, type OwnProfileRow } from "@/lib/publicProfileShared";
import type {
  AccountSettings, AdminStats, Conversation, FeedCard, Friend, FriendRequest, FriendStatus, FriendsPayload,
  Message, PaymentProof, Person, Photo, PremiumPerson, PremiumStats, Privacy, ProfileData, ProofCheck, ReferralLink, Report, ReportReason,
  ReportStatus, SessionPayload, Story, User, VoiceAttachment,
} from "@/lib/types";

const STORE_PREFIX = "noir.local.v4.";
const ROTATION_KEY = "noir.rotation.v1";
/** Contrôles globaux des profils de démonstration (masquage / mise en avant). */
const SEED_OVERRIDES_KEY = "noir.seed.overrides.v1";
/** Annonces officielles affichées à tous les comptes de l’appareil. */
const ANNOUNCEMENTS_KEY = "noir.announcements.v1";
/** Un profil n’est pas réattribué avant ce délai : rotation équitable. */
const ROTATION_COOLDOWN = 21 * DAY;
/** Durée d’un boost de profil Premium. */
const BOOST_HOURS = 24;
export const LOCAL_CHANGE = "noir-data";
export const MAX_VOICE_SECONDS = 120;
const UNLIMITED_END = "9999-12-31T23:59:59.000Z";

export class LocalError extends Error {
  constructor(message: string, public status = 400, public code = "invalid") { super(message); }
}
function fail(message: string, status = 400, code = "invalid"): never { throw new LocalError(message, status, code); }

const str = (v: unknown) => typeof v === "string" ? v : "";
const num = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
/** Les profils du catalogue ont des identifiants négatifs. */
const intId = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n !== 0 ? n : 0; };
const now = () => new Date().toISOString();
const validRaster = (v: unknown): v is string =>
  typeof v === "string" && v.length < 2_800_000 && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(v);
const isRemoteUrl = (v: unknown): v is string =>
  typeof v === "string" && v.length < 1200 && /^https:\/\/[^\s]+$/i.test(v);

type RemoteRef = { provider: "blob" | "supabase" | "vps"; path: string };
function toRemoteRef(v: unknown): RemoteRef | null {
  if (!v || typeof v !== "object") return null;
  const { provider, path } = v as { provider?: unknown; path?: unknown };
  if ((provider === "blob" || provider === "supabase" || provider === "vps") && typeof path === "string" && path.length > 0 && path.length < 1200) {
    return { provider, path };
  }
  return null;
}

type ProfileRec = User & Privacy & {
  edited?: boolean;
  boostUntil: string | null;
  badge?: "auto" | "on" | "off";
  restrictedUntil?: string | null;
  restrictedScope?: "all" | "messages" | "discover";
  compTier?: PlanTier | null;
  compUntil?: string | null;
  compUnlimited?: boolean;
};
type PhotoRec = {
  id: number; userId: number; url: string; preview: string; caption: string; local: boolean; hidden: boolean;
  createdAt: string; storage?: RemoteRef | null;
};
type StoryRec = PhotoRec & { expiresAt: string };
type ProofRec = Omit<PaymentProof, "userName" | "userEmail" | "userGender" | "userAvatar">;
type VoiceRec = { url: string; key?: string; duration: number; remote?: RemoteRef | null };
type MsgRec = {
  id: number; fromMe: boolean; body: string; at: string;
  kind?: "text" | "profile" | "voice"; profileId?: number;
  voice?: VoiceRec;
  expiresAt?: string | null; readAt?: string | null; priority?: boolean;
};
type ThreadRec = {
  /** Identifiant du profil du catalogue. */
  profileId: number;
  createdAt: string;
  /** Date du premier message automatique (une heure après l’inscription). */
  firstDueAt: string | null;
  messages: MsgRec[];
  /** Date de la prochaine réponse (30 minutes après le dernier message reçu). */
  pendingReplyAt: string | null;
  /** Questions déjà posées, pour éviter les répétitions. */
  asked: number[];
  lastReadAt: string | null;
  /** Durée de vie des nouveaux messages (Premium) : 24, 48, 72, 168, 720 ou 2160 heures. */
  ephemeralHours: number | null;
};
type FriendRec = {
  profileId: number;
  status: "pending" | "accepted";
  direction: "sent" | "received";
  createdAt: string;
  acceptAt?: string | null;
  acceptedAt?: string | null;
};
type ShareRec = { profileId: number; friendId: number; at: string };
type ViewRec = { profileId: number; at: string };
type ReportRec = {
  id: number; profileId: number; reporterId: number; reason: ReportReason;
  details: string; status: ReportStatus; createdAt: string; handledAt?: string | null; resolution?: string;
};
type Announcement = { id: number; title: string; body: string; at: string };
type State = {
  schemaVersion: 5;
  profile: ProfileRec | null;
  photos: PhotoRec[];
  stories: StoryRec[];
  storyViews: { storyId: number; viewerId: number }[];
  proofs: ProofRec[];
  threads: ThreadRec[];
  liked: number[];
  friends: FriendRec[];
  shares: ShareRec[];
  profileViews: ViewRec[];
  passed: number[];
  blocked: number[];
  reports: ReportRec[];
  assignedAt: string | null;
};

/** Identité Supabase vérifiée actuellement chargée sur l’appareil. */
let activeUid: string | null = null;
/** Dernier état d’abonnement lu depuis Supabase, conservé pour les getters synchrones. */
let billing: BillingState | null = null;

function emptyState(): State {
  return {
    schemaVersion: 5, profile: null, photos: [], stories: [], storyViews: [], proofs: [],
    threads: [], liked: [], friends: [], shares: [], profileViews: [], passed: [], blocked: [], reports: [],
    assignedAt: null,
  };
}
function stateKey(uid: string | null | undefined = activeUid): string | null {
  return uid ? `${STORE_PREFIX}${uid}` : null;
}
function storage() {
  if (typeof window === "undefined") fail("Le stockage local est disponible dans votre navigateur.", 503, "storage_unavailable");
  try { return window.localStorage; }
  catch { return fail("Autorisez le stockage du navigateur pour enregistrer vos photos.", 507, "storage_unavailable"); }
}
function readRaw(key: string) {
  try { return storage().getItem(key); }
  catch (e) {
    if (e instanceof LocalError) throw e;
    return fail("Impossible de lire les données locales. Vérifiez les autorisations du navigateur.", 507, "storage_unavailable");
  }
}
function writeRaw(key: string, value: string | null) {
  try { if (value === null) storage().removeItem(key); else storage().setItem(key, value); }
  catch (e) {
    if (e instanceof LocalError) throw e;
    fail("Enregistrement impossible. Libérez de l’espace et autorisez le stockage du navigateur, puis réessayez.", 507, "storage_full");
  }
}
function save(s: State) {
  const key = stateKey();
  if (!key) fail("Connectez-vous avec Supabase pour continuer.", 401, "not_registered");
  writeRaw(key, JSON.stringify(s));
}
function normalizeState(s: State, nowMs = Date.now()): State {
  const arrays = ["photos", "stories", "storyViews", "proofs", "threads", "liked", "friends", "shares", "profileViews", "passed", "blocked", "reports"] as const;
  if (!s || typeof s !== "object" || (s.schemaVersion || 0) > 5 || arrays.some((k) => s[k] !== undefined && !Array.isArray(s[k]))) {
    fail("Format de stockage local non reconnu. Vos données n’ont pas été modifiées.", 500, "storage_invalid");
  }
  s.schemaVersion = 5;
  for (const key of arrays) if (!Array.isArray(s[key])) s[key] = [];
  if (!s.profile) s.profile = null;
  if (s.assignedAt === undefined) s.assignedAt = null;
  if (s.profile) {
    if (s.profile.planTier !== "premium" && s.profile.planTier !== "standard") s.profile.planTier = "standard";
    // Comptes créés avant le champ Pays : Burkina Faso (XOF) par défaut.
    s.profile.country = normalizeCountry(s.profile.country);
    if (typeof s.profile.discreetMode !== "boolean") s.profile.discreetMode = false;
    if (s.profile.boostUntil === undefined) s.profile.boostUntil = null;
    // Comptes créés avant le parcours post-inscription : ne pas le leur réimposer.
    if (typeof s.profile.onboardingDone !== "boolean") s.profile.onboardingDone = true;
    if (!Array.isArray(s.profile.interests)) s.profile.interests = [];
    if (s.profile.lookingFor === undefined || !(s.profile.lookingFor === null || isLookingFor(s.profile.lookingFor))) s.profile.lookingFor = null;
    if (s.profile.badge !== "on" && s.profile.badge !== "off") s.profile.badge = "auto";
    if (s.profile.restrictedScope !== "messages" && s.profile.restrictedScope !== "discover") s.profile.restrictedScope = "all";
    // Une restriction temporaire arrive automatiquement à échéance.
    if (s.profile.restrictedUntil) {
      const end = Date.parse(s.profile.restrictedUntil);
      if (!Number.isFinite(end)) s.profile.restrictedUntil = null;
      else if (end <= nowMs) { s.profile.restricted = false; s.profile.restrictedUntil = null; s.profile.restrictedScope = "all"; }
    }
    if (s.profile.compTier !== "premium" && s.profile.compTier !== "standard") s.profile.compTier = null;
    if (s.profile.compUnlimited !== true) s.profile.compUnlimited = false;
    if (!s.profile.compUnlimited && s.profile.compUntil) {
      const end = Date.parse(s.profile.compUntil);
      if (!Number.isFinite(end) || end <= nowMs) {
        s.profile.compTier = null;
        s.profile.compUntil = null;
        if (s.profile.plan === "paid" && (!s.profile.planExpiresAt || Date.parse(s.profile.planExpiresAt) <= nowMs)) s.profile.plan = "locked";
      }
    }
  }
  for (const proof of s.proofs) {
    if (proof.status !== "pending" && proof.status !== "approved" && proof.status !== "refused") proof.status = "pending";
    if (proof.reviewedAt === undefined) proof.reviewedAt = null;
    if (typeof proof.reviewNote !== "string") proof.reviewNote = "";
    if (typeof proof.auto !== "boolean") proof.auto = false;
    if (!Array.isArray(proof.checks)) proof.checks = [];
    // Anciennes preuves (avant multi-pays) : FCFA / Burkina Faso par défaut.
    proof.country = normalizeCountry(proof.country);
    proof.currency = normalizeCurrency(proof.currency ?? currencyOfCountry(proof.country));
    if (typeof proof.captureHash !== "string") proof.captureHash = "";
  }
  for (const thread of s.threads) {
    if (thread.ephemeralHours === undefined) thread.ephemeralHours = null;
    for (const m of thread.messages) {
      if (m.kind !== "profile" && m.kind !== "voice") m.kind = "text";
      if (m.expiresAt === undefined) m.expiresAt = null;
      if (m.readAt === undefined) m.readAt = null;
      if (typeof m.priority !== "boolean") m.priority = false;
      if (m.kind === "voice") {
        const voice = m.voice;
        const duration = Number(voice?.duration);
        if (!voice || !Number.isFinite(duration) || duration <= 0 || duration > MAX_VOICE_SECONDS + 1) {
          m.kind = "text";
          m.body = m.body || "Message vocal indisponible.";
          m.voice = undefined;
        } else {
          voice.duration = Math.round(duration);
          voice.url = str(voice.url);
          voice.key = typeof voice.key === "string" && /^(idb|local):[a-f0-9-]{36}$/i.test(voice.key) ? voice.key : undefined;
        }
      }
    }
  }
  for (const report of s.reports) {
    if (!["scam", "fake", "behavior", "spam", "other"].includes(report.reason)) report.reason = "other";
    if (!["open", "reviewed", "dismissed"].includes(report.status)) report.status = "open";
    if (report.handledAt === undefined) report.handledAt = null;
    if (typeof report.resolution !== "string") report.resolution = "";
  }
  return s;
}
function load(): State {
  const key = stateKey();
  if (!key) return emptyState();
  const raw = readRaw(key);
  if (!raw) return emptyState();
  let s: State;
  try { s = JSON.parse(raw); } catch { return fail("Les données locales sont illisibles. Elles n’ont pas été effacées.", 500, "storage_invalid"); }
  return normalizeState(s);
}
/** Lecture d’un compte local précis, utilisée par l’administration. */
function readStateAt(key: string): State | null {
  try {
    const raw = storage().getItem(key);
    if (!raw) return null;
    return normalizeState(JSON.parse(raw) as State);
  } catch { return null; }
}
function writeStateAt(key: string, state: State) {
  writeRaw(key, JSON.stringify(state));
}

export function setActiveIdentity(identity: { id: string; email?: string | null }) {
  if (identity.id !== activeUid) billing = null;
  activeUid = identity.id;
}
export function clearActiveIdentity() {
  activeUid = null;
  billing = null;
}
export function activeIdentity() {
  return activeUid;
}

const nextId = (rows: { id: number }[]) => rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
const isPremiumRec = (me: ProfileRec | null | undefined) => !!me && hasPremium(accessStatus(me), me.planTier);
const compActive = (me: ProfileRec | null | undefined) => !!me && !!me.compTier && (me.compUnlimited === true || (!!me.compUntil && Date.parse(me.compUntil) > Date.now()));
const hasBlueBadge = (u: ProfileRec) => u.badge === "on" || (u.badge !== "off" && accessStatus(u) === "active" && u.planTier === "premium");
const isBoosted = (me: ProfileRec, nowMs = Date.now()) => {
  const until = me.boostUntil ? Date.parse(me.boostUntil) : 0;
  return Number.isFinite(until) && until > nowMs;
};
const toUser = (u: ProfileRec): User => ({
  id: u.id, publicId: activeUid ?? undefined,
  name: u.name, email: u.email, country: normalizeCountry(u.country),
  gender: u.gender, age: u.age, quartier: u.quartier, city: u.city,
  bio: u.bio, avatar: u.avatar, inviteCode: u.inviteCode, plan: u.plan, planTier: normalizeTier(u.planTier),
  planExpiresAt: compActive(u) && u.compUnlimited ? null : u.planExpiresAt,
  premium: hasBlueBadge(u), discreetMode: !!u.discreetMode, restricted: u.restricted,
  restrictedUntil: u.restrictedUntil ?? null, restrictedScope: u.restrictedScope ?? "all",
  badge: u.badge ?? "auto", unlimited: compActive(u) && u.compUnlimited === true,
  banned: u.banned, active: u.active, createdAt: u.createdAt,
  interests: u.interests ?? [], lookingFor: u.lookingFor ?? null, onboardingDone: !!u.onboardingDone,
});
/** `revealLookingFor` n’est vrai que pour le membre lui-même ou un viewer Premium actif. */
const toPerson = (u: ProfileRec, revealLookingFor = false): Person => ({
  id: u.id, name: u.name, age: u.age, city: u.city, bio: u.bio, avatar: u.avatar,
  gender: u.gender, quartier: u.showQuartier ? u.quartier : "",
  interests: u.interests ?? [],
  ...(revealLookingFor ? { lookingFor: u.lookingFor ?? null } : {}),
  premium: hasBlueBadge(u),
  online: !u.discreetMode,
});
const toPhoto = (p: PhotoRec): Photo => ({
  id: p.id, userId: p.userId, caption: p.caption, createdAt: p.createdAt, local: !!p.local,
  localKey: p.local ? p.url : undefined, url: p.preview,
});
const toStory = (p: StoryRec, extra?: Partial<Story>): Story => ({ ...toPhoto(p), expiresAt: p.expiresAt, ...extra });
const mediaKeys = (p: PhotoRec) => [p.url, p.preview].filter((key) => !!key && /^(local|idb):/.test(key));

function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function avatarSvg(name: string) {
  const initial = (Array.from(name.trim())[0] || "?").replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="#e8e8ea"/><text x="180" y="218" font-size="124" text-anchor="middle" font-family="Arial" fill="#222">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
const inviteCodeFor = (name: string) =>
  `${name.normalize("NFD").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "SAFSEY"}${Math.random().toString(16).slice(2, 7).toUpperCase()}`;

/* ---------------- Profils du catalogue ---------------- */

/** `revealLookingFor` : uniquement pour un membre Premium actif (jamais visiteur ni Standard). */
const toSeedPerson = (seed: SeedProfile, revealLookingFor = false): Person => ({
  id: seed.id, name: seed.name, age: seed.age, city: seed.city, quartier: seed.quartier,
  bio: seed.bio, avatar: seed.photo, gender: seed.gender, job: seed.job, interests: seed.interests,
  ...(revealLookingFor ? { lookingFor: seed.lookingFor ?? null } : {}),
  premium: !!seed.premium, online: true,
});
const seedPhoto = (seed: SeedProfile): Photo => ({
  id: seed.id * 10, userId: seed.id, url: seed.photo, caption: "", local: false,
  createdAt: new Date(2026, 0, 1).toISOString(),
});
const seedBoosted = (seed: SeedProfile) => !!seed.premium && hash(`${seed.id}:boost`) % 4 === 0;

/* ---------------- Rotation des profils mobilisés ---------------- */

type Rotation = Record<string, string>;
function readRotation(): Rotation {
  try {
    const raw = storage().getItem(ROTATION_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}
function writeRotation(rotation: Rotation) {
  try { storage().setItem(ROTATION_KEY, JSON.stringify(rotation)); } catch { /* stockage plein : la rotation reste correcte localement */ }
}

/* ---------------- Contrôles globaux (démo, annonces) ---------------- */

type SeedOverrides = { hidden: number[]; boosted: number[] };
function readSeedOverrides(): SeedOverrides {
  try {
    const raw = storage().getItem(SEED_OVERRIDES_KEY);
    const parsed = raw ? JSON.parse(raw) as Partial<SeedOverrides> : {};
    return {
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter((id) => Number.isInteger(id)) : [],
      boosted: Array.isArray(parsed.boosted) ? parsed.boosted.filter((id) => Number.isInteger(id)) : [],
    };
  } catch { return { hidden: [], boosted: [] }; }
}
function writeSeedOverrides(next: SeedOverrides) {
  try { storage().setItem(SEED_OVERRIDES_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}
function seedIsHidden(id: number) {
  return readSeedOverrides().hidden.includes(id);
}
function seedIsBoosted(seed: SeedProfile) {
  return seedBoosted(seed) || readSeedOverrides().boosted.includes(seed.id);
}
function readAnnouncements(): Announcement[] {
  try {
    const raw = storage().getItem(ANNOUNCEMENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.title === "string" && typeof item.body === "string")
      .slice(0, 5).map((item) => ({
        id: Number(item.id) || 0, title: str(item.title).slice(0, 80),
        body: str(item.body).slice(0, 500), at: str(item.at) || now(),
      })).sort((a, b) => b.at.localeCompare(a.at));
  } catch { return []; }
}
function writeAnnouncements(list: Announcement[]) {
  try { storage().setItem(ANNOUNCEMENTS_KEY, JSON.stringify(list.slice(0, 5))); } catch { /* ignore */ }
  window.dispatchEvent(new Event(LOCAL_CHANGE));
}
export function announcementsList() {
  return { announcements: readAnnouncements() };
}

/**
 * Attribue au maximum deux profils du genre opposé, jamais réutilisés depuis
 * moins de 21 jours. Si le vivier est épuisé, on reprend le plus ancien.
 */
function assignCompanions(s: State, me: ProfileRec) {
  if (s.assignedAt) return;
  const target = oppositeGender(me.gender);
  const pool = seedsFor(target).filter((seed) => !s.blocked.includes(seed.id));
  if (!pool.length) { s.assignedAt = now(); return; }
  const rotation = readRotation();
  const nowMs = Date.now();
  const lastUsed = (seed: SeedProfile) => {
    const at = Date.parse(rotation[String(seed.id)] ?? "");
    return Number.isFinite(at) ? at : 0;
  };
  const fresh = pool.filter((seed) => nowMs - lastUsed(seed) >= ROTATION_COOLDOWN);
  const ranking = (fresh.length ? fresh : pool)
    .slice()
    .sort((a, b) => lastUsed(a) - lastUsed(b) || hash(`${me.email}:${a.id}`) - hash(`${me.email}:${b.id}`));
  const chosen = ranking.slice(0, Math.min(fresh.length ? 2 : 1, ranking.length));
  const start = Date.parse(me.createdAt) || nowMs;
  s.threads = chosen.map((seed) => ({
    profileId: seed.id,
    createdAt: now(),
    firstDueAt: new Date(start + scaledDelay(FIRST_MESSAGE_DELAY)).toISOString(),
    messages: [],
    pendingReplyAt: null,
    asked: [],
    lastReadAt: null,
    ephemeralHours: null,
  }));
  for (const seed of chosen) rotation[String(seed.id)] = now();
  writeRotation(rotation);
  s.assignedAt = now();
}

function applyBilling(me: ProfileRec, next: BillingState) {
  // Un abonnement offert par l’administration reste prioritaire sur la ligne
  // Supabase tant que sa durée court.
  if (compActive(me)) {
    me.planTier = normalizeTier(me.compTier);
    me.plan = "paid";
    me.planExpiresAt = me.compUnlimited ? UNLIMITED_END : me.compUntil ?? me.planExpiresAt;
    return;
  }
  me.planTier = normalizeTier(next.tier);
  if (next.status === "active") { me.plan = "paid"; me.planExpiresAt = next.expiresAt; }
  else if (next.status === "trial") { me.plan = "trial"; me.planExpiresAt = next.expiresAt; }
  else if (next.status === "expired") { me.plan = me.plan === "trial" ? "trial" : "paid"; me.planExpiresAt = next.expiresAt; }
  else { me.plan = "locked"; me.planExpiresAt = null; }
}

/** Crée ou rafraîchit le profil local à partir de l’identité Supabase. */
export function syncMember(identity: {
  id: string; email?: string | null; createdAt?: string; metadata: Record<string, unknown>;
}) {
  setActiveIdentity({ id: identity.id, email: identity.email });
  const s = load();
  const metadata = identity.metadata || {};
  const email = str(identity.email).trim().toLowerCase();
  const metadataName = str(metadata.name).trim() || str(metadata.full_name).trim();
  const name = metadataName.slice(0, 40) || email.split("@")[0].slice(0, 40) || "Membre";
  const rawAge = Number(metadata.age);
  const age = Number.isInteger(rawAge) && rawAge >= 18 && rawAge <= 80 ? rawAge : 25;
  const gender = metadata.gender === "female" ? "female" : "male";
  const quartier = str(metadata.quartier).trim().slice(0, 60);
  // Ville et quartier sont saisis librement ; le pays est choisi dans le catalogue (UEMOA, CEMAC, Guinée).
  const city = str(metadata.city).trim().slice(0, 60) || "Burkina Faso";
  const rawCountry = str(metadata.country);
  const country = countryFromInput(rawCountry) ?? normalizeCountry(undefined);
  const remoteAvatar = /^https:\/\//.test(str(metadata.avatar_url)) ? str(metadata.avatar_url).slice(0, 1500) : "";

  const isNewProfile = !s.profile;
  if (!s.profile) {
    const createdAt = identity.createdAt || now();
    s.profile = {
      id: 1, name, email, country, gender, age, quartier, city, bio: "",
      avatar: remoteAvatar || avatarSvg(name), inviteCode: inviteCodeFor(name),
      plan: "trial", planTier: "standard", planExpiresAt: new Date(Date.parse(createdAt) + TRIAL_DAYS * DAY).toISOString(),
      restricted: false, banned: false, active: true, createdAt,
      discoverable: true, showQuartier: true, matchesOnly: false, discreetMode: false, boostUntil: null,
      interests: [], lookingFor: null, onboardingDone: false,
      badge: "auto", restrictedUntil: null, restrictedScope: "all", compTier: null, compUntil: null, compUnlimited: false,
    };
    assignCompanions(s, s.profile);
  } else {
    // Les modifications locales font foi ; les métadonnées ne remplissent que les
    // champs jamais édités sur cet appareil.
    s.profile.email = email || s.profile.email;
    if (!s.profile.edited) {
      if (metadataName) s.profile.name = name;
      if (metadata.age !== undefined) s.profile.age = age;
      if (metadata.gender === "female" || metadata.gender === "male") s.profile.gender = gender;
      if (quartier) s.profile.quartier = quartier;
      if (str(metadata.city).trim()) s.profile.city = city;
      if (countryFromInput(rawCountry)) s.profile.country = country;
    }
    if (!s.profile.avatar && remoteAvatar) s.profile.avatar = remoteAvatar;
    if (!s.assignedAt) assignCompanions(s, s.profile);
  }
  if (billing) applyBilling(s.profile, billing);
  save(s);
  if (isNewProfile) attributePendingReferral(identity.id, s.profile.name, s.profile.email);
  return toUser(s.profile);
}

/** Indique si un compartiment local existe déjà pour ce compte (sans rien créer). */
export function hasLocalMember(uid: string): boolean {
  const key = stateKey(uid);
  return !!key && !!readStateAt(key)?.profile;
}

/**
 * Reprend le membre déjà en cache sur cet appareil pour ce compte, sans jamais
 * créer de fiche ni appeler le réseau. Utilisé comme repli hors ligne.
 */
export function resumeCachedMember(identity: { id: string; email?: string | null }): User | null {
  setActiveIdentity({ id: identity.id, email: identity.email });
  const s = load();
  return s.profile ? toUser(s.profile) : null;
}

/**
 * Hydrate le miroir local depuis la fiche Supabase du compte connecté
 * (`fetchOwnProfile`). La fiche distante fait foi pour tous les champs de
 * profil (nom, âge, genre, pays, ville, quartier, bio, centres d’intérêt,
 * intention, parcours, avatar, préférences de découverte) : une connexion sur
 * un autre appareil retrouve donc les mêmes données. Les données propres à
 * l’appareil (photos, messages, amitiés, abonnement, modération) sont
 * conservées. N’écrit jamais dans Supabase : aucune ligne n’est créée ici.
 */
export function hydrateMemberFromProfile(
  identity: { id: string; email?: string | null; createdAt?: string; metadata?: Record<string, unknown> | null },
  profile: OwnProfileRow,
): User {
  setActiveIdentity({ id: identity.id, email: identity.email });
  const s = load();
  const metadata = identity.metadata || {};
  const email = (identity.email ?? "").trim().toLowerCase();
  const metaName = str(metadata.name).trim() || str(metadata.full_name).trim();
  const profileName = str(profile.name).trim().slice(0, 40);
  // « Membre » est le libellé de repli d’une fiche encore vide : on préfère
  // alors le nom fourni à l’inscription s’il existe.
  const name = (profileName && profileName !== "Membre" ? profileName : metaName.slice(0, 40)) ||
    email.split("@")[0].slice(0, 40) || "Membre";

  const profileAge = Number(profile.age);
  const metaAge = Number(metadata.age);
  const profileAgeOk = Number.isInteger(profileAge) && profileAge >= 18 && profileAge <= 80;
  const metaAgeOk = Number.isInteger(metaAge) && metaAge >= 18 && metaAge <= 80;
  const age = profileAgeOk ? profileAge : metaAgeOk ? metaAge : 25;

  const profileGender = profile.gender === "female" || profile.gender === "male" ? profile.gender : null;
  const metaGender = metadata.gender === "female" || metadata.gender === "male" ? metadata.gender : null;
  const gender = profileGender || metaGender || "male";

  const profileCity = str(profile.city).trim().slice(0, 60);
  const metaCity = str(metadata.city).trim().slice(0, 60);
  const city = profileCity || metaCity || "Burkina Faso";
  const profileQuartier = str(profile.quartier).trim().slice(0, 60);
  const metaQuartier = str(metadata.quartier).trim().slice(0, 60);
  const quartier = profileQuartier || metaQuartier;
  const profileCountry = countryFromInput(str(profile.country));
  const metaCountry = countryFromInput(str(metadata.country));
  const country = profileCountry ?? metaCountry ?? normalizeCountry(undefined);

  const bio = typeof profile.bio === "string" ? profile.bio.slice(0, 180) : "";
  const avatar = typeof profile.avatar_url === "string" && /^https:\/\/[^\s]+$/i.test(profile.avatar_url)
    ? profile.avatar_url.slice(0, 1500) : "";
  const interests = normalizeInterests(profile.interests ?? []);
  const lookingFor = isLookingFor(profile.looking_for) ? profile.looking_for : null;
  // Critère clair : `onboarding_completed` fait foi ; pour une ancienne base
  // dépourvue de cette colonne (repli SELECT public), les informations
  // obligatoires présentes sur la fiche distante suffisent à dire complète.
  const onboardingDone = !ownProfileNeedsOnboarding(profile);

  const isNewProfile = !s.profile;
  if (!s.profile) {
    const created = profile.created_at && Number.isFinite(Date.parse(profile.created_at))
      ? profile.created_at
      : identity.createdAt || now();
    s.profile = {
      id: 1, name, email, country, gender, age, quartier, city, bio,
      avatar: avatar || avatarSvg(name), inviteCode: inviteCodeFor(name),
      plan: "trial", planTier: "standard", planExpiresAt: new Date(Date.parse(created) + TRIAL_DAYS * DAY).toISOString(),
      restricted: false, banned: false, active: true, createdAt: created,
      discoverable: true, showQuartier: true, matchesOnly: false, discreetMode: false, boostUntil: null,
      interests, lookingFor, onboardingDone,
      badge: "auto", restrictedUntil: null, restrictedScope: "all", compTier: null, compUntil: null, compUnlimited: false,
      edited: true,
    };
    assignCompanions(s, s.profile);
  } else {
    const me = s.profile;
    me.name = name;
    if (email) me.email = email;
    me.country = country;
    me.gender = gender;
    me.age = age;
    me.quartier = quartier;
    me.city = city;
    me.bio = bio;
    me.interests = interests;
    me.lookingFor = lookingFor;
    me.onboardingDone = onboardingDone;
    if (avatar) me.avatar = avatar;
    else if (!me.avatar) me.avatar = avatarSvg(name);
    if (profile.created_at && Number.isFinite(Date.parse(profile.created_at))) me.createdAt = profile.created_at;
    me.edited = true;
    if (!s.assignedAt) assignCompanions(s, me);
  }
  if (billing) applyBilling(s.profile, billing);
  save(s);
  // Préférences de découverte enregistrées sur la fiche Supabase (autre appareil).
  hydrateDiscovery(s.profile.id, profile.discovery);
  if (isNewProfile) attributePendingReferral(identity.id, s.profile.name, s.profile.email);
  return toUser(s.profile);
}

/** Mémorise l’abonnement Supabase pour que l’interface synchrone puisse l’afficher. */
export function setBilling(next: BillingState | null) {
  billing = next;
  const s = load();
  if (s.profile) {
    if (next) applyBilling(s.profile, next);
    else { s.profile.plan = "locked"; s.profile.planExpiresAt = null; }
    save(s);
  }
}

export function currentUser(): User | null {
  if (!activeUid) return null;
  const s = load();
  return s.profile ? toUser(s.profile) : null;
}
function requireMe(allowExpired = false): ProfileRec {
  return requireFrom(load(), allowExpired);
}
function requireFrom(s: State, allowExpired = false): ProfileRec {
  const me = s.profile;
  if (!me) fail("Connectez-vous avec Supabase pour continuer.", 401, "not_registered");
  const status = accessStatus(me);
  if (status === "banned") fail("Ce compte est banni.", 403, status);
  if (status === "restricted") fail("Ce compte est restreint.", 403, status);
  if (allowExpired) return me;
  if (!canInteract(status)) {
    if (status === "expired") {
      fail(me.plan === "trial"
        ? "Votre journée de découverte est terminée. Activez un abonnement Standard ou Premium pour interagir."
        : "Votre abonnement a expiré. Renouvelez-le pour retrouver les interactions.", 403, "expired");
    }
    if (status === "trial") fail("Activez un abonnement Standard ou Premium pour interagir, écrire et partager.", 403, "locked");
    fail("Activez un abonnement Standard ou Premium pour interagir.", 403, "locked");
  }
  return me;
}

/* ---------------- Amitiés, partages et statistiques Premium ---------------- */

function friendshipOf(s: State, profileId: number): { status: FriendStatus; since: string | null } {
  const rec = s.friends.find((f) => f.profileId === profileId);
  if (!rec) return { status: "none", since: null };
  if (rec.status === "accepted") return { status: "friends", since: rec.acceptedAt || rec.createdAt };
  return { status: rec.direction === "sent" ? "pending_sent" : "pending_received", since: null };
}

function recentIso(seed: number, maxHours = 120) {
  const hours = seed % maxHours;
  const minutes = (seed >>> 4) % 60;
  return new Date(Date.now() - hours * HOUR - minutes * 60_000).toISOString();
}
function pickSeeds(subjectId: number, salt: string, count: number, pool: SeedProfile[]) {
  return pool.filter((p) => p.id !== subjectId)
    .slice()
    .sort((a, b) => hash(`${subjectId}:${salt}:${a.id}`) - hash(`${subjectId}:${salt}:${b.id}`))
    .slice(0, Math.min(count, pool.length));
}
function premiumPeople(subject: string, salt: string, count: number, pool: SeedProfile[], withOn = false): PremiumPerson[] {
  return pickSeeds(Number.isFinite(Number(subject)) ? Number(subject) : hash(subject), salt, count, pool).map((p) => ({
    id: p.id, name: p.name, avatar: p.photo,
    at: recentIso(hash(`${subject}:${salt}:${p.id}`)),
    ...(withOn ? { on: hash(`${p.id}:${salt}:${subject}`) % 3 === 0 ? "Profil" : "Photo 1" } : {}),
  }));
}
function seedPremiumStats(seed: SeedProfile, s: State): PremiumStats {
  const subject = `seed:${seed.id}`;
  const seedId = seed.id;
  const sharesBase = 3 + (hash(`${seed.id}:shares`) % 34);
  return {
    likesReceived: 120 + (hash(`${seed.name}:likes`) % 900),
    shares: sharesBase + s.shares.filter((x) => x.profileId === seedId).length,
    profileViews: 180 + (hash(`${seed.name}:views`) % 1400),
    visitors: premiumPeople(subject, "visit", 7, SEED_PROFILES),
    likedBy: premiumPeople(subject, "like", 6, SEED_PROFILES, true),
    sharedBy: premiumPeople(subject, "share", 5, SEED_PROFILES),
  };
}
function ownPremiumStats(me: ProfileRec, s: State): PremiumStats {
  const subject = `me:${me.inviteCode}:${me.email}`;
  const pool = seedsFor(oppositeGender(me.gender));
  const seedId = 1;
  const extra = s.shares.filter((x) => x.profileId === seedId).length;
  return {
    likesReceived: 18 + (hash(`${subject}:likes`) % 140),
    shares: 2 + (hash(`${subject}:shares`) % 12) + extra,
    profileViews: 40 + (hash(`${subject}:views`) % 260),
    visitors: premiumPeople(subject, "visit", Math.min(6, pool.length), pool),
    likedBy: premiumPeople(subject, "like", Math.min(5, pool.length), pool, true),
    sharedBy: premiumPeople(subject, "share", Math.min(4, pool.length), pool),
  };
}

function unreadCount(s: State, thread: ThreadRec, nowMs = Date.now()) {
  void s;
  const since = thread.lastReadAt ? Date.parse(thread.lastReadAt) : 0;
  return thread.messages.filter((m) => !m.fromMe && !isExpired(m, nowMs) && Date.parse(m.at) > since).length;
}
function isExpired(m: MsgRec, nowMs: number) {
  const end = m.expiresAt ? Date.parse(m.expiresAt) : NaN;
  return Number.isFinite(end) && end <= nowMs;
}
/** Supprime les messages éphémères arrivés à échéance. Retourne le nombre retiré. */
function purgeExpired(s: State, nowMs: number) {
  let removed = 0;
  for (const thread of s.threads) {
    const before = thread.messages.length;
    thread.messages = thread.messages.filter((m) => !isExpired(m, nowMs));
    removed += before - thread.messages.length;
  }
  return removed;
}

export function sessionPayload(): SessionPayload {
  const s = load();
  const me = s.profile;
  const status = accessStatus(me);
  const nowMs = Date.now();
  return {
    me: me ? toUser(me) : null,
    status,
    daysLeft: me ? daysLeft(me) : 0,
    freeDays: billing?.freeDays ?? 0,
    unread: s.threads.reduce((total, thread) => total + unreadCount(s, thread, nowMs), 0),
  };
}
/* ---------------- Signalements ---------------- */

const REPORT_REASONS: ReportReason[] = ["scam", "fake", "behavior", "spam", "other"];

/** Signale un profil ou une discussion. Disponible à tout membre connecté. */
export function reportProfile(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s, true);
  const profileId = intId(body.profileId);
  const seed = SEED_BY_ID.get(profileId);
  if (!seed) fail("Ce profil n’est pas disponible.", 404);
  if (seed.gender === me.gender) fail("Ce profil ne correspond pas à vos préférences.", 403);
  if (s.blocked.includes(seed.id)) fail("Ce profil est bloqué.", 403);
  const reason = str(body.reason) as ReportReason;
  if (!REPORT_REASONS.includes(reason)) fail("Choisissez un motif de signalement.");
  const details = str(body.details).trim();
  if (details.length > 500) fail("La précision est trop longue (500 caractères maximum).");
  if (reason === "other" && details.length < 3) fail("Précisez le motif du signalement.");
  const existing = s.reports.find((report) => report.profileId === seed.id && report.status === "open");
  if (existing) {
    existing.reason = reason;
    existing.details = details;
    existing.createdAt = now();
    save(s);
    return { ok: true, report: { ...existing } as Report, updated: true };
  }
  const report: ReportRec = {
    id: nextId(s.reports), profileId: seed.id, reporterId: me.id, reason, details,
    status: "open", createdAt: now(), handledAt: null, resolution: "",
  };
  s.reports.push(report);
  save(s);
  return { ok: true, report: { ...report } as Report, updated: false };
}

export function reportsList() {
  const s = load(), me = requireFrom(s, true);
  return {
    reports: s.reports.map((report) => ({
      ...report,
      targetName: SEED_BY_ID.get(report.profileId)?.name ?? "Profil",
      targetAvatar: SEED_BY_ID.get(report.profileId)?.photo ?? "",
      reporterName: me.name,
    })),
  };
}

/* ---------------- Fil / stories / photos ---------------- */

function seedCard(seed: SeedProfile, s: State, revealLookingFor = false): FeedCard {
  return {
    id: `seed:${seed.id}`, isOwn: false, profileOnly: false, user: toSeedPerson(seed, revealLookingFor),
    photos: [seedPhoto(seed)],
    liked: s.liked.includes(seed.id), hasStory: false,
    boosted: seedIsBoosted(seed), sharedByMe: s.shares.some((x) => x.profileId === seed.id),
  };
}

export function feed() {
  const s = load(), me = s.profile;
  // Avant inscription, les 40 profils du catalogue restent visibles pour donner
  // envie de créer un compte. Les interactions, elles, demandent un compte.
  if (!me) {
    const cards = SEED_PROFILES
      .filter((seed) => !s.blocked.includes(seed.id) && !s.passed.includes(seed.id) && !seedIsHidden(seed.id))
      .map((seed) => seedCard(seed, s))
      // Les profils Premium mis en avant (boost) ouvrent le fil, ordre stable ensuite.
      .sort((a, b) => Number(!!b.boosted) - Number(!!a.boosted));
    return { status: "visitor" as const, me: null, cards };
  }
  const gallery = s.photos.filter((p) => !p.hidden)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
    .map(toPhoto).filter((p) => p.url);
  const live = s.stories.filter((x) => Date.parse(x.expiresAt) > Date.now() && !x.hidden);
  const boosted = isBoosted(me);
  const social = { liked: false, hasStory: live.length > 0, isOwn: true, boosted, sharedByMe: false };
  const cards: FeedCard[] = [];
  for (let i = 0; i < gallery.length; i++) {
    cards.push({
      ...social, id: `photo:${gallery[i].id}`, profileOnly: false, user: toPerson(me),
      photos: Array.from({ length: Math.min(8, gallery.length) }, (_, offset) => gallery[(i + offset) % gallery.length]),
    });
  }
  if (!gallery.length) {
    cards.push({
      ...social, id: `profile:${me.id}`, profileOnly: true, user: toPerson(me),
      photos: [{ id: -me.id, userId: me.id, url: me.avatar || avatarSvg(me.name), caption: "", createdAt: me.createdAt, local: false }],
    });
  }
  const premiumViewer = isPremiumRec(me);
  const seeds = seedsFor(oppositeGender(me.gender))
    .filter((seed) => !s.blocked.includes(seed.id) && !s.passed.includes(seed.id) && !seedIsHidden(seed.id))
    .map((seed) => seedCard(seed, s, premiumViewer))
    .sort((a, b) => Number(!!b.boosted) - Number(!!a.boosted));
  cards.push(...seeds);
  return { status: accessStatus(me), me: { id: me.id }, cards };
}

export function storiesList() {
  const s = load(), me = s.profile;
  if (!me) return { stories: [] as Story[], meId: 0 };
  const stories = s.stories.filter((x) => Date.parse(x.expiresAt) > Date.now() && !x.hidden)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
    .map((x) => toStory(x, {
      userName: me.name, userAvatar: me.avatar,
      viewed: s.storyViews.some((v) => v.storyId === x.id && v.viewerId === me.id),
    })).filter((story) => story.url);
  return { stories, meId: me.id };
}

type CreatedPhoto = { ok: true; photo: Photo };
type CreatedStory = { ok: true; story: Story };

async function createMedia(body: Record<string, unknown>, kind: "photo"): Promise<CreatedPhoto>;
async function createMedia(body: Record<string, unknown>, kind: "story"): Promise<CreatedStory>;
async function createMedia(body: Record<string, unknown>, kind: "photo" | "story"): Promise<CreatedPhoto | CreatedStory> {
  const s = load(), me = requireFrom(s);
  let row: PhotoRec;
  const remoteUrl = isRemoteUrl(body.url) ? body.url : "";
  if (remoteUrl) {
    const remote = toRemoteRef(body.remote);
    if (!remote) fail("Référence du stockage distant manquante. Renvoyez la photo.");
    row = {
      id: nextId(kind === "photo" ? s.photos : s.stories), userId: me.id, url: remoteUrl,
      preview: isRemoteUrl(body.preview) ? body.preview : remoteUrl,
      caption: str(body.caption).trim().slice(0, 140), local: false, hidden: false, createdAt: now(), storage: remote,
    };
  } else {
    if (!validRaster(body.preview)) fail("Choisissez une image JPEG, PNG ou WebP valide et compressée.");
    const preview = await putPreview(body.preview);
    const original = str(body.url);
    const local = /^local:[a-f0-9-]{36}$/i.test(original);
    row = {
      id: nextId(kind === "photo" ? s.photos : s.stories), userId: me.id, url: local ? original : preview,
      preview, caption: str(body.caption).trim().slice(0, 140), local: true, hidden: false, createdAt: now(), storage: null,
    };
  }
  try {
    if (kind === "photo") s.photos.push(row);
    else s.stories.push({ ...row, expiresAt: new Date(Date.now() + DAY).toISOString() });
    save(s);
  } catch (error) {
    if (row.local) await deleteLocalPhoto(row.preview);
    throw error;
  }
  return kind === "photo"
    ? { ok: true, photo: toPhoto(row) }
    : { ok: true, story: toStory(s.stories.at(-1)!) };
}
export const createPhoto = (body: Record<string, unknown>) => createMedia(body, "photo");
export const createStory = (body: Record<string, unknown>) => createMedia(body, "story");

async function deleteMedia(body: Record<string, unknown>, kind: "photo" | "story") {
  const s = load(), me = requireFrom(s, true), id = num(body.id);
  const rows = kind === "photo" ? s.photos : s.stories;
  const item = rows.find((p) => p.id === id && p.userId === me.id);
  if (!item) fail("Publication introuvable.", 404);
  if (kind === "photo") s.photos = s.photos.filter((p) => p.id !== id);
  else { s.stories = s.stories.filter((p) => p.id !== id); s.storyViews = s.storyViews.filter((v) => v.storyId !== id); }
  save(s);
  const used = new Set([...s.photos, ...s.stories].flatMap(mediaKeys));
  await Promise.all(mediaKeys(item).filter((key) => !used.has(key)).map(deleteLocalPhoto));
  await deleteRemoteRefs([item.storage]);
  return { ok: true };
}

/** Supprime au mieux les fichiers distants (Vercel Blob, Supabase Storage ou VPS). */
async function deleteRemoteRefs(refs: (RemoteRef | null | undefined)[]) {
  const valid = refs.filter((ref): ref is RemoteRef => !!ref);
  if (!valid.length) return;
  try {
    const { deleteRemoteMedia } = await import("@/lib/storage");
    await Promise.all(valid.map((remote) => deleteRemoteMedia(remote)));
  } catch { /* nettoyage au mieux : les métadonnées locales sont déjà supprimées */ }
}
export const deletePhoto = (body: Record<string, unknown>) => deleteMedia(body, "photo");
export const deleteStory = (body: Record<string, unknown>) => deleteMedia(body, "story");

export function viewStory(body: Record<string, unknown>) {
  const s = load(), me = s.profile;
  if (me && canInteract(accessStatus(me))) {
    const id = num(body.storyId);
    if (s.stories.some((x) => x.id === id && !x.hidden) && !s.storyViews.some((v) => v.storyId === id && v.viewerId === me.id)) {
      s.storyViews.push({ storyId: id, viewerId: me.id });
      save(s);
    }
  }
  return { ok: true };
}

/* ---------------- Profils ---------------- */

export function getProfile(id: number) {
  const s = load(), me = s.profile;
  const seed = SEED_BY_ID.get(id);
  if (seed) {
    if (seedIsHidden(seed.id)) fail("Ce profil n’est plus disponible.", 404);
    if (me) {
      const existing = s.profileViews.find((v) => v.profileId === seed.id);
      const nowMs = Date.now();
      if (!existing || nowMs - Date.parse(existing.at) > 5 * 60_000) {
        if (existing) existing.at = now();
        else s.profileViews.push({ profileId: seed.id, at: now() });
        try { save(s); } catch { /* la consultation reste visible même si le stockage est plein */ }
      }
    }
    const friend = friendshipOf(s, seed.id);
    // Seuls les membres Premium actifs voient ce que recherchent les autres profils.
    const reveal = isPremiumRec(me);
    const profile: ProfileData = {
      user: toSeedPerson(seed, reveal),
      photos: [seedPhoto(seed)],
      stories: [],
      likedByMe: !!me && s.liked.includes(seed.id),
      friendship: friend.status,
      friendsSince: friend.since,
      premiumStats: me && isPremiumRec(me) ? seedPremiumStats(seed, s) : null,
      isMe: false,
      inviteClicks: 0,
      sharedByMe: s.shares.some((x) => x.profileId === seed.id),
    };
    return { profile, meId: me?.id ?? 0 };
  }
  const current = requireFrom(s, true);
  if (id !== current.id) fail("Ce profil n’est plus disponible.", 404);
  const profile: ProfileData = {
    user: toPerson(current, true),
    photos: s.photos.filter((p) => !p.hidden).sort((a, b) => b.id - a.id).map(toPhoto),
    stories: s.stories.filter((p) => !p.hidden && Date.parse(p.expiresAt) > Date.now()).sort((a, b) => b.id - a.id)
      .map((p) => toStory(p, { userName: current.name, userAvatar: current.avatar })),
    likedByMe: false,
    friendship: "none",
    friendsSince: null,
    premiumStats: isPremiumRec(current) ? ownPremiumStats(current, s) : null,
    isMe: true, inviteClicks: inviteClicksFor(current.inviteCode), sharedByMe: false,
    boostedUntil: current.boostUntil ?? null,
  };
  return { profile, meId: current.id };
}

export function updateProfile(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s, true), patch: Partial<ProfileRec> = {};
  for (const key of ["name", "city", "quartier", "bio"] as const) {
    if (!(key in body)) continue;
    const value = str(body[key]).trim(), max = { name: 40, city: 60, quartier: 60, bio: 180 }[key];
    if (value.length > max || key !== "bio" && value.length < 2) fail("Vérifiez le nom, la ville et le quartier.");
    patch[key] = value;
  }
  if ("country" in body) {
    const code = countryFromInput(body.country);
    if (!code) fail("Choisissez un pays proposé (UEMOA, CEMAC ou Guinée).");
    patch.country = code;
  }
  if ("age" in body) { const age = num(body.age); if (age < 18 || age > 80) fail("L’âge doit être compris entre 18 et 80 ans."); patch.age = age; }
  // Centres d’intérêt et intention (« Ce que je recherche ») : modifiables par tous
  // les membres connectés, y compris pendant l’essai ou le parcours post-inscription.
  if ("interests" in body) patch.interests = normalizeInterests(body.interests);
  if ("lookingFor" in body) {
    const value = body.lookingFor;
    if (value === null || value === undefined || value === "") patch.lookingFor = null;
    else if (isLookingFor(value)) patch.lookingFor = value;
    else fail("Choisissez ce que vous recherchez parmi les options proposées.");
  }
  if ("onboardingDone" in body) patch.onboardingDone = body.onboardingDone !== false;
  if ("avatarUrl" in body && body.avatarUrl) {
    if (!isRemoteUrl(body.avatarUrl)) fail("Photo de profil invalide.");
    patch.avatar = body.avatarUrl;
  } else if ("avatar" in body) {
    if (!validRaster(body.avatar) || body.avatar.length > 350_000) fail("Photo de profil invalide ou trop lourde.");
    patch.avatar = body.avatar;
  }
  if (!Object.keys(patch).length) fail("Aucune modification reçue.");
  Object.assign(me, patch);
  me.edited = true;
  save(s);
  return { ok: true, user: toUser(me) };
}

/** Boost de profil (Premium actif) : mise en avant pendant 24 heures. */
export function boostProfile() {
  const s = load(), me = requireFrom(s);
  if (!isPremiumRec(me)) fail("Le boost de profil est réservé aux membres Premium.", 403, "premium_required");
  const until = new Date(Date.now() + BOOST_HOURS * HOUR).toISOString();
  me.boostUntil = until;
  save(s);
  return { ok: true, boostUntil: until };
}

export function action(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s);
  const toId = intId(body.toId);
  const seed = SEED_BY_ID.get(toId);
  if (!seed) fail("Ce profil n’est pas disponible.", 404);
  if (toId === me.id) fail("Vous ne pouvez pas interagir avec votre propre profil.");
  if (seed.gender === me.gender) fail("Ce profil ne correspond pas à vos préférences.", 403);
  if (s.blocked.includes(seed.id)) fail("Ce profil est bloqué.", 403);
  const type = str(body.type);
  const reply = (active: boolean) => ({ ok: true, active, matched: false, friendStatus: friendshipOf(s, seed.id).status });
  const toggle = (list: number[]) => {
    const active = !list.includes(seed.id);
    const next = active ? [...list, seed.id] : list.filter((value) => value !== seed.id);
    return { active, next };
  };
  switch (type) {
    case "like": case "unlike": {
      const { active, next } = toggle(s.liked);
      s.liked = next;
      save(s);
      return reply(type === "like" ? active : !active);
    }
    case "pass": {
      if (!s.passed.includes(seed.id)) s.passed.push(seed.id);
      save(s);
      return reply(false);
    }
    case "friend_request": {
      const existing = s.friends.find((f) => f.profileId === seed.id);
      if (existing) {
        if (existing.status === "accepted") return reply(true);
        if (existing.direction === "sent") return reply(true);
        existing.status = "pending";
        existing.direction = "sent";
        existing.createdAt = now();
        existing.acceptAt = new Date(Date.now() + scaledDelay(FRIEND_ACCEPT_DELAY)).toISOString();
      } else {
        s.friends.push({
          profileId: seed.id, status: "pending", direction: "sent", createdAt: now(),
          acceptAt: new Date(Date.now() + scaledDelay(FRIEND_ACCEPT_DELAY)).toISOString(), acceptedAt: null,
        });
      }
      save(s);
      return reply(true);
    }
    case "friend_cancel": {
      s.friends = s.friends.filter((f) => !(f.profileId === seed.id && f.status === "pending" && f.direction === "sent"));
      save(s);
      return reply(false);
    }
    case "friend_accept": {
      const record = s.friends.find((f) => f.profileId === seed.id && f.status === "pending" && f.direction === "received");
      if (record) {
        record.status = "accepted";
        record.acceptedAt = now();
        record.acceptAt = null;
        save(s);
        return reply(true);
      }
      return reply(friendshipOf(s, seed.id).status === "friends");
    }
    case "friend_decline": {
      s.friends = s.friends.filter((f) => !(f.profileId === seed.id && f.status === "pending" && f.direction === "received"));
      save(s);
      return reply(false);
    }
    case "friend_remove": {
      s.friends = s.friends.filter((f) => f.profileId !== seed.id);
      save(s);
      return reply(false);
    }
    default: return fail("Action inconnue.");
  }
}

/* ---------------- Amitiés et partages ---------------- */

export function friendsList(): FriendsPayload {
  const s = load(), me = requireMe(true);
  const friends: Friend[] = [];
  const pending: FriendRequest[] = [];
  for (const record of s.friends) {
    const seed = SEED_BY_ID.get(record.profileId);
    if (!seed || seed.gender === me.gender || s.blocked.includes(seed.id)) continue;
    if (record.status === "accepted") friends.push({ ...toSeedPerson(seed), since: record.acceptedAt || record.createdAt });
    else pending.push({ ...toSeedPerson(seed), direction: record.direction });
  }
  friends.sort((a, b) => (b.since || "").localeCompare(a.since || ""));
  return { friends, pending };
}

export function shareProfile(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s);
  const nowMs = Date.now();
  purgeExpired(s, nowMs);
  const profileId = intId(body.profileId), friendId = intId(body.friendId);
  const target = SEED_BY_ID.get(profileId), friend = SEED_BY_ID.get(friendId);
  if (!target || !friend) fail("Ce profil n’est pas disponible.", 404);
  if (profileId === friendId) fail("Choisissez un autre ami pour partager ce profil.");
  if (target.gender === me.gender || friend.gender === me.gender) fail("Ce profil ne correspond pas à vos préférences.", 403);
  if (s.blocked.includes(friend.id)) fail("Ce profil est bloqué.", 403);
  if (friendshipOf(s, friend.id).status !== "friends") {
    fail("Ajoutez d’abord cette personne en ami pour lui partager un profil.", 403);
  }
  let thread = s.threads.find((item) => item.profileId === friend.id);
  if (!thread) {
    thread = {
      profileId: friend.id, createdAt: now(), firstDueAt: null, messages: [],
      pendingReplyAt: null, asked: [], lastReadAt: now(), ephemeralHours: null,
    };
    s.threads.push(thread);
  }
  const at = new Date(nowMs).toISOString();
  const message: MsgRec = {
    id: nextMessageId(s), fromMe: true, body: `Profil partagé : ${target.name}, ${target.age} ans`, at,
    kind: "profile", profileId: target.id,
    expiresAt: thread.ephemeralHours ? new Date(nowMs + thread.ephemeralHours * HOUR).toISOString() : null,
    readAt: null, priority: isPremiumRec(me),
  };
  thread.messages.push(message);
  thread.lastReadAt = at;
  s.shares.push({ profileId: target.id, friendId: friend.id, at });
  save(s);
  return { ok: true, message: toMessage(thread, message, me.id), friend: toSeedPerson(friend) };
}

/* ---------------- Conversations ---------------- */

function nextMessageId(s: State) {
  let max = 0;
  for (const thread of s.threads) for (const message of thread.messages) max = Math.max(max, message.id);
  return max + 1;
}
const isLocalMediaKey = (value: string | undefined) => !!value && /^(local|idb):[a-f0-9-]{36}$/i.test(value);
function toMessage(thread: ThreadRec, message: MsgRec, meId: number): Message {
  const voice = message.voice;
  return {
    id: message.id,
    fromId: message.fromMe ? meId : thread.profileId,
    toId: message.fromMe ? thread.profileId : meId,
    body: message.body,
    createdAt: message.at,
    kind: message.kind === "profile" ? "profile" : message.kind === "voice" ? "voice" : "text",
    ...(message.profileId ? { profileId: message.profileId } : {}),
    ...(message.kind === "voice" && voice ? {
      voice: {
        url: voice.url,
        duration: Math.min(MAX_VOICE_SECONDS, Math.max(1, Math.round(voice.duration))),
        ...(isLocalMediaKey(voice.url) ? { localKey: voice.url } : {}),
      },
    } : {}),
    expiresAt: message.expiresAt ?? null,
    readAt: message.readAt ?? null,
    priority: !!message.priority,
  };
}

export function messagesList(): { conversations: Conversation[]; meId: number };
export function messagesList(withId: number): {
  messages: Message[]; meId: number; partner: Person; canSend: boolean; premium: boolean;
  ephemeralHours: number | null; friendship: FriendStatus; readReceipts: boolean;
};
export function messagesList(withId?: number) {
  const s = load(), me = requireFrom(s);
  const nowMs = Date.now();
  const purged = purgeExpired(s, nowMs);
  if (withId !== undefined) {
    const seed = SEED_BY_ID.get(withId);
    if (!seed) fail("Cette conversation n’est pas disponible.", 404);
    if (seed.gender === me.gender) fail("Ce profil ne correspond pas à vos préférences.", 403);
    const thread = s.threads.find((item) => item.profileId === withId);
    if (thread) thread.lastReadAt = new Date(nowMs).toISOString();
    if (purged || thread) save(s);
    const premium = isPremiumRec(me);
    return {
      messages: thread ? thread.messages.map((message) => toMessage(thread, message, me.id)) : [],
      meId: me.id,
      partner: toSeedPerson(seed),
      canSend: canInteract(accessStatus(me)) && !s.blocked.includes(seed.id),
      premium,
      ephemeralHours: thread?.ephemeralHours ?? null,
      friendship: friendshipOf(s, seed.id).status,
      readReceipts: premium,
    };
  }
  if (purged) save(s);
  const conversations: Conversation[] = s.threads
    .flatMap((thread) => {
      const seed = SEED_BY_ID.get(thread.profileId);
      const last = thread.messages.at(-1);
      if (!seed || !last) return [];
      const lastBody = last.kind === "profile"
        ? `Profil partagé : ${SEED_BY_ID.get(last.profileId ?? 0)?.name ?? "profil"}`
        : last.kind === "voice"
          ? `Message vocal · ${Math.floor((last.voice?.duration ?? 0) / 60)}:${String((last.voice?.duration ?? 0) % 60).padStart(2, "0")}`
          : last.body;
      return [{
        user: toSeedPerson(seed),
        lastBody,
        lastAt: last.at,
        unread: unreadCount(s, thread, nowMs),
        friend: friendshipOf(s, seed.id).status === "friends",
        ephemeralHours: thread.ephemeralHours,
      }];
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { conversations, meId: me.id };
}

export function sendMessage(body: Record<string, unknown>): { ok: true; message: Message } {
  const s = load(), me = requireFrom(s);
  const nowMs = Date.now();
  const purged = purgeExpired(s, nowMs);
  const toId = intId(body.toId);
  const seed = SEED_BY_ID.get(toId);
  if (!seed) fail("Cette personne n’est pas disponible.", 404);
  if (seed.gender === me.gender) fail("Ce profil ne correspond pas à vos préférences.", 403);
  if (s.blocked.includes(seed.id)) fail("Ce profil est bloqué.", 403);
  const text = str(body.body).trim();
  const voiceBody = body.voice && typeof body.voice === "object" ? body.voice as Record<string, unknown> : null;
  let voice: VoiceRec | null = null;
  if (voiceBody) {
    const duration = Number(voiceBody.duration);
    if (!Number.isFinite(duration) || duration < 1 || duration > MAX_VOICE_SECONDS) {
      fail(`Le message vocal doit durer entre 1 seconde et ${MAX_VOICE_SECONDS / 60} minutes.`);
    }
    const remote = toRemoteRef(voiceBody.remote);
    const url = isRemoteUrl(voiceBody.url) ? voiceBody.url : "";
    const key = isLocalMediaKey(str(voiceBody.key)) ? str(voiceBody.key) : "";
    if (!remote && !url && !key) fail("Le message vocal n’a pas pu être enregistré. Réessayez.");
    voice = {
      url: url || key, duration: Math.round(duration),
      ...(key ? { key } : {}), remote,
    };
  } else if (!text) fail("Écrivez un message avant d’envoyer.");
  if (text.length > 800) fail("Votre message est trop long (800 caractères maximum).");

  let thread = s.threads.find((item) => item.profileId === seed.id);
  if (!thread) {
    thread = {
      profileId: seed.id, createdAt: now(), firstDueAt: null, messages: [],
      pendingReplyAt: null, asked: [], lastReadAt: null, ephemeralHours: null,
    };
    s.threads.push(thread);
  }
  const at = new Date(nowMs).toISOString();
  const message: MsgRec = {
    id: nextMessageId(s), fromMe: true, body: voice ? "" : text, at,
    kind: voice ? "voice" : "text",
    ...(voice ? { voice } : {}),
    expiresAt: thread.ephemeralHours ? new Date(nowMs + thread.ephemeralHours * HOUR).toISOString() : null,
    readAt: null, priority: isPremiumRec(me),
  };
  thread.messages.push(message);
  // L’utilisateur a écrit le premier : le profil répond 30 minutes plus tard au
  // lieu d’envoyer son message d’ouverture une heure après l’inscription.
  if (!thread.messages.some((item) => !item.fromMe)) thread.firstDueAt = null;
  thread.pendingReplyAt = new Date(nowMs + scaledDelay(REPLY_DELAY)).toISOString();
  thread.lastReadAt = at;
  void purged;
  save(s);
  return { ok: true, message: toMessage(thread, message, me.id) };
}

/** Active, modifie ou désactive les messages éphémères d’une conversation (Premium). */
export function setEphemeral(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s);
  if (!isPremiumRec(me)) fail("Les messages éphémères sont réservés à l’abonnement Premium.", 403, "premium_required");
  const toId = intId(body.toId);
  const seed = SEED_BY_ID.get(toId);
  if (!seed) fail("Cette conversation n’est pas disponible.", 404);
  if (seed.gender === me.gender) fail("Ce profil ne correspond pas à vos préférences.", 403);
  if (s.blocked.includes(seed.id)) fail("Ce profil est bloqué.", 403);
  const hours = Number(body.hours);
  if (!(EPHEMERAL_HOURS as readonly number[]).includes(hours)) fail("Durée de message éphémère invalide.");
  let thread = s.threads.find((item) => item.profileId === seed.id);
  if (!thread) {
    thread = {
      profileId: seed.id, createdAt: now(), firstDueAt: null, messages: [],
      pendingReplyAt: null, asked: [], lastReadAt: now(), ephemeralHours: null,
    };
    s.threads.push(thread);
  }
  thread.ephemeralHours = hours === 0 ? null : hours;
  save(s);
  return { ok: true, ephemeralHours: thread.ephemeralHours };
}

export async function deleteMessage(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s), id = num(body.id);
  void me;
  for (const thread of s.threads) {
    const index = thread.messages.findIndex((message) => message.id === id && message.fromMe);
    if (index < 0) continue;
    const [removed] = thread.messages.splice(index, 1);
    save(s);
    if (removed?.voice) {
      if (isLocalMediaKey(removed.voice.key) || isLocalMediaKey(removed.voice.url)) {
        await deleteLocalPhoto(removed.voice.key || removed.voice.url);
      }
      await deleteRemoteRefs([removed.voice.remote]);
    }
    return { ok: true };
  }
  return fail("Message introuvable.", 404);
}

function botMessage(s: State, thread: ThreadRec, body: string, at: string, nowMs: number): MsgRec {
  return {
    id: nextMessageId(s), fromMe: false, body, at, kind: "text",
    expiresAt: thread.ephemeralHours ? new Date(nowMs + thread.ephemeralHours * HOUR).toISOString() : null,
    readAt: null, priority: false,
  };
}

/**
 * Horloge des conversations et des amitiés : envoie le premier message une
 * heure après l’inscription, répond 30 minutes après chaque message reçu,
 * accepte les demandes d’amitié, marque les messages « Vu » et supprime les
 * messages éphémères arrivés à échéance.
 */
export function runScheduler(nowMs = Date.now()) {
  if (!activeUid) return { sent: 0, accepted: 0, purged: 0 };
  let s: State;
  try { s = load(); } catch { return { sent: 0, accepted: 0, purged: 0 }; }
  const me = s.profile;
  if (!me) return { sent: 0, accepted: 0, purged: 0 };
  let sent = 0, accepted = 0, changed = false;
  const purged = purgeExpired(s, nowMs);
  if (purged) changed = true;
  const nowIso = new Date(nowMs).toISOString();

  for (const friend of s.friends) {
    if (friend.status === "pending" && friend.direction === "sent" && friend.acceptAt && Date.parse(friend.acceptAt) <= nowMs) {
      friend.status = "accepted";
      friend.acceptedAt = nowIso;
      friend.acceptAt = null;
      accepted++;
      changed = true;
    }
  }

  for (const thread of s.threads) {
    const seed = SEED_BY_ID.get(thread.profileId);
    if (!seed) continue;
    if (thread.firstDueAt && !thread.messages.length && Date.parse(thread.firstDueAt) <= nowMs) {
      const body = openerMessage(seed);
      thread.messages.push(botMessage(s, thread, body, nowIso, nowMs));
      thread.firstDueAt = null;
      sent++;
      changed = true;
    }
    if (thread.pendingReplyAt && Date.parse(thread.pendingReplyAt) <= nowMs) {
      const last = thread.messages.at(-1);
      if (!last || last.fromMe) {
        const body = last?.body ?? "";
        const turn = thread.messages.filter((message) => !message.fromMe).length;
        const reply = replyMessage(seed, body, turn, thread.asked);
        if (reply.question >= 0 && !thread.asked.includes(reply.question)) thread.asked.push(reply.question);
        thread.messages.push(botMessage(s, thread, reply.body, nowIso, nowMs));
        for (const message of thread.messages) if (message.fromMe && !message.readAt) message.readAt = nowIso;
        sent++;
      }
      thread.pendingReplyAt = null;
      changed = true;
    }
    for (const message of thread.messages) {
      if (!message.fromMe || message.readAt) continue;
      const due = Date.parse(message.at) + scaledDelay(READ_RECEIPT_DELAY);
      if (Number.isFinite(due) && due <= nowMs) {
        message.readAt = new Date(due).toISOString();
        changed = true;
      }
    }
  }
  if (changed || sent || accepted) save(s);
  return { sent, accepted, purged };
}

/** Nombre de conversations en attente, utilisé par l’interface. */
export function unreadTotal() {
  if (!activeUid) return 0;
  try { return sessionPayload().unread; } catch { return 0; }
}

/* ---------------- Parrainage / preuves / réglages ---------------- */

const REFERRALS_KEY = "safsey.referrals.v1";
const PENDING_REFERRAL_KEY = "safsey.referral.pending.v1";
const REFERRAL_CODE_RE = /^[A-Z0-9]{5,16}$/;

function normalizeReferralName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function readReferrals(): ReferralLink[] {
  let raw: string | null = null;
  try { raw = storage().getItem(REFERRALS_KEY); } catch { return []; }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const r = item as Partial<ReferralLink>;
      if (typeof r.id !== "string" || typeof r.name !== "string" || typeof r.code !== "string") return [];
      const signups = Array.isArray(r.signups) ? r.signups.flatMap((s) => {
        if (!s || typeof s !== "object") return [];
        const row = s as Partial<ReferralLink["signups"][number]>;
        if (typeof row.uid !== "string" || typeof row.at !== "string") return [];
        return [{ uid: row.uid, name: str(row.name).slice(0, 80), email: str(row.email).slice(0, 120), at: row.at }];
      }) : [];
      return [{
        id: r.id, name: r.name.slice(0, 60), code: r.code.toUpperCase().slice(0, 16),
        createdAt: typeof r.createdAt === "string" ? r.createdAt : now(),
        visits: Math.max(0, Math.floor(Number(r.visits) || 0)), signups,
      }];
    });
  } catch { return []; }
}
function writeReferrals(list: ReferralLink[]) {
  writeRaw(REFERRALS_KEY, JSON.stringify(list));
}
function referralCodeForNew(name: string) {
  const base = normalizeReferralName(name).replace(/[^a-z0-9]/g, "").toUpperCase().slice(0, 6) || "SAFSEY";
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(4, "0").slice(0, 4);
  return `${base}${suffix}`;
}

/** Mémorise le code de parrainage ouvert pour l’attribuer à la prochaine inscription. */
export function rememberReferral(code: string) {
  const clean = str(code).trim().toUpperCase().slice(0, 16);
  if (!REFERRAL_CODE_RE.test(clean)) return;
  try { storage().setItem(PENDING_REFERRAL_KEY, clean); } catch { /* stockage indisponible */ }
}
function attributePendingReferral(uid: string, name: string, email: string) {
  let pending = "";
  try {
    pending = storage().getItem(PENDING_REFERRAL_KEY) || "";
    if (pending) storage().removeItem(PENDING_REFERRAL_KEY);
  } catch { return; }
  if (!pending) return;
  const list = readReferrals();
  const referral = list.find((item) => item.code === pending.toUpperCase());
  if (!referral) return;
  if (referral.signups.some((entry) => entry.uid === uid)) return;
  referral.signups.push({ uid, name: name.slice(0, 80), email: email.slice(0, 120), at: now() });
  try { writeReferrals(list); } catch { /* compteur non enregistré */ }
}

const MEMBER_INVITE_CLICKS_KEY = "safsey.invite.clicks.v1";
function readMemberInviteClicks(): Record<string, number> {
  let raw: string | null = null;
  try { raw = storage().getItem(MEMBER_INVITE_CLICKS_KEY); } catch { return {}; }
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const code = key.toUpperCase().slice(0, 16);
      const count = Math.max(0, Math.floor(Number(value) || 0));
      if (code && count) out[code] = count;
    }
    return out;
  } catch { return {}; }
}
/** Nombre de clics enregistrés sur les liens d’invitation personnels des membres. */
export function inviteClicksFor(code: string) {
  const clean = str(code).trim().toUpperCase();
  return clean ? readMemberInviteClicks()[clean] ?? 0 : 0;
}
function bumpMemberInviteClicks(code: string) {
  const clean = code.toUpperCase().slice(0, 16);
  const map = readMemberInviteClicks();
  map[clean] = (map[clean] ?? 0) + 1;
  try { writeRaw(MEMBER_INVITE_CLICKS_KEY, JSON.stringify(map)); } catch { /* compteur non enregistré */ }
  return map[clean];
}

export function inviteGet() {
  const me = requireMe(true);
  return { code: me.inviteCode, clicks: inviteClicksFor(me.inviteCode) };
}
export function lookupInvite(code: string) {
  const clean = str(code).trim().toUpperCase().slice(0, 16);
  if (!clean) return { person: null, referral: null };
  const referral = readReferrals().find((item) => item.code === clean);
  if (referral) return { person: null, referral: { name: referral.name, code: referral.code } };
  for (const { state } of localEntries()) {
    const p = state.profile;
    if (p && p.inviteCode && p.inviteCode.toUpperCase() === clean) {
      return { person: { id: p.id, name: p.name, avatar: p.avatar }, referral: null };
    }
  }
  return { person: null, referral: null };
}
export function invitePost(body: Record<string, unknown>) {
  const clean = str(body.code).trim().toUpperCase().slice(0, 16);
  if (!clean) return { ok: true, counted: false };
  const list = readReferrals();
  const referral = list.find((item) => item.code === clean);
  if (referral) {
    referral.visits = Math.max(0, Math.floor(Number(referral.visits) || 0)) + 1;
    writeReferrals(list);
    return { ok: true, counted: true, visits: referral.visits };
  }
  // Lien d’invitation personnel d’un membre : compteur de clics dédié.
  const member = localEntries().some(({ state }) => {
    const p = state.profile;
    return !!p && !!p.inviteCode && p.inviteCode.toUpperCase() === clean;
  });
  if (!member) return { ok: true, counted: false };
  return { ok: true, counted: true, visits: bumpMemberInviteClicks(clean) };
}

const normalizeReference = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Références de transaction déjà utilisées sur cet appareil (hors preuves refusées). */
export function usedReferences(): string[] {
  const refs = new Set<string>();
  for (const { state } of localEntries()) {
    for (const proof of state.proofs) {
      const normalized = normalizeReference(proof.reference || "");
      if (normalized && proof.status !== "refused") refs.add(normalized);
    }
  }
  return [...refs];
}

/** Empreintes des captures déjà envoyées sur cet appareil (hors preuves refusées). */
export function usedCaptureHashes(): string[] {
  const hashes = new Set<string>();
  for (const { state } of localEntries()) {
    for (const proof of state.proofs) {
      if (proof.captureHash && proof.status !== "refused") hashes.add(proof.captureHash);
    }
  }
  return [...hashes];
}

function proofsFor(s: State, viewer: ProfileRec | null) {
  if (!viewer) return [];
  return s.proofs.slice().sort((a, b) => b.id - a.id).map((p) => ({
    ...p, userName: viewer.name, userEmail: viewer.email, userGender: viewer.gender, userAvatar: viewer.avatar,
  }));
}
export function proofsList() {
  const me = requireMe(true);
  return { proofs: proofsFor(load(), me) };
}

type AutoProofBody = {
  status?: unknown; reference?: unknown; verification?: unknown; checks?: unknown; createdAt?: unknown;
  amount?: unknown; currency?: unknown; nameOk?: unknown; numberOk?: unknown; amountOk?: unknown;
  currencyOk?: unknown; dateOk?: unknown; referenceOk?: unknown; integrityOk?: unknown; suspicious?: unknown;
};

function sanitizeChecks(value: unknown): ProofCheck[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { label?: unknown; ok?: unknown; detail?: unknown };
    const label = str(row.label).trim().slice(0, 90);
    if (!label) return [];
    const ok = row.ok === true ? true : row.ok === false ? false : null;
    const detail = str(row.detail).trim().slice(0, 160);
    return [{ label, ok, ...(detail ? { detail } : {}) }];
  });
}

/** Active immédiatement la période payée (30 jours + 3 offerts) sur le profil local. */
function activatePaid(profile: ProfileRec, tier: PlanTier) {
  const nowMs = Date.now();
  const currentEnd = profile.plan === "paid" && profile.planExpiresAt ? Date.parse(profile.planExpiresAt) : NaN;
  const base = Number.isFinite(currentEnd) && currentEnd > nowMs ? currentEnd : nowMs;
  profile.compTier = null;
  profile.compUntil = null;
  profile.compUnlimited = false;
  profile.plan = "paid";
  profile.planTier = tier;
  profile.planExpiresAt = new Date(base + PAID_PERIOD_DAYS * DAY).toISOString();
  profile.active = true;
}

export async function createProof(body: Record<string, unknown>) {
  const s = load(), me = requireMe(true);
  const country = normalizeCountry(me.country);
  const currency: CurrencyCode = currencyOfCountry(country);
  const rawTier = body.tier === undefined ? "standard" : body.tier;
  if (rawTier !== "standard" && rawTier !== "premium") fail("Choisissez la formule Standard ou Premium.");
  const tier: PlanTier = rawTier;
  const expectedAmount = priceForCountry(country, me.gender, tier);
  const requestedMethod = str(body.method);
  if (!isPaymentMethodAllowed(country, requestedMethod)) {
    fail("Choisissez un moyen de paiement proposé pour votre pays (Orange Money, Wave ou Mobile Money local selon la zone).");
  }
  const method = requestedMethod;
  const capture = str(body.capture);
  if (!capture || !validRaster(capture)) fail("Envoyez une capture d’écran ou une photo du message de paiement.");
  if (!body.auto || typeof body.auto !== "object") fail("Analyse automatique de l’image manquante. Réessayez l’envoi.");
  const auto = body.auto as AutoProofBody;
  let status: "approved" | "pending" | "refused" = auto.status === "approved" || auto.status === "refused" ? auto.status : "pending";
  const reference = str(auto.reference).trim().slice(0, 120);
  let reason = str(auto.verification).trim().slice(0, 400);
  const checks = sanitizeChecks(auto.checks);
  const analyzedAt = typeof auto.createdAt === "string" ? Date.parse(auto.createdAt) : NaN;
  const freshAnalysis = Number.isFinite(analyzedAt) && Date.now() - analyzedAt <= 10 * 60_000;

  // Le montant et la devise dépendent du pays et du genre du membre : toute
  // analyse qui ne correspond pas au tarif attendu est refusée automatiquement.
  const expectedLabel = formatMoney(expectedAmount, currency);
  const amountConsistent = auto.amount === undefined || Number(auto.amount) === expectedAmount;
  const currencyConsistent = auto.currency === undefined || auto.currency === currency;
  if (!amountConsistent || !currencyConsistent) {
    status = "refused";
    reason = !amountConsistent
      ? `Montant analysé incohérent : le tarif attendu pour votre pays est ${expectedLabel}.`
      : "Devise analysée incohérente avec la devise de votre pays.";
  } else if (auto.currencyOk === false) {
    // Devise clairement lisible mais différente de celle du pays : incohérence → refus.
    status = "refused";
    reason = `La devise lisible sur la capture ne correspond pas à ${currency} attendu pour votre pays.`;
  }

  // Acceptation automatique uniquement si tous les contrôles sont explicitement réussis.
  const allClear = auto.nameOk === true && auto.numberOk === true && auto.amountOk === true
    && auto.currencyOk === true && auto.dateOk === true && auto.referenceOk === true
    && auto.integrityOk === true && auto.suspicious !== true;
  if (status === "approved" && (!allClear || !reference || !freshAnalysis)) {
    status = "pending";
    reason = "Analyse automatique incomplète : vérification manuelle requise.";
  }
  // Unicité de la référence : vérifiée sur tous les comptes de l’appareil.
  if (reference && usedReferences().includes(normalizeReference(reference))) {
    status = "refused";
    reason = "Cette référence de transaction a déjà été utilisée.";
  }
  // Anti-doublon par empreinte de capture : la même image ne peut pas resservir.
  const hash = captureHash(capture);
  if (hash && usedCaptureHashes().includes(hash)) {
    status = "refused";
    reason = "Cette capture a déjà été envoyée. Chaque paiement doit avoir sa propre capture.";
    checks.push({ label: "Capture unique (anti-doublon)", ok: false, detail: "Capture identique déjà utilisée sur cet appareil." });
  } else {
    checks.push({ label: "Capture unique (anti-doublon)", ok: true, detail: "Aucune capture identique déjà envoyée." });
  }
  if (status === "refused" && !reason) reason = "Preuve refusée automatiquement.";
  if (status === "pending" && !reason) reason = "Analyse automatique incertaine : vérification manuelle requise.";

  const key = await putPreview(capture);
  const proof: ProofRec = {
    id: nextId(s.proofs), userId: me.id, method, reference, capture: key, captureHash: hash,
    country, currency, note: "",
    status, tier, amount: expectedAmount, createdAt: now(),
    reviewedAt: status === "pending" ? null : now(),
    reviewNote: status === "pending" ? "" : reason,
    auto: status !== "pending",
    checks,
  };
  if (status === "approved" && s.profile && !compActive(s.profile)) activatePaid(s.profile, tier);
  s.proofs.push(proof);
  try { save(s); } catch (e) { if (key) await deleteLocalPhoto(key); throw e; }
  return { ok: true, proof, status, verification: reason };
}

export function settingsGet(): AccountSettings {
  const me = requireMe(true);
  const s = load();
  return {
    privacy: {
      discoverable: me.discoverable, showQuartier: me.showQuartier,
      matchesOnly: me.matchesOnly, discreetMode: !!me.discreetMode,
    },
    blocked: s.blocked.flatMap((id) => {
      const seed = SEED_BY_ID.get(id);
      return seed ? [{ id: seed.id, name: seed.name, avatar: seed.photo }] : [];
    }),
  };
}
export function settingsPatch(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s, true), changes: Partial<Privacy> = {};
  for (const key of ["discoverable", "showQuartier", "matchesOnly"] as const) {
    if (typeof body[key] === "boolean") changes[key] = body[key];
  }
  if ("discreetMode" in body) {
    if (typeof body.discreetMode !== "boolean") fail("Paramètre inconnu.");
    if (!isPremiumRec(me)) fail("Le mode discret est réservé aux membres Premium.", 403, "premium_required");
    changes.discreetMode = body.discreetMode;
  }
  if (!Object.keys(changes).length) fail("Paramètre inconnu.");
  Object.assign(me, changes);
  save(s);
  return {
    privacy: {
      discoverable: me.discoverable, showQuartier: me.showQuartier,
      matchesOnly: me.matchesOnly, discreetMode: !!me.discreetMode,
    },
  };
}
export function settingsPost(body: Record<string, unknown>) {
  const s = load(), me = requireFrom(s, true);
  const action = str(body.action), userId = intId(body.userId);
  const seed = SEED_BY_ID.get(userId);
  if (!seed || seed.gender === me.gender) fail("Ce profil n’est pas disponible.", 404);
  if (action === "block") {
    if (!s.blocked.includes(seed.id)) s.blocked.push(seed.id);
    s.threads = s.threads.filter((thread) => thread.profileId !== seed.id);
    s.liked = s.liked.filter((id) => id !== seed.id);
    s.friends = s.friends.filter((friend) => friend.profileId !== seed.id);
    save(s);
    return { ok: true };
  }
  if (action === "unblock") {
    s.blocked = s.blocked.filter((id) => id !== seed.id);
    save(s);
    return { ok: true };
  }
  return fail("Action inconnue.");
}

/* ---------------- Administration (données locales de l’appareil) ---------------- */

type LocalEntry = { key: string; uid: string; state: State };

/** Énumère les compartments locaux : un état par identifiant Supabase sur cet appareil. */
function localEntries(): LocalEntry[] {
  const ls = storage();
  const entries: LocalEntry[] = [];
  for (let i = 0; i < ls.length; i++) {
    const key = ls.key(i);
    if (!key || !key.startsWith(STORE_PREFIX)) continue;
    const state = readStateAt(key);
    if (state) entries.push({ key, uid: key.slice(STORE_PREFIX.length), state });
  }
  return entries;
}
function entryByUid(uid: string): LocalEntry {
  if (!uid) fail("Compte introuvable sur cet appareil.", 404);
  const key = `${STORE_PREFIX}${uid}`;
  const state = readStateAt(key);
  if (!state) fail("Compte introuvable sur cet appareil.", 404);
  return { key, uid, state };
}

/** Offre administrative : durée en jours, 0 = illimité. */
function grantComp(profile: ProfileRec, tier: PlanTier, days: number) {
  profile.compTier = tier;
  profile.planTier = tier;
  profile.plan = "paid";
  if (days <= 0) {
    profile.compUnlimited = true;
    profile.compUntil = null;
    profile.planExpiresAt = UNLIMITED_END;
  } else {
    profile.compUnlimited = false;
    profile.compUntil = new Date(Date.now() + days * DAY).toISOString();
    profile.planExpiresAt = profile.compUntil;
  }
}
function clearComp(profile: ProfileRec) {
  profile.compTier = null;
  profile.compUntil = null;
  profile.compUnlimited = false;
  profile.plan = "locked";
  profile.planExpiresAt = null;
  profile.badge = "auto";
  profile.restricted = false;
  profile.restrictedUntil = null;
  profile.restrictedScope = "all";
  profile.banned = false;
  profile.active = true;
}

function adminStats(entries: LocalEntry[]): AdminStats {
  const counts = { trial: 0, active: 0, expired: 0, locked: 0 };
  let users = 0, premium = 0, photos = 0, stories = 0, likes = 0, messages = 0;
  let friends = 0, shares = 0, conversations = 0, pendingProofs = 0, approvedProofs = 0;
  let openReports = 0, revenue = 0;
  const recent: AdminStats["recent"] = [];
  for (const { state: s } of entries) {
    const me = s.profile;
    if (!me) continue;
    users++;
    counts[planStatus(me)]++;
    if (hasBlueBadge(me)) premium++;
    photos += s.photos.length;
    stories += s.stories.length;
    likes += s.liked.length;
    messages += s.threads.reduce((total, thread) => total + thread.messages.length, 0);
    friends += s.friends.filter((friend) => friend.status === "accepted").length;
    shares += s.shares.length;
    conversations += s.threads.length;
    for (const proof of s.proofs) {
      if (proof.status === "pending") pendingProofs++;
      // Revenus consolidés en XOF (FCFA) : les montants GNF sont reconvertis avec la table de change.
      if (proof.status === "approved") {
        approvedProofs++;
        revenue += convertToXof(proof.amount || 0, normalizeCurrency(proof.currency));
      }
    }
    openReports += s.reports.filter((report) => report.status === "open").length;
    recent.push({ kind: "Profil", label: me.name, at: me.createdAt });
    for (const p of s.photos.slice(-3)) recent.push({ kind: "Photo", label: p.caption || me.name, at: p.createdAt });
    for (const p of s.stories.slice(-2)) recent.push({ kind: "Story", label: p.caption || me.name, at: p.createdAt });
    for (const p of s.proofs.slice(-2)) recent.push({ kind: "Paiement", label: `${me.name} · ${formatMoney(p.amount || 0, normalizeCurrency(p.currency))}`, at: p.createdAt });
    for (const report of s.reports.slice(-2)) recent.push({ kind: "Signalement", label: me.name, at: report.createdAt });
  }
  recent.sort((a, b) => b.at.localeCompare(a.at));
  const referrals = readReferrals();
  const referralVisits = referrals.reduce((total, item) => total + item.visits, 0);
  const referralSignups = referrals.reduce((total, item) => total + item.signups.length, 0);
  return {
    ...counts, users, premium, photos, stories, likes, messages, friends, shares,
    inviteClicks: referralVisits, referralVisits, referralSignups, conversations, pendingProofs, approvedProofs, openReports, revenue,
    recent: recent.slice(0, 14),
  };
}

function adminTables(entries: LocalEntry[]) {
  const users = entries.flatMap(({ uid, state: s }) => s.profile ? [{ ...toUser(s.profile), uid }] : []);
  const photos = entries.flatMap(({ uid, state: s }) => s.photos.map((p) => ({
    ...toPhoto(p), hidden: p.hidden, uid, ownerName: s.profile?.name ?? "Membre",
  })));
  const stories = entries.flatMap(({ uid, state: s }) => s.stories.map((p) => ({
    ...toStory(p), hidden: p.hidden, uid, ownerName: s.profile?.name ?? "Membre",
  })));
  const proofs = entries.flatMap(({ uid, state: s }) => {
    const me = s.profile;
    return s.proofs.map((p) => ({
      ...p, uid,
      userName: me?.name ?? "Membre", userEmail: me?.email ?? "",
      userGender: me?.gender ?? "male", userAvatar: me?.avatar ?? "",
    }));
  }).sort((a, b) => b.id - a.id);
  const reports = entries.flatMap(({ uid, state: s }) => s.reports.map((report) => ({
    ...report, uid,
    targetName: SEED_BY_ID.get(report.profileId)?.name ?? "Profil",
    reporterName: s.profile?.name ?? "Membre",
  }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const seeds = SEED_PROFILES.map((seed) => ({
    id: seed.id, name: seed.name, gender: seed.gender, age: seed.age, premium: !!seed.premium,
    hidden: seedIsHidden(seed.id), boosted: seedIsBoosted(seed),
  }));
  return {
    users, photos, stories, proofs, reports, seeds,
    announcements: readAnnouncements(),
    invites: users.map((user) => ({ code: user.inviteCode, clicks: 0 })),
    referrals: readReferrals(),
  };
}

export function adminGet() {
  const entries = localEntries();
  return { stats: adminStats(entries), tables: adminTables(entries) };
}

export async function adminPost(body: Record<string, unknown>) {
  const action = str(body.action);
  const uid = str(body.uid);
  const id = intId(body.id);
  const cleanup: string[] = [];
  const remoteCleanup: (RemoteRef | null | undefined)[] = [];
  let touchedActive = false;

  const apply = (mutate: (entry: LocalEntry) => void) => {
    const entry = entryByUid(uid);
    mutate(entry);
    writeStateAt(entry.key, entry.state);
    if (uid === activeUid) touchedActive = true;
  };

  switch (action) {
    case "approve-proof":
    case "refuse-proof": {
      const entry = entryByUid(uid);
      const proof = entry.state.proofs.find((p) => p.id === id);
      if (!proof) fail("Cette preuve est introuvable.", 404);
      const note = str(body.note).trim().slice(0, 300);
      if (action === "refuse-proof" && !note) fail("Indiquez le motif du refus.");
      if (action === "approve-proof" && proof.status === "approved") fail("Cette preuve a déjà été validée.", 409);
      const wasApproved = proof.status === "approved";
      proof.status = action === "approve-proof" ? "approved" : "refused";
      proof.reviewedAt = now();
      proof.reviewNote = note;
      proof.auto = false; // décision manuelle de l’administrateur (prioritaire sur l’analyse auto)
      // Validation manuelle : la formule payée est activée immédiatement.
      if (action === "approve-proof" && !wasApproved && entry.state.profile && !compActive(entry.state.profile)) {
        activatePaid(entry.state.profile, normalizeTier(proof.tier));
      }
      writeStateAt(entry.key, entry.state);
      if (uid === activeUid) touchedActive = true;
      break;
    }
    case "create-referral": {
      const name = str(body.name).trim().replace(/\s+/g, " ").slice(0, 60);
      if (name.length < 2) fail("Indiquez le nom de la personne (2 caractères minimum).");
      const list = readReferrals();
      const wanted = normalizeReferralName(name);
      if (list.some((item) => normalizeReferralName(item.name) === wanted)) {
        fail("Un lien de parrainage existe déjà pour cette personne.", 409);
      }
      const taken = new Set(list.map((item) => item.code));
      let code = referralCodeForNew(name);
      for (let attempt = 0; taken.has(code) && attempt < 8; attempt++) code = referralCodeForNew(name);
      if (taken.has(code)) fail("Impossible de générer un code unique. Réessayez.");
      list.push({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name, code, createdAt: now(), visits: 0, signups: [],
      });
      writeReferrals(list);
      break;
    }
    case "delete-referral": {
      const referralId = str(body.id);
      const list = readReferrals();
      if (!list.some((item) => item.id === referralId)) fail("Lien de parrainage introuvable.", 404);
      writeReferrals(list.filter((item) => item.id !== referralId));
      break;
    }
    case "activate": {
      const tier: PlanTier = body.tier === "premium" ? "premium" : "standard";
      const days = Math.max(0, Math.min(3650, Number(body.days) || 0));
      apply((entry) => {
        if (!entry.state.profile) fail("Profil introuvable.", 404);
        grantComp(entry.state.profile, tier, days);
      });
      break;
    }
    case "reset": {
      apply((entry) => {
        if (!entry.state.profile) fail("Profil introuvable.", 404);
        clearComp(entry.state.profile);
      });
      break;
    }
    case "set-badge": {
      const badge = body.badge === "on" || body.badge === "off" ? body.badge : "auto";
      apply((entry) => { if (entry.state.profile) entry.state.profile.badge = badge; });
      break;
    }
    case "moderate": {
      const days = Math.max(0, Math.min(3650, Number(body.days) || 0));
      const scope = body.scope === "messages" || body.scope === "discover" ? body.scope : "all";
      apply((entry) => {
        const me = entry.state.profile;
        if (!me) fail("Profil introuvable.", 404);
        me.restricted = true;
        me.restrictedScope = scope;
        me.restrictedUntil = days > 0 ? new Date(Date.now() + days * DAY).toISOString() : null;
      });
      break;
    }
    case "unrestrict": {
      apply((entry) => {
        const me = entry.state.profile;
        if (!me) fail("Profil introuvable.", 404);
        me.restricted = false;
        me.restrictedUntil = null;
        me.restrictedScope = "all";
      });
      break;
    }
    case "ban": {
      apply((entry) => {
        const me = entry.state.profile;
        if (!me) fail("Profil introuvable.", 404);
        me.banned = true;
        me.active = false;
      });
      break;
    }
    case "unban": {
      apply((entry) => {
        const me = entry.state.profile;
        if (!me) fail("Profil introuvable.", 404);
        me.banned = false;
        me.active = true;
      });
      break;
    }
    case "update-user": {
      apply((entry) => {
        const me = entry.state.profile;
        if (!me) fail("Profil introuvable.", 404);
        if ("name" in body) {
          const name = str(body.name).trim().slice(0, 40);
          if (name.length < 2) fail("Le nom doit contenir au moins 2 caractères.");
          me.name = name;
        }
        if ("city" in body) {
          const city = str(body.city).trim().slice(0, 60);
          if (city.length < 2) fail("Ville invalide.");
          me.city = city;
        }
        if ("quartier" in body) {
          const quartier = str(body.quartier).trim().slice(0, 60);
          if (quartier.length < 2) fail("Quartier invalide.");
          me.quartier = quartier;
        }
        if ("country" in body) {
          const country = countryFromInput(body.country);
          if (!country) fail("Pays invalide.");
          me.country = country;
        }
        if ("age" in body) {
          const age = Number(body.age);
          if (!Number.isInteger(age) || age < 18 || age > 80) fail("L’âge doit être compris entre 18 et 80 ans.");
          me.age = age;
        }
        me.edited = true;
      });
      break;
    }
    case "delete-user": {
      const entry = entryByUid(uid);
      const s = entry.state;
      cleanup.push(...[...s.photos, ...s.stories].flatMap(mediaKeys));
      cleanup.push(...s.proofs.filter((p) => p.capture.startsWith("idb:")).map((p) => p.capture));
      for (const thread of s.threads) for (const message of thread.messages) {
        if (!message.voice) continue;
        if (isLocalMediaKey(message.voice.key) || isLocalMediaKey(message.voice.url)) cleanup.push(message.voice.key || message.voice.url);
        remoteCleanup.push(message.voice.remote);
      }
      remoteCleanup.push(...[...s.photos, ...s.stories].map((p) => p.storage));
      writeRaw(entry.key, null);
      if (uid === activeUid) clearActiveIdentity();
      break;
    }
    case "toggle-photo":
    case "toggle-story":
    case "delete-photo":
    case "delete-story": {
      const entry = entryByUid(uid);
      const s = entry.state;
      const isPhoto = action.endsWith("photo");
      const rows = isPhoto ? s.photos : s.stories;
      const item = rows.find((p) => p.id === id);
      if (!item) fail("Publication introuvable.", 404);
      if (action.startsWith("toggle")) item.hidden = !item.hidden;
      else {
        cleanup.push(...mediaKeys(item));
        remoteCleanup.push(item.storage);
        if (isPhoto) s.photos = s.photos.filter((p) => p.id !== id);
        else {
          s.stories = s.stories.filter((p) => p.id !== id);
          s.storyViews = s.storyViews.filter((v) => v.storyId !== id);
        }
      }
      writeStateAt(entry.key, s);
      if (uid === activeUid) touchedActive = true;
      break;
    }
    case "delete-proof": {
      const entry = entryByUid(uid);
      const proof = entry.state.proofs.find((p) => p.id === id);
      if (proof?.capture.startsWith("idb:")) cleanup.push(proof.capture);
      entry.state.proofs = entry.state.proofs.filter((p) => p.id !== id);
      writeStateAt(entry.key, entry.state);
      break;
    }
    case "review-report":
    case "dismiss-report": {
      const entry = entryByUid(uid);
      const report = entry.state.reports.find((r) => r.id === id);
      if (!report) fail("Signalement introuvable.", 404);
      report.status = action === "review-report" ? "reviewed" : "dismissed";
      report.handledAt = now();
      report.resolution = str(body.note).trim().slice(0, 300);
      writeStateAt(entry.key, entry.state);
      break;
    }
    case "toggle-seed-hidden": {
      const overrides = readSeedOverrides();
      overrides.hidden = overrides.hidden.includes(id)
        ? overrides.hidden.filter((value) => value !== id)
        : [...overrides.hidden, id];
      writeSeedOverrides(overrides);
      break;
    }
    case "toggle-seed-boost": {
      const overrides = readSeedOverrides();
      overrides.boosted = overrides.boosted.includes(id)
        ? overrides.boosted.filter((value) => value !== id)
        : [...overrides.boosted, id];
      writeSeedOverrides(overrides);
      break;
    }
    case "add-announcement": {
      const title = str(body.title).trim().slice(0, 80);
      const text = str(body.body).trim().slice(0, 500);
      if (title.length < 2 || text.length < 2) fail("Renseignez un titre et un message.");
      const list = readAnnouncements();
      list.unshift({ id: list.reduce((max, item) => Math.max(max, item.id), 0) + 1, title, body: text, at: now() });
      writeAnnouncements(list);
      break;
    }
    case "delete-announcement": {
      writeAnnouncements(readAnnouncements().filter((item) => item.id !== id));
      break;
    }
    default: fail("Action inconnue.");
  }
  if (touchedActive) billing = null;
  await Promise.all(cleanup.map(deleteLocalPhoto));
  await deleteRemoteRefs(remoteCleanup);
  const entries = localEntries();
  return { ok: true, stats: adminStats(entries), tables: adminTables(entries) };
}

/** Efface toutes les photos, stories, preuves, amitiés et conversations locales du compte actif. */
export async function deleteLocalData() {
  const s = load();
  const keys = [...s.photos, ...s.stories].flatMap(mediaKeys);
  keys.push(...s.proofs.filter((p) => p.capture.startsWith("idb:")).map((p) => p.capture));
  const remotes = [...s.photos, ...s.stories].map((p) => p.storage);
  for (const thread of s.threads) for (const message of thread.messages) {
    if (!message.voice) continue;
    if (isLocalMediaKey(message.voice.key) || isLocalMediaKey(message.voice.url)) keys.push(message.voice.key || message.voice.url);
    remotes.push(message.voice.remote);
  }
  const key = stateKey();
  if (key) writeRaw(key, null);
  await Promise.all(keys.map(deleteLocalPhoto));
  await deleteRemoteRefs(remotes);
  billing = null;
}

export { PLAN_DAYS, DAY };
