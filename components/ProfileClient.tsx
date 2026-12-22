"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, Camera, Check, CirclePlus, Copy, Flag, Heart, MapPin, MessageCircle, Pencil, Plus, Rocket, Share2, Sparkles, Trash2, UserPlus, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { Alert, Avatar, BlackButton, Empty, Loading, PageHeader, PremiumBadge } from "@/components/ui";
import { PhotoImage } from "@/components/PhotoImage";
import StoryViewer from "@/components/StoryViewer";
import ShareProfileDialog from "@/components/ShareProfileDialog";
import ReportDialog from "@/components/ReportDialog";
import MemberPage from "@/components/MemberPage";
import Dialog from "@/components/Dialog";
import { api, dateLabel, errorMessage, locationOf, post, remove, timeAgo } from "@/lib/client";
import { deleteLocalPhoto } from "@/lib/local";
import { lookingForLabel } from "@/lib/profile";
import { fetchPublicProfile } from "@/lib/publicProfiles";
import { UUID_RE, defaultAvatarDataUrl, type PublicPhotoRow, type PublicProfileRow } from "@/lib/publicProfileShared";
import { useResource } from "@/lib/useResource";
import type { FriendStatus, Photo, PremiumPerson, ProfileData, User } from "@/lib/types";

export default function ProfileClient({ id }: { id?: string }) {
  const { me, contentVersion } = useApp();
  const raw = (id ?? "").trim();
  // Compte public Supabase (UUID) : consultable par tous, avec ou sans photo.
  if (UUID_RE.test(raw)) return <PublicSupabaseProfile key={raw} id={raw} />;
  const numeric = /^\d+$/.test(raw) ? Number(raw) : undefined;
  if (raw && numeric === undefined) {
    return <div className="page"><PageHeader title="Profil" /><Empty title="Profil introuvable" action={<Link className="button primary" href="/">Découvrir</Link>} /></div>;
  }
  // Un membre connecté (même en essai découverte ou abonnement expiré) consulte
  // les fiches dans l’interface membre : les actions réservées ouvrent l’abonnement.
  if (numeric === undefined || me) {
    return <MemberPage title="Profil" allowExpired>{(member) => <Member key={`${member.id}:${numeric ?? "me"}`} me={member} id={numeric} contentVersion={contentVersion} />}</MemberPage>;
  }
  return <PublicProfile key={numeric} id={numeric} />;
}

/** Profil public Supabase (lecture seule pour tous, y compris sans compte). */
function PublicSupabaseProfile({ id }: { id: string }) {
  const { me, openAuth } = useApp();
  const [state, setState] = useState<{ status: "loading" | "ready" | "missing"; profile?: PublicProfileRow; photos?: PublicPhotoRow[] }>({ status: "loading" });
  const [lightbox, setLightbox] = useState<{ items: Photo[]; start: number; kind: "photo" | "story" }>();
  useEffect(() => {
    let active = true;
    void fetchPublicProfile(id).then((result) => {
      if (!active) return;
      setState(result ? { status: "ready", profile: result.profile, photos: result.photos } : { status: "missing" });
    });
    return () => { active = false; };
  }, [id]);
  if (state.status === "loading") return <div className="page"><PageHeader title="Profil" /><Loading /></div>;
  if (state.status === "missing" || !state.profile) {
    return <div className="page">
      <PageHeader title="Profil" left={<Link className="icon-button soft" href="/" aria-label="Retour"><ArrowLeft size={20} /></Link>} />
      <Empty title="Profil introuvable" action={<Link className="button primary" href="/">Découvrir</Link>}>
        <p className="subtext">Ce profil n’existe plus ou n’est pas encore publié.</p>
      </Empty>
    </div>;
  }
  const p = state.profile;
  const photos: Photo[] = (state.photos ?? []).map((item, index) => ({
    id: index + 1, userId: 0, url: item.url, caption: item.caption ?? "", local: false, createdAt: item.created_at,
  }));
  const location = Array.from(new Set([p.quartier, p.city].filter(Boolean))).join(", ");
  return (
    <div className="page profile-page">
      <PageHeader title="Profil" left={<Link className="icon-button soft" href="/" aria-label="Retour"><ArrowLeft size={20} /></Link>} />
      <div className="profile-lead">
        <Avatar src={p.avatar_url || defaultAvatarDataUrl(p.name)} name={p.name} size={92} />
        <div>
          <h2>{p.name}{p.age ? <>, <span>{p.age}</span></> : null}</h2>
          {location && <p><MapPin size={16} />{location}</p>}
          {p.created_at && <p className="subtext">Membre depuis {dateLabel(p.created_at)}</p>}
        </div>
      </div>
      {p.bio && <p className="profile-bio">{p.bio}</p>}
      <div className="profile-stats single">
        <div><strong>{photos.length}</strong>Photos</div>
      </div>
      <div className="profile-actions">
        {me ? <Link className="button outline full" href="/">Découvrir plus de profils</Link>
          : <button className="button primary full" onClick={() => openAuth()}>S’inscrire pour interagir</button>}
      </div>
      <section className="content-group">
        <h3>Galerie</h3>
        {photos.length ? <div className="profile-gallery">
          {photos.map((item, i) => <button key={item.id} onClick={() => setLightbox({ items: photos, start: i, kind: "photo" })}>
            <PhotoImage src={item.url} alt={item.caption || "Photo"} />
          </button>)}
        </div> : <p className="subtext">Pas encore de photo. Ce membre reste visible dans la recherche publique.</p>}
      </section>
      {lightbox && <MediaViewer {...lightbox} own={false} onClose={() => setLightbox(undefined)} refresh={() => {}} />}
    </div>
  );
}

