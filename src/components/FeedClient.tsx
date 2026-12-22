"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Heart, Images, MapPin, MessageCircle, Plus, Search, Share2, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import StoryViewer from "@/components/StoryViewer";
import ShareProfileDialog from "@/components/ShareProfileDialog";
import { PhotoImage } from "@/components/PhotoImage";
import { useApp } from "@/components/AppProvider";
import Logo from "@/components/Logo";
import { Avatar, Empty, Loading, PremiumBadge, SettingsButton } from "@/components/ui";
import { api, errorMessage, locationOf, post } from "@/lib/client";
import { prefetchResource, readResourceCache, writeResourceCache } from "@/lib/resourceCache";
import { filterDiscoveryCards } from "@/lib/discovery";
import { defaultFilters, useDiscovery, type Filters } from "@/lib/preferences";
import { fetchPublicFeedCards } from "@/lib/publicProfiles";
import { profileHref } from "@/lib/publicProfileShared";
import type { FeedCard, Story } from "@/lib/types";

type Feed = { cards: FeedCard[]; stories: Story[]; viewer: number | null };

/**
 * Assemble le fil : publications locales du membre, puis tous les comptes
 * publics Supabase (même sans photo : carte « profil » avec avatar par défaut),
 * puis le catalogue local. Aucune carte sans image valide n’est conservée.
 */
async function composeFeed(feed: { cards: FeedCard[]; me: { id: number } | null }, stories: Story[]): Promise<Feed> {
  let remote: FeedCard[] = [];
  try {
    remote = await fetchPublicFeedCards(feed.cards.map((card) => card.user.publicId).filter((id): id is string => !!id));
  } catch { remote = []; }
  const own = feed.cards.filter((card) => card.isOwn);
  const local = feed.cards.filter((card) => !card.isOwn);
  const cards = [...own, ...remote, ...local].filter((card) =>
    !card.isOwn || card.photos.some((photo) => !!photo.url));
  return { cards, stories, viewer: feed.me?.id ?? null };
}
type Action = "like" | "share" | "profile" | "message";
const EXACT_AGES = Array.from({ length: 63 }, (_, index) => index + 18);
const POSITION_PREFIX = "noir.discover.pos.";
const PHOTO_PREFIX = "noir.discover.photo.";

type SavedPosition = { cardId?: string; index?: number; at?: number };

function readSession<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch { return null; }
}
function writeSession(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* quota ou mode privé */ }
}
function positionKey(viewer: number) { return `${POSITION_PREFIX}${viewer}`; }
function photoKey(viewer: number, cardId: string) { return `${PHOTO_PREFIX}${viewer}:${cardId}`; }
function readPhotoIndex(viewer: number, cardId: string) {
  const value = readSession<{ index?: number }>(photoKey(viewer, cardId));
  return Number.isInteger(value?.index) && (value?.index ?? 0) > 0 ? value!.index! : 0;
}
function clearDiscoverySession(viewer: number) {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key && (key === positionKey(viewer) || key.startsWith(`${PHOTO_PREFIX}${viewer}:`))) keys.push(key);
    }
    for (const key of keys) window.sessionStorage.removeItem(key);
  } catch { /* ignore */ }
}


