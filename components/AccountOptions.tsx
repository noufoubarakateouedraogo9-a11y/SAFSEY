"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ChevronRight, CreditCard, Eye, EyeOff, KeyRound, LogOut, MapPin, MessagesSquare, Pencil, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { Alert, Avatar, BlackButton, Field, Loading, Switch } from "@/components/ui";
import { api, errorMessage, patch, post } from "@/lib/client";
import { deleteLocalData } from "@/lib/localStore";
import { tierLabel } from "@/lib/plan";
import { getBrowserSupabase } from "@/lib/supabase/client";
import type { AccountSettings, Privacy } from "@/lib/types";

function Membership({ privacy = false }: { privacy?: boolean }) {
  const { me, status, openAuth, logout, openSubscribe, requireAuth, section } = useApp();
  return (
    <div className="settings-stack">
      {privacy && <p className="subtext">Masquez votre quartier, votre statut en ligne ou mettez votre profil en pause.</p>}
      {me ? (
        <>
          <p className="subtext">{status === "trial" ? "Votre journée de découverte est en cours : parcourez librement les profils. Activez un abonnement Standard ou Premium pour liker, écrire, ajouter en ami et partager." : status === "locked" ? "Activez un abonnement Standard ou Premium pour liker, écrire, ajouter en ami et partager. La découverte reste accessible." : status === "expired" ? "Votre abonnement a expiré. Renouvelez-le pour retrouver les interactions et les fonctions Premium." : "Votre compte a été limité par l’administration."}</p>
          <BlackButton onClick={openSubscribe}>{status === "trial" ? "Voir les abonnements" : status === "locked" ? "Activer l’abonnement" : status === "expired" ? "Renouveler l’abonnement" : "Voir la restriction"}</BlackButton>
          <button className="link-text" onClick={logout}>Se déconnecter</button>
        </>
      ) : (
        <>
          {!privacy && <div className="info-box"><strong>Abonnement</strong><p>Après l’inscription, 1 journée de découverte vous permet de parcourir les profils. Pour agir, choisissez Standard ou Premium avec 3 jours offerts chaque mois. Les tarifs sont convertis automatiquement selon votre pays : FCFA (XOF) en zone UEMOA, FCFA (XAF) en zone CEMAC et GNF en Guinée. Paiement par Orange Money, Wave ou Mobile Money local selon la zone, avec vérification automatique de la capture.</p></div>}
          <BlackButton onClick={() => requireAuth(() => {}, section === "privacy" ? "Créez votre compte pour gérer votre confidentialité." : "")}>S’inscrire</BlackButton>
          <button className="button outline full" onClick={() => openAuth("login")}>Se connecter</button>
        </>
      )}
    </div>
  );
}

export function AccountOptions() {
  const { me, allowed, status, daysLeft, section, openSettings, openSubscribe, visit, logout, loading, supabaseEmail } = useApp();
  if (loading) return <Loading />;
  if (!me || !allowed) return <Membership />;
  if (section !== "account") return <SecurityForm deleting={section === "delete"} />;
  return (
    <>
      <div className="account-overview">
        <Avatar src={me.avatar} name={me.name} size={52} />
        <div><strong>{me.name}</strong><span>{supabaseEmail || me.email}</span></div>
      </div>
      <div className="option-group">
        <button className="option-row" onClick={() => visit("/publish?tab=profil")}><Pencil /><span className="option-label">Modifier mon profil</span><ChevronRight className="chevron" /></button>
        <button className="option-row" onClick={openSubscribe}><CreditCard /><span className="option-label">Abonnement<small>{status === "active" ? `${tierLabel(me.planTier)} actif` : status === "trial" ? "Essai découverte" : status === "expired" ? "Expiré" : "Requis"} · {daysLeft} j restants</small></span><ChevronRight className="chevron" /></button>
        <button className="option-row" onClick={() => openSettings("password")}><KeyRound /><span className="option-label">Changer mon mot de passe</span><ChevronRight className="chevron" /></button>
      </div>
      <div className="option-group">
        <button className="option-row" onClick={logout}><LogOut /><span className="option-label">Se déconnecter</span></button>
        <button className="option-row danger-text" onClick={() => openSettings("delete")}><Trash2 /><span className="option-label">Effacer mes données</span></button>
      </div>
      <p className="subtext fine">Pour supprimer définitivement votre compte, contactez l’administrateur.</p>
    </>
  );
}