/** Public read-only profile: photos, stories and infos are visible to visitors without an account. */
function PublicProfile({ id }: { id: number }) {
  const { openAuth } = useApp();
  const { data, error, refresh } = useResource<{ profile: ProfileData }>(`/api/profile?id=${id}`);
  const [viewer, setViewer] = useState<{ items: ProfileData["stories"]; start: number }>();
  const [lightbox, setLightbox] = useState<{ items: Photo[]; start: number; kind: "photo" | "story" }>();
  if (error) return <div className="page"><PageHeader title="Profil" /><Empty title={error} action={<Link className="button primary" href="/">Découvrir</Link>} /></div>;
  if (!data) return <Loading />;
  const p = data.profile;
  return (
    <div className="page profile-page">
      <PageHeader title="Profil" left={<Link className="icon-button soft" href="/" aria-label="Retour"><ArrowLeft size={20} /></Link>} />
      <div className="profile-lead">
        <Avatar src={p.user.avatar} name={p.user.name} size={92} />
        <div>
          <h2>{p.user.name} {p.user.premium && <PremiumBadge size={23} />}, <span>{p.user.age}</span></h2>
          <p><MapPin size={16} />{locationOf(p.user)}</p>
          {p.user.job && <p className="subtext">{p.user.job}</p>}
        </div>
      </div>
      {p.user.bio && <p className="profile-bio">{p.user.bio}</p>}
      {!!p.user.interests?.length && <section className="content-group profile-interests">
        <h3>Centres d’intérêt</h3>
        <div className="interest-chips">{p.user.interests.map((item) => <span key={item} className="interest-chip">{item}</span>)}</div>
      </section>}
      <div className="profile-stats single">
        <div><strong>{p.photos.length}</strong>Photos</div>
      </div>
      <div className="profile-actions">
        <button className="button primary full" onClick={() => openAuth()}>S’inscrire pour interagir</button>
      </div>
      {p.stories.length > 0 && <section className="content-group">
        <h3>Stories <span>24 h</span></h3>
        <div className="profile-stories no-scrollbar">
          {p.stories.map((item, i) => <button key={item.id} aria-label={`Ouvrir la story ${i + 1} de ${p.user.name}`} onClick={() => setViewer({ items: p.stories, start: i })}>
            <PhotoImage src={item.url} alt={item.caption || "Story"} />
          </button>)}
        </div>
      </section>}
      <section className="content-group">
        <h3>Galerie</h3>
        {p.photos.length ? <div className="profile-gallery">
          {p.photos.map((item, i) => <button key={item.id} onClick={() => setLightbox({ items: p.photos, start: i, kind: "photo" })}>
            <PhotoImage src={item.url} alt={item.caption || "Photo"} />
          </button>)}
        </div> : <p className="subtext">Pas encore de photo.</p>}
      </section>
      {viewer && <StoryViewer stories={viewer.items} startIndex={viewer.start} onClose={() => setViewer(undefined)} />}
      {lightbox && <MediaViewer {...lightbox} own={false} onClose={() => setLightbox(undefined)} refresh={refresh} />}
    </div>
  );
}