export default function FeedClient() {
  const { me, status, openSettings, refreshContent, contentVersion, loading, requireAuth, visit, notify } = useApp();
  const [remote, setData] = useState<Feed>();
  // Never keep showing one person’s likes or local originals after an account change.
  const data = remote?.viewer && remote.viewer !== me?.id ? undefined : remote;
  const [error, setError] = useState("");
  const { filters, setFilters } = useDiscovery(me?.id, me?.publicId);
  const [viewer, setViewer] = useState<Story[] | null>(null);
  // Double appui / double clic : le fil repart de zéro avec un nouvel ordre.
  const [revision, setRevision] = useState(0);
  const viewerKey = me?.id ?? 0;
  const lastTap = useRef(0);
  const tapStart = useRef<{ x: number; y: number } | null>(null);

  const refreshFeed = useCallback(async () => {
    try {
      const [feed, reels] = await Promise.all([api<{ cards: FeedCard[]; me: { id: number } | null }>("/api/feed"), api<{ stories: Story[] }>("/api/stories")]);
      const next = await composeFeed(feed, reels.stories);
      writeResourceCache("/api/feed", next);
      setData(next);
      setError("");
    } catch (e) { setError(errorMessage(e)); }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      // Réaffiche le fil déjà connu (retour depuis un profil) avant la
      // revalidation : plus d’écran de chargement entre deux écrans.
      await Promise.resolve();
      const cached = readResourceCache<Feed>("/api/feed");
      if (active && cached) setData(cached);
      try {
        const [feed, reels] = await Promise.all([api<{ cards: FeedCard[]; me: { id: number } | null }>("/api/feed"), api<{ stories: Story[] }>("/api/stories")]);
        const next = await composeFeed(feed, reels.stories);
        writeResourceCache("/api/feed", next);
        if (active) {
          setData(next);
          setError("");
        }
      } catch (e) { if (active) setError(errorMessage(e)); }
    };
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { active = false; clearInterval(timer); };
  }, [me?.id, status, contentVersion]);
  const viewed = useCallback((id: number) => setData((previous) => previous && ({
    ...previous, stories: previous.stories.map((s) => s.id === id ? { ...s, viewed: true } : s),
  })), []);
  // Le double appui ne doit jamais gêner un bouton, un champ ou une story.
  const isControl = (target: EventTarget | null) =>
    target instanceof Element && !!target.closest("button,a,input,select,textarea,[role=button],.discovery-controls,.story-tray,dialog");
  const triggerRefresh = useCallback(() => {
    clearDiscoverySession(viewerKey);
    setRevision((value) => value + 1);
    void refreshFeed();
    notify("Découvrir actualisé.");
  }, [notify, refreshFeed, viewerKey]);
  const onDoubleClick = (event: React.MouseEvent) => {
    if (isControl(event.target)) return;
    event.preventDefault();
    triggerRefresh();
  };
  const onTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length !== 1 || isControl(event.target)) { tapStart.current = null; return; }
    tapStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  };
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = tapStart.current;
    tapStart.current = null;
    if (!start || isControl(event.target)) return;
    const touch = event.changedTouches[0];
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 14) return;
    const now = Date.now();
    if (now - lastTap.current < 330) { lastTap.current = 0; triggerRefresh(); }
    else lastTap.current = now;
  };
  // À chaque actualisation, les profils du catalogue tournent : de nouvelles
  // photos apparaissent en tête sans perdre les profils déjà chargés.
  const ordered = useMemo(() => {
    const cards = data?.cards ?? [];
    if (!revision || cards.length < 2) return cards;
    const own = cards.filter((card) => card.isOwn);
    const others = cards.filter((card) => !card.isOwn);
    if (others.length < 2) return cards;
    const shift = revision % others.length;
    return [...own, ...others.slice(shift), ...others.slice(0, shift)];
  }, [data, revision]);
  // Recherche par nom et âge exact : accessibles à tous (visiteurs, essai, Standard, Premium).
  const filtered = filterDiscoveryCards(ordered, filters);
  // Ne réinitialise le fil que si la liste change réellement (évite les sauts de scroll inutiles).
  const listKey = filtered.map((card) => card.id).join("|") || "empty";
  const hasLookup = filters.query.trim() !== "" || filters.exactAge !== null;
  return (
    <div className="discover" onDoubleClick={onDoubleClick} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <h1 className="sr-only">Découvrir</h1>
      <div className="discovery-header">
        <TopBar />
        <DiscoveryControls filters={filters} setFilters={setFilters} />
        <StoriesStrip stories={data?.stories || []} play={setViewer} />
      </div>
      {(!data && !error) || loading ? <Loading /> : filtered.length ? (
        <Stream key={`${listKey}:${revision}`} cards={filtered} allStories={data?.stories || []} viewerKey={viewerKey} reset={revision > 0} onPlay={setViewer} />
      ) : (
        <div className="feed-blank">
          {error ? <Empty title="Fil indisponible" action={<button className="button primary" onClick={refreshContent}>Réessayer</button>}><p className="subtext">{error}</p></Empty> : (
            <Empty title={data?.cards.length ? (hasLookup ? "Aucun profil trouvé" : "Aucun résultat pour ces filtres") : "Pas encore de publication"} action={data?.cards.length ? <>
              <button className="button primary" onClick={() => openSettings("discovery")}>Modifier les filtres</button>
              <button className="link-text" onClick={() => setFilters(defaultFilters)}>Réinitialiser</button>
            </> : <button className="button primary" onClick={() => requireAuth(() => visit("/publish"), "Inscrivez-vous pour publier la première photo.")}>Publier une photo</button>}><p className="subtext">{data?.cards.length ? (hasLookup ? "Vérifiez le nom saisi ou essayez un autre âge." : "Modifiez les filtres pour retrouver les profils et les publications.") : "Vos photos et celles des profils de votre ville apparaîtront ici."}</p></Empty>
          )}
        </div>
      )}
      {viewer && <StoryViewer stories={viewer} startIndex={0} onViewed={viewed} onClose={() => setViewer(null)} onProfile={(story) => { setViewer(null); visit(`/profile/${story.userId}`); }} />}
    </div>
  );
}