function SecurityForm({ deleting }: { deleting: boolean }) {
  const { logout, refreshMe, openSettings } = useApp();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const info = new FormData(event.currentTarget);
    if (!deleting && info.get("next") !== info.get("check")) return setError("Les mots de passe ne correspondent pas.");
    setError("");
    setBusy(true);
    try {
      if (deleting) {
        await deleteLocalData();
        await logout();
      } else {
        const client = getBrowserSupabase();
        if (!client) throw new Error("Le service de connexion est momentanément indisponible.");
        const { error: updateError } = await client.auth.updateUser({ password: String(info.get("next") || "") });
        if (updateError) throw updateError;
        setSaved(true);
        await refreshMe();
      }
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  if (saved) return <div className="settings-stack"><p role="status">Mot de passe mis à jour.</p><BlackButton onClick={() => openSettings("account")}>Mon compte</BlackButton></div>;
  return (
    <form className="settings-stack" onSubmit={submit}>
      <p className="subtext">{deleting
        ? "Cette action efface votre profil, vos publications et vos justificatifs. Votre compte et votre abonnement sont conservés ; la suppression définitive se fait auprès de l’administrateur."
        : "Le nouveau mot de passe remplace l’ancien."}</p>
      {deleting ? <label className="check-field"><input type="checkbox" name="confirm" required />Je confirme l’effacement de mes données.</label> : <>
        <Field label="Nouveau mot de passe"><input name="next" type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="8 caractères minimum" /></Field>
        <Field label="Confirmer le mot de passe"><input name="check" type="password" required minLength={8} maxLength={128} autoComplete="new-password" /></Field>
      </>}
      <Alert>{error}</Alert>
      <button className={`button full ${deleting ? "danger-button" : "primary"}`} disabled={busy}>{busy ? "Patientez…" : deleting ? "Effacer et me déconnecter" : "Enregistrer"}</button>
      <button className="link-text" type="button" onClick={() => openSettings("account")}>Annuler</button>
    </form>
  );
}

export function BlockedOptions() {
  const { me, loading, refreshContent, notify } = useApp();
  const [settings, setSettings] = useState<AccountSettings>();
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(0);
  useEffect(() => {
    let active = true;
    api<AccountSettings>("/api/settings").then((data) => { if (active) setSettings(data); })
      .catch((e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, []);
  async function unblock(userId: number) {
    if (busyId) return;
    setBusyId(userId);
    setError("");
    try {
      await post("/api/settings", { action: "unblock", userId });
      setSettings((previous) => previous && { ...previous, blocked: previous.blocked.filter((p) => p.id !== userId) });
      notify("Profil débloqué.");
      refreshContent();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusyId(0); }
  }
  if (loading) return <Loading />;
  if (!me) return <Membership />;
  if (!settings) return error ? <Alert>{error}</Alert> : <Loading />;
  return (
    <div className="settings-stack">
      <p className="subtext">Les profils bloqués n’apparaissent plus dans Découvrir, les messages et les interactions sont masqués. Débloquez-les ici quand vous le souhaitez.</p>
      {!settings.blocked.length ? <p className="empty-blocked">Aucun utilisateur bloqué.</p> : (
        <div className="blocked-list">
          {settings.blocked.map((person) => (
            <div key={person.id} className="blocked-row">
              <Avatar src={person.avatar} name={person.name} size={44} />
              <span className="option-label">{person.name}</span>
              <button className="button small outline" disabled={busyId === person.id} onClick={() => void unblock(person.id)}>
                {busyId === person.id ? "…" : "Débloquer"}
              </button>
            </div>
          ))}
        </div>
      )}
      <Alert>{error}</Alert>
    </div>
  );
}

export function PrivacyOptions() {  const { allowed, loading, contentVersion } = useApp();
  if (loading) return <Loading />;
  if (!allowed) return <Membership privacy />;
  return <PrivacyControls key={contentVersion} />;
}

function PrivacyControls() {
  const { me, status, openSubscribe } = useApp();
  const [settings, setSettings] = useState<AccountSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const premium = status === "active" && me?.planTier === "premium";
  useEffect(() => {
    let active = true;
    api<AccountSettings>("/api/settings").then((s) => { if (active) setSettings(s); })
      .catch((e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, []);
  const save = async (key: keyof Privacy, value: boolean) => {
    if (!settings || busy) return;
    setBusy(true);
    setError("");
    try {
      const { privacy } = await patch<{ privacy: Privacy }>("/api/settings", { [key]: value });
      setSettings({ ...settings, privacy });
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  if (!settings) return error ? <Alert>{error}</Alert> : <Loading />;
  return (
    <>
      <Switch label="Profil visible" description="Désactivez pour masquer votre profil et vos stories." icon={<Eye />} checked={settings.privacy.discoverable} disabled={busy} onChange={(v) => save("discoverable", v)} />
      <Switch label="Afficher mon quartier" description="Votre ville reste visible." icon={<MapPin />} checked={settings.privacy.showQuartier} disabled={busy} onChange={(v) => save("showQuartier", v)} />
      <Switch label="Messages de mes matchs uniquement" icon={<MessagesSquare />} checked={settings.privacy.matchesOnly} disabled={busy} onChange={(v) => save("matchesOnly", v)} />
      <Switch label="Mode discret (Premium)" description={premium ? "Masque votre statut en ligne." : "Réservé Premium : masquez votre statut en ligne."} icon={<EyeOff />} checked={premium && settings.privacy.discreetMode} disabled={busy} onChange={(v) => { if (premium) void save("discreetMode", v); else openSubscribe(); }} />
      <Alert>{error}</Alert>
    </>
  );
}
