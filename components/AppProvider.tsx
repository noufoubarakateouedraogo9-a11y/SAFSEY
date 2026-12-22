"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import AuthDialog, { type AuthMode } from "@/components/AuthDialog";
import OnboardingFlow from "@/components/OnboardingFlow";
import SubscribeDialog from "@/components/SubscribeDialog";
import Dialog from "@/components/Dialog";
import { BlackButton, Loading, Toast } from "@/components/ui";
import { errorMessage } from "@/lib/client";
import { loadSession, signOutSupabase, type LoadedSession, type SessionOptions } from "@/lib/session";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { accessStatus, canInteract } from "@/lib/plan";
import { LOCAL_CHANGE, rememberReferral } from "@/lib/localStore";
import { startMessageEngine } from "@/lib/engine";
import { applyTestModeFromUrl } from "@/lib/sim";
import { observeAppearance, useDevicePreferences, type Preferences } from "@/lib/preferences";
import { clearResourceCache } from "@/lib/resourceCache";
import type { SessionPayload } from "@/lib/types";

const SESSION_SYNC = "noir.session-change";

export type Section = "main" | "account" | "password" | "delete" | "privacy" | "notifications" | "discovery" | "blocked" | "help" | "about";
type AppState = SessionPayload & {
  loading: boolean;
  supabaseEmail: string | null;
  billingError: string;
  allowed: boolean;
  device: Preferences;
  refreshMe: (options?: SessionOptions) => Promise<LoadedSession | null>;
  requireAuth: (action: () => void, reason?: string) => void;
  openSubscribe: () => void;
  openAuth: (mode?: AuthMode) => void;
  logout: () => Promise<void>;
  notify: (text: string) => void;
  wide: boolean;
  settingsOpen: boolean;
  section: Section;
  openSettings: (view?: Section) => void;
  closeSettings: () => void;
  visit: (href: string) => void;
  contentVersion: number;
  refreshContent: () => void;
};
type Modal = "register" | "login" | "billing" | "blocked" | null;
const guest: SessionPayload = { me: null, status: "visitor", daysLeft: 0, freeDays: 0, unread: 0 };
const Ctx = createContext<AppState | null>(null);
const largeScreen = "(min-width: 1060px)";
function onWidthChange(listener: () => void) {
  const mq = window.matchMedia(largeScreen);
  mq.addEventListener("change", listener);
  return () => mq.removeEventListener("change", listener);
}

export function useApp(): AppState {
  const value = useContext(Ctx);
  if (!value) throw new Error("AppProvider manquant");
  return value;
}