/** Barre de recherche par nom + filtre par âge exact, visibles sur Découvrir. */
function DiscoveryControls({ filters, setFilters }: { filters: Filters; setFilters: (value: Filters) => void }) {
  const { query, exactAge } = filters;
  return (
    <div className="discovery-controls" role="search" aria-label="Rechercher un profil">
      <div className="discovery-search">
        <Search size={17} aria-hidden="true" />
        <input type="search" name="profile-search" value={query} maxLength={40} placeholder="Rechercher par nom"
          aria-label="Rechercher un profil par nom" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
          onChange={(e) => setFilters({ ...filters, query: e.target.value.slice(0, 40) })} />
        {query && <button type="button" className="discovery-clear" aria-label="Effacer la recherche" onClick={() => setFilters({ ...filters, query: "" })}><X size={15} /></button>}
      </div>
      <select className="discovery-age" value={exactAge === null ? "" : String(exactAge)} aria-label="Filtrer par âge exact"
        onChange={(e) => setFilters({ ...filters, exactAge: e.target.value ? Number(e.target.value) : null })}>
        <option value="">Âge exact</option>
        {EXACT_AGES.map((age) => <option key={age} value={age}>{age} ans</option>)}
      </select>
    </div>
  );
}

function TopBar() {
  const { me, status, daysLeft, openAuth, openSubscribe, openSettings, loading } = useApp();
  const plan = status === "active" ? (me?.planTier === "premium" ? "Premium" : "Standard") : "";
  return (
    <header className="mobile-header">
      <Logo />
      <div className="mobile-header-actions">
        {!loading && (!me ? <button className="button primary small" onClick={() => openAuth()}>S’inscrire</button> :
          <button className="button subtle small" onClick={openSubscribe}>
            {status === "active" ? `${plan} · ${daysLeft} j` : status === "trial" ? `Essai découverte · ${daysLeft} j` : status === "locked" || status === "expired" ? "Activer l’abonnement" : "Compte limité"}
          </button>)}
        <SettingsButton onOpen={() => openSettings()} />
      </div>
    </header>
  );
}