const FRIEND_LABELS: Record<FriendStatus, string> = {
  none: "Ajouter en ami",
  pending_sent: "Demande envoyée",
  pending_received: "Accepter la demande",
  friends: "Vous êtes amis",
};

function Member({ me, id, contentVersion }: { me: User; id?: number; contentVersion: number }) {
  const { status, daysLeft, openSubscribe, notify, logout, refreshMe, refreshContent, requireAuth } = useApp();
  const router = useRouter();
  const { data, setData, refresh, error } = useResource<{ profile: ProfileData }>(`/api/profile${id !== undefined ? `?id=${id}` : ""}`);
  const [lightbox, setLightbox] = useState<{ items: Photo[]; start: number; kind: "photo" | "story" }>();
  const [viewer, setViewer] = useState<{ items: ProfileData["stories"]; start: number }>();
  const [sharing, setSharing] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState("");
  const [copyFallback, setCopyFallback] = useState("");
  const [clock, setClock] = useState(0);
  const previousFriendship = useRef<FriendStatus | null>(null);
  useEffect(() => { const tick = () => setClock(Date.now()); tick(); const timer = setInterval(tick, 30_000); return () => clearInterval(timer); }, []);

  // Rafraîchit les données (amitié acceptée, stats Premium, visites) sans
  // remonter la page ni perdre la position de défilement ou les visionneuses.
  useEffect(() => {
    const onData = () => { if (!document.hidden) refresh(); };
    window.addEventListener("noir-data", onData);
    return () => window.removeEventListener("noir-data", onData);
  }, [refresh]);
  useEffect(() => { refresh(); }, [contentVersion, refresh]);

  const p = data?.profile;
  const { user, isMe } = p ?? { user: undefined, isMe: false };
  useEffect(() => {
    if (isMe || !p || !user) return;
    if (previousFriendship.current === "pending_sent" && p.friendship === "friends") notify(`Vous êtes amis avec ${user.name}.`);
    previousFriendship.current = p.friendship;
  }, [p, isMe, user, notify]);

  async function react(type: "like" | "unlike") {
    if (busy || !p || !user) return;
    setBusy(true);
    try {
      const res = await post<{ active: boolean; friendStatus: FriendStatus }>("/api/actions", { type, toId: user.id });
      if (type === "like" || type === "unlike") setData({ profile: { ...p, likedByMe: res.active } });
      refresh();
      refreshContent();
    } catch (e) { notify(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function friendAction(type: "friend_request" | "friend_cancel" | "friend_accept" | "friend_decline" | "friend_remove") {
    if (busy || !p || !user) return;
    setBusy(true);
    try {
      const res = await post<{ active: boolean; friendStatus: FriendStatus }>("/api/actions", { type, toId: user.id });
      setData({ profile: { ...p, friendship: res.friendStatus } });
      if (type === "friend_request") notify(`Demande d’amitié envoyée à ${user.name}.`);
      if (type === "friend_cancel") notify("Demande d’amitié annulée.");
      if (type === "friend_accept") notify(`Vous êtes amis avec ${user.name}.`);
      if (type === "friend_decline") notify("Demande refusée.");
      if (type === "friend_remove") notify(`${user.name} n’est plus dans vos amis.`);
      refresh();
      refreshContent();
    } catch (e) { notify(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function boost() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await post<{ boostUntil: string }>("/api/profile/boost", {});
      if (p) setData({ profile: { ...p, boostedUntil: res.boostUntil } });
      notify("Boost activé : votre profil est mis en avant pendant 24 h.");
      refresh();
    } catch (e) { notify(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function block() {
    if (!user) return;
    setBusy(true);
    setWarning("");
    try {
      await post("/api/settings", { action: "block", userId: user.id });
      setBlocking(false);
      router.replace("/");
      notify(`${user.name} a été bloqué.`);
      void refreshMe();
      refreshContent();
    } catch (e) { setWarning(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function copyLink() {
    const link = `${window.location.origin}/i/${encodeURIComponent(me.inviteCode)}`;
    try {
      await api("/api/invite");
      try { await navigator.clipboard.writeText(link); notify("Lien copié"); }
      catch { setCopyFallback(link); }
    } catch (e) { notify(errorMessage(e)); }
  }
  if (error) return <div className="page"><PageHeader title="Profil" /><Empty title={error} action={<Link className="button primary" href="/">Découvrir</Link>} /></div>;
  if (!p || !user) return <Loading />;

  const friendship = p.friendship;
  const boostEnd = p.boostedUntil ? Date.parse(p.boostedUntil) : 0;
  const boostActive = Number.isFinite(boostEnd) && boostEnd > clock;
  const friendsSince = p.friendsSince;
  const premium = status === "active" && me.planTier === "premium";
  const stats = p.premiumStats;

  return (
    <div className="page profile-page">
      <PageHeader title={isMe ? "Mon profil" : "Profil"} left={!isMe && <button className="icon-button soft" onClick={() => window.history.length > 1 ? router.back() : router.push("/")} aria-label="Retour"><ArrowLeft size={20} /></button>} />
      <div className="profile-lead">
        {isMe ? <Link href="/publish?tab=profil" aria-label="Modifier ma photo de profil" className="avatar-edit">
          <Avatar src={user.avatar} name={user.name} size={92} /><span><Camera size={17} /></span>
        </Link> : <Avatar src={user.avatar} name={user.name} size={92} ring={friendship === "friends"} />}
        <div>
          <h2>{user.name} {user.premium && <PremiumBadge size={23} />}, <span>{user.age}</span></h2>
          <p><MapPin size={16} />{locationOf(user)}</p>
          {user.job && <p className="subtext">{user.job}</p>}
          {isMe && <button onClick={openSubscribe} className="link-text">
            {status === "active" ? `${premium ? "Premium" : "Standard"} · ${daysLeft} j restants` : status === "trial" ? `Essai découverte · ${daysLeft} j` : status === "expired" ? "Renouveler l’abonnement" : "Activer l’abonnement"}
          </button>}
          {friendship === "friends" && <p className="friend-mark"><Check size={15} /> Vous êtes amis{friendsSince ? ` depuis ${timeAgo(friendsSince)}` : ""}</p>}
          {isMe && boostActive && <p className="friend-mark"><Rocket size={15} /> Profil mis en avant</p>}
        </div>
      </div>
      {user.bio && <p className="profile-bio">{user.bio}</p>}

      {(isMe || !!user.interests?.length) && <section className="content-group profile-interests">
        <h3>Centres d’intérêt</h3>
        {user.interests?.length ? <div className="interest-chips">{user.interests.map((item) => <span key={item} className="interest-chip">{item}</span>)}</div>
          : <p className="subtext">Aucun centre d’intérêt pour l’instant. <Link className="link-text inline-link" href="/publish?tab=profil">En ajouter</Link></p>}
      </section>}

      {isMe ? <section className="content-group profile-intent">
        <h3>Ce que je recherche</h3>
        {user.lookingFor ? <p className="intent-pill"><Heart size={15} aria-hidden="true" />{lookingForLabel(user.lookingFor)}</p>
          : <p className="subtext">Non renseigné. <Link className="link-text inline-link" href="/publish?tab=profil">Choisir</Link></p>}
      </section> : premium ? <section className="content-group profile-intent">
        <h3><span className="h-with-icon"><Sparkles size={16} aria-hidden="true" /> Ce que {user.name} recherche</span><span>Premium</span></h3>
        {user.lookingFor ? <p className="intent-pill"><Heart size={15} aria-hidden="true" />{lookingForLabel(user.lookingFor)}</p>
          : <p className="subtext">Non renseigné.</p>}
      </section> : null}

      <div className="profile-stats single">
        <div><strong>{p.photos.length}</strong>Photos</div>
      </div>
      <div className="profile-actions">
        {isMe ? <>
          <Link className="button outline" href="/publish?tab=profil"><Pencil size={17} /> Modifier</Link>
          <Link className="button primary" href="/publish"><Plus size={18} /> Publier</Link>
        </> : <>
          <button className="icon-button soft" onClick={() => requireAuth(() => void react(p.likedByMe ? "unlike" : "like"), "Inscrivez-vous pour liker ce profil.")} disabled={busy} aria-label={p.likedByMe ? "Retirer mon j’aime" : "J’aime"} aria-pressed={p.likedByMe}><Heart size={22} fill={p.likedByMe ? "currentColor" : "none"} /></button>
          <button className={`button ${friendship === "friends" ? "outline" : friendship === "pending_received" ? "primary" : "outline"}`}
            onClick={() => requireAuth(() => {
              if (friendship === "none") void friendAction("friend_request");
              else if (friendship === "pending_received") void friendAction("friend_accept");
            }, "Inscrivez-vous pour ajouter des amis.")}
            disabled={busy || friendship === "friends" || friendship === "pending_sent"} aria-pressed={friendship === "friends"}>
            {friendship === "friends" ? <Check size={17} /> : <UserPlus size={17} />} {FRIEND_LABELS[friendship]}
          </button>
        </>}
      </div>
      {!isMe && friendship === "pending_sent" && <p className="subtext friend-note">Demande envoyée à {user.name}. <button className="link-text inline-link" onClick={() => requireAuth(() => void friendAction("friend_cancel"), "Inscrivez-vous pour gérer vos amis.")} disabled={busy}>Annuler</button></p>}
      {!isMe && friendship === "pending_received" && <p className="subtext friend-note"><button className="link-text inline-link" onClick={() => requireAuth(() => void friendAction("friend_decline"), "Inscrivez-vous pour gérer vos amis.")} disabled={busy}>Refuser la demande</button></p>}
      {!isMe && <div className="profile-actions secondary-line">
        <button className="button primary" onClick={() => requireAuth(() => router.push(`/messages?with=${user.id}`), "Inscrivez-vous pour écrire à ce profil.")}><MessageCircle size={18} />Message</button>
        <button className="button outline" onClick={() => requireAuth(() => setSharing(true), "Inscrivez-vous pour partager ce profil.")}><Share2 size={17} />Partager</button>
        <button className="button outline report-button" onClick={() => requireAuth(() => setReporting(true), "Inscrivez-vous pour signaler ce profil.")}><Flag size={17} />Signaler</button>
      </div>}
      {!isMe && friendship === "friends" && <p className="subtext friend-note"><button className="link-text inline-link" onClick={() => requireAuth(() => void friendAction("friend_remove"), "Inscrivez-vous pour gérer vos amis.")} disabled={busy}>Retirer des amis</button></p>}

      {!isMe && p.stories.length > 0 && <section className="content-group">
        <h3>Stories <span>24 h</span></h3>
        <div className="profile-stories no-scrollbar">
          {p.stories.map((item, i) => <button key={item.id} aria-label={`Ouvrir la story ${i + 1} de ${user.name}`} onClick={() => setViewer({ items: p.stories, start: i })}>
            <PhotoImage src={item.url} localKey={item.localKey} alt={item.caption || "Story"} />
          </button>)}
        </div>
      </section>}
      {isMe && <section className="content-group">
        <h3>Stories <span>24 h</span></h3>
        <div className="profile-stories no-scrollbar">
          <Link href="/publish?tab=story" aria-label="Ajouter une story"><CirclePlus size={24} /></Link>
          {p.stories.map((item, i) => <button key={item.id} aria-label={`Ouvrir la story ${i + 1} de ${user.name}`} onClick={() => setViewer({ items: p.stories, start: i })}>
            <PhotoImage src={item.url} localKey={item.localKey} alt={item.caption || "Story"} />
          </button>)}
        </div>
      </section>}

      <section className="content-group premium-stats">
        <h3><span className="h-with-icon"><Sparkles size={17} /> Statistiques Premium</span><span>{stats ? "Premium" : premium ? "Premium" : "Réservé Premium"}</span></h3>
        {stats ? <>
          <div className="stats-grid">
            <div><strong>{stats.likesReceived}</strong><span>J’aime reçus</span></div>
            <div><strong>{stats.profileViews}</strong><span>Visites du profil</span></div>
            <div><strong>{stats.shares}</strong><span>Partages</span></div>
          </div>
          <PeopleList title="Visiteurs du profil" people={stats.visitors} empty="Aucune visite récente." />
          <PeopleList title="Ont aimé votre profil et vos photos" people={stats.likedBy} empty="Personne pour l’instant." showOn />
          <PeopleList title="Ont partagé votre profil" people={stats.sharedBy} empty="Aucun partage pour l’instant." />
          {isMe && <div className="boost-card">
            <div><strong><Rocket size={17} /> Boost de profil</strong>
              <p className="subtext">{boostActive && p.boostedUntil ? `Actif jusqu’au ${dateLabel(p.boostedUntil)} à ${new Date(p.boostedUntil).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.` : "Mettez votre profil en avant pendant 24 heures."}</p>
            </div>
            <button className="button primary small" onClick={() => void boost()} disabled={busy}><Rocket size={15} />{boostActive ? "Prolonger 24 h" : "Booster 24 h"}</button>
          </div>}
        </> : <>
          <p className="subtext">{isMe
            ? "Découvrez qui visite votre profil, qui aime votre profil et vos photos, et combien de fois votre profil a été partagé."
            : "Les statistiques détaillées (visiteurs, j’aime reçus, partages) sont réservées aux membres Premium. Aucun compteur n’est public."}</p>
          <button className="button primary full" onClick={openSubscribe}><Sparkles size={17} />Passer Premium</button>
        </>}
      </section>

      <section className="content-group">
        <h3>Galerie</h3>
        {p.photos.length ? <div className="profile-gallery">
          {p.photos.map((item, i) => <button key={item.id} onClick={() => setLightbox({ items: p.photos, start: i, kind: "photo" })}>
            <PhotoImage src={item.url} localKey={item.localKey} alt={item.caption || "Photo"} />
          </button>)}
        </div> : <p className="subtext">Pas encore de photo.</p>}
      </section>
      {isMe ? <>
        <section className="content-group">
          <h3>Parrainage <span>{p.inviteClicks} clic{p.inviteClicks > 1 ? "s" : ""}</span></h3>
          <button className="button subtle full" onClick={copyLink}><Copy size={16} /> Copier mon lien d’invitation</button>
          {copyFallback && <input aria-label="Lien à copier" className="text-input" readOnly value={copyFallback} onFocus={(e) => e.currentTarget.select()} />}
        </section>
        <div className="secondary-actions"><button className="link-text" onClick={openSubscribe}>Abonnement</button><button className="link-text" onClick={logout}>Se déconnecter</button></div>
      </> : <button className="button subtle full" onClick={() => requireAuth(() => setBlocking(true), "Inscrivez-vous pour gérer les profils bloqués.")}><Ban size={17} />Bloquer {user.name}</button>}
      {viewer && <StoryViewer stories={viewer.items} startIndex={viewer.start} onClose={() => setViewer(undefined)} onDeleted={() => { setViewer(undefined); refresh(); }} onProfile={(story) => { setViewer(undefined); if (story.userId === me.id) return; router.push(`/profile/${story.userId}`); }} />}
      {lightbox && <MediaViewer {...lightbox} own={isMe} onClose={() => setLightbox(undefined)} refresh={refresh} />}
      {sharing && <ShareProfileDialog profileId={user.id} profileName={user.name} onClose={() => setSharing(false)} />}
      {reporting && <ReportDialog profileId={user.id} name={user.name} onClose={() => setReporting(false)} />}
      {blocking && <Dialog title={`Bloquer ${user.name} ?`} onClose={() => setBlocking(false)}>
        <div className="form-stack"><p className="subtext">Vos profils et messages ne seront plus visibles entre vos deux comptes. Les mentions J’aime et l’amitié seront retirées. Vous pourrez la débloquer depuis Paramètres → Utilisateurs bloqués.</p>
          <Alert>{warning}</Alert>
          <BlackButton disabled={busy} onClick={block}>Bloquer</BlackButton>
          <button className="link-text" onClick={() => setBlocking(false)}>Annuler</button>
        </div>
      </Dialog>}
    </div>
  );
}

function PeopleList({ title, people, empty, showOn = false }: { title: string; people: PremiumPerson[]; empty: string; showOn?: boolean }) {
  return (
    <div className="people-list">
      <h4>{title} <span>{people.length}</span></h4>
      {!people.length ? <p className="subtext">{empty}</p> : <ul>
        {people.map((person) => (
          <li key={`${person.id}:${person.at}`}>
            <Link href={`/profile/${person.id}`} className="people-row">
              <Avatar src={person.avatar} name={person.name} size={40} />
              <span><strong>{person.name}</strong><small>{showOn && person.on ? `${person.on} · ` : ""}{timeAgo(person.at)}</small></span>
            </Link>
          </li>
        ))}
      </ul>}
    </div>
  );
}

/** Visionneuse de galerie : glissement natif entre les photos, flèches clavier,
 *  préchargement des voisines et suppression de la photo affichée. */
function MediaViewer({ items, start, kind, own, onClose, refresh }: {
  items: Photo[]; start: number; kind: "story" | "photo"; own: boolean; onClose: () => void; refresh: () => void;
}) {
  const [photos, setPhotos] = useState(items);
  const [index, setIndex] = useState(() => Math.max(0, Math.min(start, items.length - 1)));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const strip = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const indexRef = useRef(index);
  const current = photos[index];

  const goTo = useCallback((next: number) => {
    const total = photos.length;
    const el = strip.current;
    if (!total || !el) return;
    const target = Math.max(0, Math.min(total - 1, next));
    indexRef.current = target;
    setIndex(target);
    // Déplacement instantané : l’animation d’une photo plein écran saccade sur Android.
    el.scrollTo({ left: target * el.clientWidth, behavior: "instant" });
  }, [photos.length]);

  useLayoutEffect(() => {
    const el = strip.current;
    if (el) el.scrollLeft = indexRef.current * el.clientWidth;
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") { event.preventDefault(); goTo(indexRef.current - 1); }
      if (event.key === "ArrowRight") { event.preventDefault(); goTo(indexRef.current + 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo]);

  const onScroll = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const el = strip.current;
      if (!el) return;
      const target = el.clientWidth ? Math.round(el.scrollLeft / el.clientWidth) : 0;
      if (target !== indexRef.current) { indexRef.current = target; setIndex(target); }
    });
  };
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);

  async function destroy() {
    if (!current) return;
    try {
      await remove(kind === "photo" ? "/api/photos" : "/api/stories", { id: current.id });
      if (current.localKey) await deleteLocalPhoto(current.localKey);
      const left = photos.filter((photo) => photo.id !== current.id);
      refresh();
      if (!left.length) { onClose(); return; }
      const nextIndex = Math.min(indexRef.current, left.length - 1);
      indexRef.current = nextIndex;
      setPhotos(left);
      setIndex(nextIndex);
      setConfirm(false);
      requestAnimationFrame(() => { if (strip.current) strip.current.scrollLeft = nextIndex * strip.current.clientWidth; });
    } catch (e) { setError(errorMessage(e)); }
  }

  return (
    <Dialog title="Photo" onClose={onClose} variant="viewer">
      <div className="media-viewer">
        <div className="media-bar">
          <span className="media-count" aria-live="polite">{photos.length > 1 ? `${index + 1} / ${photos.length}` : ""}</span>
          <button aria-label="Fermer" onClick={onClose}><X /></button>
        </div>
        <div ref={strip} className="media-strip no-scrollbar" role="group" aria-label="Photos"
          onScroll={onScroll}>
          {photos.map((photo, i) => (
            <div className="media-slide" key={photo.id}>
              <PhotoImage src={photo.url} localKey={photo.localKey} alt={photo.caption || "Photo"} eager={Math.abs(i - index) <= 1} />
            </div>
          ))}
        </div>
        {current?.caption && <p>{current.caption}</p>}
        {own && <div className="media-actions">
          {confirm ? <><button onClick={() => setConfirm(false)}>Annuler</button><button onClick={destroy}>Confirmer la suppression</button></> :
            <button onClick={() => setConfirm(true)}><Trash2 size={17} />Supprimer</button>}
        </div>}
        <Alert>{error}</Alert>
      </div>
    </Dialog>
  );
}
