import type { CurrencyCode } from "@/lib/countries";
import type { accessStatus, PlanTier } from "@/lib/plan";

export type Gender = "male" | "female";

/** Ce que recherche un membre (enregistré pour tous, visible des autres Premium actifs). */
export type LookingFor = "serious" | "marriage" | "night" | "friendship";

/** Safe to send to other members. No email, payment state, or moderation flags. */
export type Person = {
  id: number;
  name: string;
  age: number;
  city: string;
  bio: string;
  avatar: string;
  gender: string;
  quartier: string;
  job?: string;
  interests?: string[];
  /** Omis pour les visiteurs, les membres Standard et les abonnements inactifs. */
  lookingFor?: LookingFor | null;
  /** Badge bleu de certification (membres Premium). */
  premium?: boolean;
  /** Statut en ligne indicatif (masqué si le membre active le mode discret). */
  online?: boolean;
  /** UUID Supabase d’un compte découvert publiquement (absent des profils locaux/catalogue). */
  publicId?: string;
  /** Profil public distant : consultable, interactions intégrées non disponibles. */
  remote?: boolean;
};

/** Only sent to the logged-in owner and the administrator. */
export type User = Person & {
  inviteCode: string;
  email: string;
  /** Code ISO du pays choisi à l’inscription (BF, GN, CM…), utilisé pour la devise et les tarifs. */
  country: string;
  plan: string;
  planTier: PlanTier;
  planExpiresAt: string | null;
  discreetMode: boolean;
  restricted: boolean;
  restrictedUntil?: string | null;
  restrictedScope?: "all" | "messages" | "discover";
  /** Badge bleu : automatique avec Premium, ou forcé par l’administration. */
  badge?: "auto" | "on" | "off";
  /** Abonnement offert par l’administration (illimité ou daté). */
  unlimited?: boolean;
  banned: boolean;
  active: boolean;
  createdAt: string;
  /** Parcours progressif post-inscription (centres d’intérêt, intention). */
  onboardingDone: boolean;
};

export type SessionPayload = {
  me: User | null;
  status: ReturnType<typeof accessStatus>;
  daysLeft: number;
  freeDays: number;
  unread: number;
};

export type Privacy = {
  discoverable: boolean;
  showQuartier: boolean;
  matchesOnly: boolean;
  /** Premium : masque le statut en ligne et la dernière connexion. */
  discreetMode: boolean;
};

export type AccountSettings = {
  privacy: Privacy;
  blocked: Pick<Person, "id" | "name" | "avatar">[];
};

export type Photo = {
  id: number;
  userId: number;
  url: string;
  caption: string;
  local: boolean;
  localKey?: string;
  createdAt: string;
};

export type Story = Photo & {
  expiresAt: string;
  userName?: string;
  userAvatar?: string;
  viewed?: boolean;
};

export type FeedCard = {
  id: string;
  isOwn: boolean;
  profileOnly: boolean;
  user: Person;
  photos: Photo[];
  liked: boolean;
  hasStory: boolean;
  /** Profil mis en avant (Premium ou boost actif). */
  boosted?: boolean;
  sharedByMe?: boolean;
};

export type FriendStatus = "none" | "pending_sent" | "pending_received" | "friends";

export type Friend = Person & { since?: string | null };

export type FriendRequest = Person & { direction: "sent" | "received" };

export type FriendsPayload = {
  friends: Friend[];
  pending: FriendRequest[];
};

export type Conversation = {
  user: Person;
  lastBody: string;
  lastAt: string;
  unread: number;
  friend?: boolean;
  ephemeralHours?: number | null;
};

export type Message = {
  id: number;
  fromId: number;
  toId: number;
  body: string;
  createdAt: string;
  kind?: "text" | "profile" | "voice";
  profileId?: number;
  voice?: VoiceAttachment;
  expiresAt?: string | null;
  readAt?: string | null;
  priority?: boolean;
};

/** Message vocal : 120 secondes maximum, jamais d’appel audio ou vidéo. */
export type VoiceAttachment = {
  url: string;
  localKey?: string;
  duration: number;
};

export type ReportReason = "scam" | "fake" | "behavior" | "spam" | "other";
export type ReportStatus = "open" | "reviewed" | "dismissed";

export type Report = {
  id: number;
  profileId: number;
  reporterId: number;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  createdAt: string;
  handledAt?: string | null;
  resolution?: string;
};

export type PremiumPerson = {
  id: number;
  name: string;
  avatar: string;
  at: string;
  on?: string;
};

/** Statistiques visibles uniquement par les membres Premium actifs. */
export type PremiumStats = {
  likesReceived: number;
  shares: number;
  profileViews: number;
  visitors: PremiumPerson[];
  likedBy: PremiumPerson[];
  sharedBy: PremiumPerson[];
};

export type ProfileData = {
  user: Person;
  photos: Photo[];
  stories: Story[];
  likedByMe: boolean;
  friendship: FriendStatus;
  friendsSince?: string | null;
  premiumStats: PremiumStats | null;
  isMe: boolean;
  inviteClicks: number;
  sharedByMe?: boolean;
  boostedUntil?: string | null;
};

export type ProofCheck = { label: string; ok: boolean | null; detail?: string };

export type PaymentProof = {
  id: number;
  userId: number;
  method: string;
  reference: string;
  capture: string;
  /** Empreinte de la capture : bloque la réutilisation de la même image. */
  captureHash: string;
  /** Pays et devise du paiement au moment de l’envoi (XOF, XAF ou GNF). */
  country: string;
  currency: CurrencyCode;
  status: string;
  note: string;
  tier: PlanTier;
  amount: number;
  createdAt: string;
  reviewedAt?: string | null;
  reviewNote?: string;
  /** Décision prise par la vérification automatique de l’image (sinon manuelle). */
  auto?: boolean;
  /** Détail des contrôles automatiques effectués sur la capture. */
  checks?: ProofCheck[];
  userName: string;
  userEmail: string;
  userGender: string;
  userAvatar: string;
};

export type ReferralSignup = { uid: string; name: string; email: string; at: string };

/** Lien de parrainage nominatif généré par l’administration. */
export type ReferralLink = {
  id: string;
  name: string;
  code: string;
  createdAt: string;
  visits: number;
  signups: ReferralSignup[];
};

export type AdminStats = {
  users: number;
  premium: number;
  photos: number;
  stories: number;
  likes: number;
  messages: number;
  friends: number;
  shares: number;
  inviteClicks: number;
  referralVisits: number;
  referralSignups: number;
  trial: number;
  locked: number;
  active: number;
  expired: number;
  conversations: number;
  pendingProofs: number;
  approvedProofs: number;
  openReports: number;
  revenue: number;
  recent: { kind: string; label: string; at: string }[];
};