function StoriesStrip({ stories, play }: { stories: Story[]; play: (items: Story[]) => void }) {
  const { requireAuth, visit } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: false, right: false });
  const groups = [...new Set(stories.map((s) => s.userId))].map((id) => stories.filter((s) => s.userId === id));
  const measure = useCallback(() => {
    const list = ref.current;
    if (list) setPosition((previous) => {
      const left = list.scrollLeft > 2;
      const right = list.scrollWidth - list.scrollLeft > list.clientWidth + 2;
      return previous.left === left && previous.right === right ? previous : { left, right };
    });
  }, []);
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [groups.length, measure]);
  useEffect(() => { measure(); }, [stories.length, measure]);
  const shift = (sign: number) => ref.current?.scrollBy({ left: sign * .78 * ref.current.clientWidth, behavior: "smooth" });
  return (
    <div className="story-tray">
      <div ref={ref} className="story-list no-scrollbar" onScroll={measure} aria-label="Stories">
        <button className="story-item" aria-label="Publier une story" onClick={() => requireAuth(() => visit("/publish?tab=story"), "Inscrivez-vous pour publier une story.")}>
          <span className="add-story"><Plus size={26} /></span><span>Ma story</span>
        </button>
        {groups.map((items) => {
          const person = items[0];
          return (
            <button className="story-item" key={person.userId} aria-label={`Story de ${person.userName}`}
              onClick={() => play([...items, ...stories.filter((s) => s.userId !== person.userId)])}>
              <Avatar src={person.userAvatar || person.url} name={person.userName || ""} size={62} ring={items.some((s) => !s.viewed)} />
              <span>{person.userName}</span>
            </button>
          );
        })}
      </div>
      {position.left && <button className="tray-step left" onClick={() => shift(-1)} aria-label="Stories précédentes"><ChevronLeft size={17} /></button>}
      {position.right && <button className="tray-step right" onClick={() => shift(1)} aria-label="Plus de stories"><ChevronRight size={17} /></button>}
    </div>
  );
}