export default function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const wide = useSyncExternalStore(onWidthChange, () => window.matchMedia(largeScreen).matches, () => true);
  const [pinned, setPinned] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [section, setSection] = useState<Section>("main");
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [supabaseEmail, setSupabaseEmail] = useState<string | null>(null);
  const [billingError, setBillingError] = useState("");
  const [loading, setLoading] = useState(true);
  // Vérification de la fiche profil après une authentification (écran de chargement court).
  const [resolving, setResolving] = useState(false);
  // La session est ouverte mais la fiche profil n’a pas pu être vérifiée (panne) :
  // écran de reprise, jamais un onboarding par défaut.
  const [sessionError, setSessionError] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [reason, setReason] = useState("");
  const [contentVersion, setContentVersion] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  const sessionRequest = useRef(0);
  const lastStatus = useRef<SessionPayload["status"] | null>(null);
  /** UUID Supabase du compte actuellement résolu (null pour un visiteur). */
  const activeUid = useRef<string | null>(null);
  const inflight = useRef<{ promise: Promise<LoadedSession | null>; signup: boolean } | null>(null);
  const resolvingCount = useRef(0);
  const sessionErrorRef = useRef("");
  const device = useDevicePreferences();
  const { me, status } = session ?? guest;
  const refreshContent = useCallback(() => setContentVersion((v) => v + 1), []);
  const notify = useCallback((text: string) => setToast(text), []);
  // Change de compte : aucune fiche mise en cache ne doit survivre (amis,
  // J’aime, intentions Premium sont propres au membre connecté).
  useEffect(() => { clearResourceCache(); }, [me?.id]);
  const openSettings = useCallback((view: Section = "main") => {
    setSection(view);
    if (wide) setPinned(true); else setDrawer(true);
  }, [wide]);
  const closeSettings = useCallback(() => {
    if (wide) setPinned(false);
    setDrawer(false);
    setSection("main");
  }, [wide]);
  const visit = (href: string) => {
    setDrawer(false);
    setSection("main");
    router.push(href);
  };

  const refreshMe = useCallback((options: SessionOptions = {}): Promise<LoadedSession | null> => {
    // Un seul chargement de session à la fois : les événements d’authentification
    // et l’action de connexion qui se croisent partagent le même résultat.
    // Seule une demande d’inscription n’est jamais absorbée par un chargement ordinaire.
    const wantSignup = options.signup === true;
    const current = inflight.current;
    if (current && (!wantSignup || current.signup)) return current.promise;
    const requestId = ++sessionRequest.current;
    const task = (async (): Promise<LoadedSession | null> => {
      try {
        const next: LoadedSession = await loadSession(options);
        if (requestId !== sessionRequest.current) return null;
        const earlier = lastStatus.current;
        lastStatus.current = next.status;
        // Compte différent : les fiches et le fil en cache ne doivent jamais
        // être réutilisés pour un autre membre.
        if (activeUid.current !== next.userId) {
          activeUid.current = next.userId;
          clearResourceCache();
        }
        // Un abonnement qui vient d’être validé reprend l’action mise en attente.
        const becameActive = earlier !== null && earlier !== "active" && next.status === "active";
        setSession(next);
        setSupabaseEmail(next.supabaseEmail);
        setBillingError(next.billingError);
        setSessionError("");
        sessionErrorRef.current = "";
        setLoading(false);
        if (becameActive) setToast("Abonnement validé. Vos interactions sont disponibles.");
        // Aucun modal d’abonnement ne s’ouvre automatiquement à la connexion ou
        // à l’expiration : seule une action réservée (requireAuth) l’affiche.
        setModal((prev) => {
          if (prev === "blocked" && !["restricted", "banned"].includes(next.status)) return null;
          if (prev === "billing" && (!next.me || next.status === "active")) return null;
          return prev;
        });
        if (becameActive) {
          const action = pendingAction.current;
          pendingAction.current = null;
          if (action) window.setTimeout(action, 0);
        }
        return next;
      } catch (e) {
        // Keep the last known view on read failure; local operations independently recheck access.
        if (requestId === sessionRequest.current) {
          const message = errorMessage(e) || "Votre profil n’a pas pu être chargé pour le moment. Réessayez dans un instant.";
          sessionErrorRef.current = message;
          setSessionError(message);
          setLoading(false);
        }
        return null;
      }
    })();
    inflight.current = { promise: task, signup: wantSignup };
    void task.finally(() => { if (inflight.current?.promise === task) inflight.current = null; });
    return task;
  }, []);

  const beginResolving = useCallback(() => {
    resolvingCount.current += 1;
    setResolving(true);
  }, []);
  const endResolving = useCallback(() => {
    resolvingCount.current = Math.max(0, resolvingCount.current - 1);
    if (!resolvingCount.current) setResolving(false);
  }, []);
  /** Authentification qui vient d’aboutir : écran de chargement court pendant la vérification du profil. */
  const resolveAuth = useCallback(async (options?: SessionOptions) => {
    beginResolving();
    try { return await refreshMe(options); }
    finally { endResolving(); }
  }, [beginResolving, endResolving, refreshMe]);
  const dismissSessionError = useCallback(() => {
    sessionErrorRef.current = "";
    setSessionError("");
  }, []);

  useEffect(observeAppearance, []);
  useEffect(applyTestModeFromUrl, []);
  useEffect(() => {
    // Lien de parrainage partagé sous la forme « /?ref=CODE ».
    try {
      const ref = new URLSearchParams(window.location.search).get("ref");
      if (ref) rememberReferral(ref);
    } catch { /* URL illisible */ }
  }, []);
  const meId = me?.id ?? 0;
  useEffect(() => meId ? startMessageEngine() : undefined, [meId]);
  useEffect(() => {
    const client = getBrowserSupabase();
    if (!client) return;
    let mounted = true;
    const { data: { subscription } } = client.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "TOKEN_REFRESHED"].includes(event)) {
        // Defer: awaiting Supabase auth calls inside this callback can hold the
        // auth lock and deadlock the client.
        window.setTimeout(() => {
          if (!mounted) return;
          void refreshMe().then(() => { if (mounted) refreshContent(); });
        }, 0);
      }
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [refreshMe, refreshContent]);
  useEffect(() => {
    const open = () => openSettings();
    window.addEventListener("noir-settings", open);
    return () => window.removeEventListener("noir-settings", open);
  }, [openSettings]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void refreshMe(); };
    let pending: number | undefined;
    const reconcile = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(() => { void refreshMe(); refreshContent(); }, 0);
    };
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === SESSION_SYNC) reconcile();
    };
    // Un refus d’accès (abonnement expiré, compte limité) met à jour la session
    // sans ouvrir de modal : seule une action réservée déclenche l’abonnement.
    const denied = () => { void refreshMe(); };
    const reconnect = () => { refresh(); refreshContent(); };
    refresh();
    window.addEventListener("online", reconnect);
    window.addEventListener(LOCAL_CHANGE, reconcile);
    window.addEventListener("noir-access", denied);
    window.addEventListener("storage", sync);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener("online", reconnect);
      window.removeEventListener(LOCAL_CHANGE, reconcile);
      window.removeEventListener("noir-access", denied);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshMe, refreshContent]);
  useEffect(() => {
    if (!me) return;
    const remaining = new Date(me.planExpiresAt || 0).getTime() - Date.now();
    const tick = remaining > 0 && remaining < 25000 ? remaining + 50 : 25000;
    const timer = window.setInterval(() => { if (!document.hidden) void refreshMe(); }, tick);
    return () => window.clearInterval(timer);
  }, [me, refreshMe]);

  const closeModal = useCallback(() => { pendingAction.current = null; setModal(null); }, []);
  const broadcast = () => { try { localStorage.setItem(SESSION_SYNC, String(Date.now())); } catch {} };
  const openAuth = useCallback((mode: AuthMode = "register") => {
    pendingAction.current = null;
    setReason("");
    setModal(mode);
  }, []);

  const requireAuth = useCallback((action: () => void, message?: string) => {
    const current = accessStatus(me);
    if (current === "visitor") {
      pendingAction.current = action;
      setReason(message || "Créez un compte pour continuer.");
      setModal("register");
    } else if (canInteract(current)) action();
    else if (current === "restricted" || current === "banned") { pendingAction.current = null; setModal("blocked"); }
    else {
      // Toute action réservée (liker, écrire, partager, ami, publier…) ouvre
      // l’abonnement Standard / Premium. L’action reprendra après activation.
      pendingAction.current = action;
      setModal("billing");
    }
  }, [me]);
  /**
   * Reprend l’action réservée à l’origine (like, message, partage…) une fois la
   * session ouverte et le parcours de complétion terminé.
   */
  const resumePending = (nextStatus: SessionPayload["status"]) => {
    const action = pendingAction.current;
    pendingAction.current = null;
    if (canInteract(nextStatus)) action?.();
    else if (nextStatus === "banned" || nextStatus === "restricted") setModal("blocked");
    else if (action) setModal("billing");
  };
  /**
   * Authentification Supabase réussie : on ferme IMMÉDIATEMENT la modale (plus
   * de message d’attente bloquant), puis on vérifie la fiche profil sur un
   * court écran de chargement. Un profil complet mène directement à l’accueil ;
   * l’onboarding n’est proposé que si la fiche est incomplète (jamais par défaut).
   */
  const loginDone = async (result?: { signup?: boolean; message?: string }) => {
    setModal(null);
    if (result?.message) notify(result.message);
    beginResolving();
    let next: LoadedSession | null = null;
    try {
      next = await refreshMe(result?.signup ? { signup: true } : {});
    } finally {
      endResolving();
    }
    refreshContent();
    if (!next) {
      if (!sessionErrorRef.current) {
        const message = "La session Supabase n’a pas pu être ouverte. Réessayez.";
        sessionErrorRef.current = message;
        setSessionError(message);
      }
      return;
    }
    if (!next.me) {
      const message = "La session Supabase n’a pas pu être ouverte. Réessayez.";
      sessionErrorRef.current = message;
      setSessionError(message);
      return;
    }
    broadcast();
    // Profil incomplet : le parcours de complétion (centres d’intérêt,
    // intention…) s’affiche d’abord ; l’action en attente reprendra ensuite.
    if (!next.me.onboardingDone && next.status !== "banned" && next.status !== "restricted") return;
    resumePending(next.status);
  };
  const logout = async () => {
    try {
      await signOutSupabase();
      setSupabaseEmail(null);
      setBillingError("");
      sessionRequest.current++;
      lastStatus.current = null;
      inflight.current = null;
      activeUid.current = null;
      resolvingCount.current = 0;
      setResolving(false);
      sessionErrorRef.current = "";
      setSessionError("");
      pendingAction.current = null;
      setSession(guest);
      setDrawer(false);
      setSection("main");
      setToast(null);
      closeModal();
      broadcast();
      refreshContent();
      router.replace("/");
    } catch (e) { notify(errorMessage(e)); }
  };
  const openSubscribe = () => {
    if (!me) return openAuth();
    setModal(status === "banned" || status === "restricted" ? "blocked" : "billing");
  };
  // Parcours progressif proposé une seule fois après l’inscription (tous les
  // membres, essai compris). Aucun modal d’abonnement ne s’ouvre à cette étape.
  const onboardingOpen = !!me && !me.onboardingDone && !loading && !resolving && status !== "banned" && status !== "restricted" && !pathname.startsWith("/auth");
  const finishOnboarding = async () => {
    const next = await refreshMe();
    refreshContent();
    broadcast();
    notify("Bienvenue sur SAFSEY. Bonne découverte !");
    if (pathname !== "/") router.push("/");
    // L’action demandée avant la connexion reprend une fois le parcours terminé.
    if (next?.me && next.me.onboardingDone) resumePending(next.status);
  };

  return (
    <Ctx.Provider value={{
      ...(session ?? guest), loading, supabaseEmail, billingError, allowed: canInteract(status), device,
      refreshMe, requireAuth, openAuth, logout, openSubscribe, notify,
      wide, section, settingsOpen: wide ? pinned : drawer, openSettings, closeSettings, visit,
      contentVersion, refreshContent,
    }}>
      {children}
      {resolving && (
        <div className="session-gate" role="status" aria-live="polite">
          <Loading label="Vérification de votre profil" />
          <p className="subtext">Vérification de votre profil…</p>
        </div>
      )}
      {!resolving && !loading && !me && sessionError && (
        <div className="session-gate" role="alert">
          <section className="session-gate-card">
            <h2>Connexion interrompue</h2>
            <p className="subtext">{sessionError}</p>
            <BlackButton type="button" onClick={() => { void resolveAuth(); }}>Réessayer</BlackButton>
            <button type="button" className="link-text" onClick={() => { void logout(); }}>Se déconnecter</button>
          </section>
        </div>
      )}
      {onboardingOpen && me && <OnboardingFlow me={me} onDone={finishOnboarding} />}
      {(modal === "register" || modal === "login") && <AuthDialog open initial={modal} onClose={closeModal} onSuccess={loginDone} reason={reason} />}
      {modal === "billing" && me && <SubscribeDialog open onClose={closeModal} />}
      {modal === "blocked" && (
        <Dialog title={status === "banned" ? "Compte banni" : "Compte restreint"} onClose={closeModal}>
          <div className="form-stack">
            <p className="subtext">L’administration a limité les interactions de votre compte. La consultation des photos et des stories reste disponible. Un paiement ne lève pas cette mesure.</p>
            <button className="button primary full" onClick={closeModal}>Continuer à regarder</button>
            <button className="link-text" onClick={logout}>Se déconnecter</button>
          </div>
        </Dialog>
      )}
      <Toast message={toast} />
    </Ctx.Provider>
  );
}