function Stream({ cards, allStories, viewerKey, reset, onPlay }: { cards: FeedCard[]; allStories: Story[]; viewerKey: number; reset?: boolean; onPlay: (stories: Story[]) => void }) {
  const { requireAuth, notify, refreshContent, allowed, device } = useApp();
  const router = useRouter();
  const feed = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const indexRef = useRef(0);
  const restored = useRef(false);
  const frame = useRef(0);
  const wheelLock = useRef(0);
  const wheelDelta = useRef(0);
  const busyRef = useRef(false);
  const savedKey = useRef("");
  const [sharing, setSharing] = useState<{ id: number; name: string } | null>(null);

  // Un tableau stable par personne évite de recréer les props de chaque carte
  // à chaque défilement (les cartes mémoïsées ne se redessinent plus).
  const storiesByUser = useMemo(() => {
    const map = new Map<number, Story[]>();
    for (const story of allStories) {
      const list = map.get(story.userId);
      if (list) list.push(story);
      else map.set(story.userId, [story]);
    }
    return map;
  }, [allStories]);

  const savePosition = useCallback((index: number) => {
    const card = cards[index];
    if (!card) return;
    const signature = `${card.id}:${index}`;
    // N’écrit dans sessionStorage que lorsque la carte change : une écriture
    // synchrone par image de défilement provoquait des saccades sur Android.
    if (signature === savedKey.current) return;
    savedKey.current = signature;
    writeSession(positionKey(viewerKey), { cardId: card.id, index, at: Date.now() } satisfies SavedPosition);
  }, [cards, viewerKey]);

  const goTo = useCallback((rawIndex: number, loop = false) => {
    const list = feed.current;
    if (!list || !cards.length) return;
    let index = rawIndex;
    if (loop && index >= cards.length) index = 0;
    if (loop && index < 0) index = cards.length - 1;
    index = Math.max(0, Math.min(cards.length - 1, index));
    indexRef.current = index;
    setCurrent((previous) => previous === index ? previous : index);
    savePosition(index);
    list.scrollTo({ top: index * list.clientHeight, behavior: device.reducedMotion ? "auto" : "smooth" });
  }, [cards.length, device.reducedMotion, savePosition]);
  const step = useCallback((direction: number) => goTo(indexRef.current + direction, true), [goTo]);

  // Retour depuis un profil : on retrouve exactement la carte et la photo
  // consultées avant de quitter Découvrir, sans repartir du haut du fil.
  useLayoutEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const list = feed.current;
    if (!list) return;
    // Actualisation par double appui : on repart de la première carte.
    if (reset) {
      indexRef.current = 0;
      list.scrollTop = 0;
      clearDiscoverySession(viewerKey);
      return;
    }
    const saved = readSession<SavedPosition>(positionKey(viewerKey));
    const savedIndex = saved?.cardId ? cards.findIndex((card) => card.id === saved.cardId) : -1;
    const target = savedIndex >= 0 ? savedIndex : Math.max(0, Math.min(cards.length - 1, Number(saved?.index) || 0));
    if (!target) return;
    indexRef.current = target;
    if (cards[target]) savedKey.current = `${cards[target].id}:${target}`;
    list.scrollTop = target * list.clientHeight;
    // Le remplacement d’état se fait dans la frame suivante : la position
    // ci-dessus est déjà exacte et le rendu serveur reste identique côté client.
    const frameId = requestAnimationFrame(() => {
      setCurrent(target);
      if (feed.current) feed.current.scrollTop = target * feed.current.clientHeight;
    });
    return () => cancelAnimationFrame(frameId);
  }, [cards, reset, viewerKey]);

  // Prépare la fiche du profil affiché (et du suivant) : l’ouverture depuis
  // Découvrir n’affiche plus d’écran de chargement, y compris sur Android.
  useEffect(() => {
    if (document.hidden) return;
    for (const card of [cards[current], cards[current + 1]]) {
      if (!card || card.isOwn) continue;
      if (card.user.publicId) { router.prefetch(profileHref(card.user)); continue; }
      prefetchResource(`/api/profile?id=${card.user.id}`);
      router.prefetch(profileHref(card.user));
    }
  }, [cards, current, router]);

  // Quitter Découvrir (profil, messages…) mémorise la carte en cours.
  useLayoutEffect(() => () => { savePosition(indexRef.current); }, [savePosition]);

  useEffect(() => {
    if (indexRef.current > cards.length - 1) goTo(cards.length - 1);
  }, [cards.length, goTo]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (document.querySelector("dialog[open]") || e.altKey || e.metaKey || e.ctrlKey || target?.closest("input,textarea,select,.settings-panel")) return;
      if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); step(1); }
      if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); step(-1); }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const strip = feed.current?.children[indexRef.current]?.querySelector<HTMLElement>(".photo-strip");
        if (strip) strip.scrollBy({ left: strip.clientWidth * (e.key === "ArrowRight" ? 1 : -1), behavior: "smooth" });
      }
    };
    const wheel = (e: WheelEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.ctrlKey || target?.closest(".feed-scroll, .discovery-controls, .settings-panel, .navigation, dialog") || document.querySelector("dialog[open]")) return;
      if (Math.abs(e.deltaY) < 4) return;
      const now = performance.now();
      if (now < wheelLock.current) return;
      wheelDelta.current += e.deltaY;
      if (Math.abs(wheelDelta.current) < 28) return;
      e.preventDefault();
      const direction = wheelDelta.current > 0 ? 1 : -1;
      wheelDelta.current = 0;
      wheelLock.current = now + 520;
      step(direction);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("wheel", wheel, { passive: false });
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("wheel", wheel); };
  }, [step]);

  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);

  // Clavier mobile, rotation ou barre d’adresse : la hauteur du fil change,
  // on réaligne aussitôt la carte courante pour éviter tout décalage de page.
  useEffect(() => {
    const list = feed.current;
    if (!list) return;
    let height = list.clientHeight;
    const observer = new ResizeObserver(() => {
      const next = list.clientHeight;
      if (!next || Math.abs(next - height) < 1) return;
      height = next;
      const target = Math.min(indexRef.current, Math.max(0, cards.length - 1));
      list.scrollTo({ top: target * next, behavior: "auto" });
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [cards.length]);

  const onScroll = useCallback((list: HTMLDivElement) => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const height = Math.max(1, list.clientHeight);
      const next = Math.max(0, Math.min(cards.length - 1, Math.round(list.scrollTop / height)));
      indexRef.current = next;
      setCurrent((previous) => previous === next ? previous : next);
      savePosition(next);
    });
  }, [cards.length, savePosition]);

  const act = useCallback((type: Action, card: FeedCard) => {
    const id = card.user.id;
    // Profils publics Supabase (visiteurs compris) : toutes les actions
    // ouvrent la page publique du compte, avec ou sans photo.
    if (card.user.publicId) {
      router.push(profileHref(card.user));
      return;
    }
    if (type === "profile") { router.push(card.isOwn ? "/profile" : `/profile/${id}`); return; }
    requireAuth(async () => {
      if (type === "share") { setSharing({ id, name: card.user.name }); return; }
      if (card.isOwn) return;
      if (type === "message") return router.push(`/messages?with=${id}`);
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await post("/api/actions", { type: card.liked ? "unlike" : "like", toId: id });
        refreshContent();
      } catch (e) { notify(errorMessage(e)); }
      finally { busyRef.current = false; }
    }, type === "share" ? "Inscrivez-vous pour partager un profil." : type === "message" ? "Inscrivez-vous pour écrire aux membres." : "Inscrivez-vous pour liker les profils.");
  }, [notify, refreshContent, requireAuth, router]);

  const emptyStories = useMemo<Story[]>(() => [], []);

  return (
    <>
      <div ref={feed} className="feed-scroll no-scrollbar" aria-label="Fil de découverte"
        onScroll={({ currentTarget: list }) => onScroll(list)}>
        {cards.map((card, i) => (
          <FeedCardView key={card.id} card={card} readOnly={!allowed} first={i === 0} active={current === i} nearby={Math.abs(current - i) <= 1} stories={storiesByUser.get(card.user.id) ?? emptyStories} viewerKey={viewerKey} onAct={act} onPlay={onPlay} />
        ))}
      </div>
      {sharing && (allowed ? <ShareProfileDialog profileId={sharing.id} profileName={sharing.name} onClose={() => setSharing(null)} /> : null)}
    </>
  );
}

const actions = [
  { key: "like", label: "J’aime", icon: Heart },
  { key: "message", label: "Message", icon: MessageCircle },
  { key: "profile", label: "Voir le profil", icon: UserRound },
  { key: "share", label: "Partager", icon: Share2 },
] as const;

function FeedCardViewBase({ card, readOnly, first, active, nearby, stories, viewerKey, onAct, onPlay }: {
  card: FeedCard; readOnly: boolean; first: boolean; active: boolean; nearby: boolean; stories: Story[]; viewerKey: number;
  onAct: (type: Action, card: FeedCard) => void; onPlay: (stories: Story[]) => void;
}) {
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const restoredPhoto = useRef(false);
  const frame = useRef(0);
  const gallery = useRef<HTMLDivElement>(null);
  const { user, photos } = card;
  const liked = !readOnly && card.liked;
  const setPhoto = useCallback((next: number) => {
    const total = photos.length || 1;
    const target = ((next % total) + total) % total;
    // Une seule écriture par photo réellement atteinte : pendant un glissement,
    // l’événement de défilement est appelé à chaque image.
    if (target === indexRef.current) return;
    indexRef.current = target;
    setIndex(target);
    if (target > 0) writeSession(photoKey(viewerKey, card.id), { index: target });
    else {
      try { sessionStorage.removeItem(photoKey(viewerKey, card.id)); } catch { /* ignore */ }
    }
  }, [card.id, photos.length, viewerKey]);
  const show = useCallback((i: number) => {
    const strip = gallery.current;
    const total = photos.length || 1;
    const target = ((i % total) + total) % total;
    setPhoto(target);
    // Changement instantané : l’animation « smooth » d’une photo plein écran
    // saccadait sur Android et pouvait survoler la photo suivante.
    if (strip) strip.scrollTo({ left: target * strip.clientWidth, behavior: "instant" });
  }, [photos.length, setPhoto]);
  // La photo consultée avant d’ouvrir un profil est restaurée au retour.
  useLayoutEffect(() => {
    if (restoredPhoto.current) return;
    restoredPhoto.current = true;
    const saved = readPhotoIndex(viewerKey, card.id);
    if (!saved) return;
    indexRef.current = saved;
    const strip = gallery.current;
    if (strip) strip.scrollLeft = saved * strip.clientWidth;
    const frameId = requestAnimationFrame(() => setIndex(saved));
    return () => cancelAnimationFrame(frameId);
  }, [card.id, viewerKey]);
  // Glissement horizontal : suivi throttlé pour éviter un re-render par frame.
  const onStripScroll = useCallback((el: HTMLDivElement) => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const width = el.clientWidth;
      if (width > 0) setPhoto(Math.round(el.scrollLeft / width));
    });
  }, [setPhoto]);
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);
  // Si la largeur change (rotation, barre d’adresse mobile), réaligne la photo courante.
  useEffect(() => {
    const strip = gallery.current;
    if (!strip) return;
    let width = strip.clientWidth;
    const observer = new ResizeObserver(() => {
      const next = strip.clientWidth;
      if (!next || Math.abs(next - width) < 1) return;
      width = next;
      strip.scrollTo({ left: indexRef.current * next, behavior: "auto" });
    });
    observer.observe(strip);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (!active) { if (frame.current) cancelAnimationFrame(frame.current); frame.current = 0; } }, [active]);

  return (
    <article className={`feed-card${card.profileOnly ? " profile-only" : ""}`} data-post-id={card.id} aria-label={`${user.name}, ${user.age} ans`}>
      <div className="portrait" inert={!active}>
        <div ref={gallery} className="photo-strip no-scrollbar" role="group" aria-label={`Photos de ${user.name}`} tabIndex={active && photos.length > 1 ? 0 : -1}
          onScroll={({ currentTarget: el }) => onStripScroll(el)}>
          {photos.map((p, i) => (
            <div className="photo-slide" key={p.id}>
              {nearby && (i === index || Math.abs(i - index) === 1) && <PhotoImage src={p.url} alt={`${user.name} — ${p.caption || "Photo"}`} className="feed-image" eager={first && !i && !card.profileOnly} />}
              {photos.length > 1 && <>
                <button aria-label="Photo précédente" tabIndex={-1} className="photo-hit prev" onClick={() => show(i - 1)} />
                <button aria-label="Photo suivante" tabIndex={-1} className="photo-hit next" onClick={() => show(i + 1)} />
              </>}
            </div>
          ))}
        </div>
        <div className="portrait-shade" />
        {photos.length > 1 && <>
          <div className="gallery-progress" role="group" aria-label="Galerie photo">
            {photos.map((p, i) => <button key={p.id} aria-label={`Photo ${i + 1}`} aria-pressed={index === i} onClick={() => show(i)}><span /></button>)}
          </div>
          <button className="gallery-count" onClick={() => show(index + 1)} title="Photo suivante" aria-label={`Photo ${index + 1} sur ${photos.length}, voir la suivante`}>
            <Images size={15} /><span>{index + 1}/{photos.length}</span>
          </button>
        </>}
        {card.isOwn && <span className="own-publication">{card.profileOnly ? "Votre profil" : "Votre publication"}</span>}
        <button className="story-entry" disabled={!stories.length} aria-label={`Ouvrir la story de ${user.name}`} onClick={(e) => { e.stopPropagation(); if (stories.length) onPlay(stories); }}>
          <Avatar src={stories[0]?.userAvatar || user.avatar || ""} name={user.name} size={38} ring />
          <span>{stories.length ? "Voir la story" : "Aucune story"}</span>
        </button>
        <div className="profile-summary">
          <button className="feed-name" onClick={() => onAct("profile", card)}><strong>{user.name}</strong>{user.premium && <PremiumBadge size={22} className="feed-badge" />}, {user.age}</button>
          <div className="feed-location">
            <MapPin size={17} /> <span>{locationOf(user)}</span>
            {card.boosted && !card.profileOnly && <span className="boost-mark">Mis en avant</span>}
          </div>
          {card.profileOnly ? <p>{card.isOwn ? "Ajoutez votre première photo depuis Publier." : "Pas encore de photo publiée."}</p> : <p>{photos[index]?.caption || user.bio}</p>}
        </div>
        <div className="quick-actions" role="group" aria-label="Interactions">
          {actions.filter((item) => !card.isOwn || item.key === "profile" || item.key === "share").map(({ key, label, icon: Icon }) => (
            <button key={key} className={`quick-action ${key}`} title={label} aria-label={label}
              aria-pressed={key === "like" ? liked : undefined} onClick={() => onAct(key, card)}>
              <Icon fill={key === "like" && liked ? "currentColor" : "none"} />
            </button>
          ))}
        </div>
      </div>
    </article>
  );
}

/**
 * Les cartes hors écran ne se redessinent plus à chaque changement de photo ou
 * de carte : sur Android, 40 cartes réaffichées à chaque geste provoquaient des
 * saccades pendant le défilement des photos.
 */
const FeedCardView = memo(FeedCardViewBase);

