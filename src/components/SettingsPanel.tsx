"use client";

import { useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import {
  ArrowLeft, Ban, Bell, ChevronRight, CircleHelp, CirclePlay, CreditCard, Heart, Info,
  MessageCircle, ShieldCheck, SlidersHorizontal, UserRound, X, Zap, type LucideIcon,
} from "lucide-react";
import { useApp, type Section } from "@/components/AppProvider";
import { AccountOptions, BlockedOptions, PrivacyOptions } from "@/components/AccountOptions";
import { useResource } from "@/lib/useResource";
import { Alert, BlackButton, Field, Switch } from "@/components/ui";
import { defaultFilters, updatePreferences, useDiscovery, type Filters, type Theme } from "@/lib/preferences";
import { DEPOSIT_BENEFICIARY, DEPOSIT_NUMBER } from "@/lib/plan";

const headings: Record<Section, string> = {
  main: "Paramètres", account: "Mon compte", password: "Mot de passe", delete: "Supprimer le compte",
  privacy: "Confidentialité", discovery: "Découverte", notifications: "Notifications", blocked: "Utilisateurs bloqués", help: "Centre d’aide", about: "À propos",
};

export default function SettingsPanel() {
  const { section, me, openSettings, closeSettings, visit } = useApp();
  const path = usePathname();
  const parent = section === "password" || section === "delete" ? "account" : "main";
  return (
    <section className="settings-panel" aria-label="Paramètres" id="settings-panel">
      <header className="settings-heading">
        {section !== "main" && <button className="icon-button" aria-label="Retour aux paramètres" onClick={() => openSettings(parent)}><ArrowLeft size={21} /></button>}
        {path === "/settings" ? <h1>{headings[section]}</h1> : <h2>{headings[section]}</h2>}
        <button className="icon-button close-settings" onClick={() => { closeSettings(); if (path === "/settings") visit("/"); }} aria-label="Fermer les paramètres"><X size={21} /></button>
      </header>
      <div className="settings-content no-scrollbar" key={`${section}-${me?.id || 0}`}>
        {section === "main" && <Menu />}
        {section === "discovery" && <DiscoveryOptions />}
        {section === "notifications" && <Notifications />}
        {section === "privacy" && <PrivacyOptions />}
        {section === "blocked" && <BlockedOptions />}
        {(section === "account" || section === "password" || section === "delete") && <AccountOptions />}
        {section === "help" && <Help />}
        {section === "about" && <About />}
      </div>
    </section>
  );
}

function Menu() {
  const { device, me, openSettings, visit, openSubscribe } = useApp();
  const { data } = useResource<{ announcements: { id: number; title: string; body: string; at: string }[] }>("/api/announcements", 60_000);
  const item = (Icon: LucideIcon, label: string, onClick: () => void) => (
    <button className="option-row" type="button" onClick={onClick}>
      <Icon /><span className="option-label">{label}</span><ChevronRight className="chevron" />
    </button>
  );
  return (
    <>
      {!!data?.announcements.length && <div className="announcement-box" role="status">
        <strong>{data.announcements[0].title}</strong>
        <p>{data.announcements[0].body}</p>
      </div>}
      <Appearance />
      <div className="option-group">
        {item(UserRound, "Mon compte", () => openSettings("account"))}
        {item(SlidersHorizontal, "Découverte", () => openSettings("discovery"))}
        {item(ShieldCheck, "Confidentialité", () => openSettings("privacy"))}
        {item(Ban, "Utilisateurs bloqués", () => openSettings("blocked"))}
        {item(Bell, "Notifications", () => openSettings("notifications"))}
        {item(CreditCard, "Abonnement", () => me ? openSubscribe() : visit("/subscribe"))}
      </div>
      <div className="option-group">
        <Switch icon={<CirclePlay />} label="Lecture auto des stories" checked={device.autoplay} onChange={(autoplay) => updatePreferences({ autoplay })} />
        <Switch icon={<Zap />} label="Réduire les animations" checked={device.reducedMotion} onChange={(reducedMotion) => updatePreferences({ reducedMotion })} />
      </div>
      <div className="option-group">
        {item(CircleHelp, "Centre d’aide", () => openSettings("help"))}
        {item(Info, "À propos de SAFSEY.", () => openSettings("about"))}
      </div>
    </>
  );
}

function Appearance() {
  const { device } = useApp();
  const modes: [Theme, string][] = [["light", "Mode clair"], ["dark", "Mode sombre"], ["system", "Système"]];
  return (
    <fieldset className="appearance">
      <legend className="eyebrow">Apparence</legend>
      <div className="mode-picker">
        {modes.map(([theme, label]) => (
          <label key={theme} className="mode-choice" title={theme === "system" ? "Suivre le thème de l’appareil" : label}>
            <input type="radio" className="sr-only" name="theme" value={theme} checked={device.theme === theme} onChange={() => updatePreferences({ theme })} />
            <span className="mode-preview">
              {theme !== "dark" && <Landscape />}
              {theme !== "light" && <Landscape dark half={theme === "system"} />}
              <span className="mode-check" aria-hidden><svg viewBox="0 0 16 16"><path d="m4 8 2.7 2.6L12 5.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
            </span>
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Tiny paper-cut landscapes double as actual theme swatches. */
function Landscape({ dark, half }: { dark?: boolean; half?: boolean }) {
  return (
    <svg aria-hidden className={half ? "landscape half" : "landscape"} viewBox="0 0 90 60" preserveAspectRatio="none">
      <rect width="90" height="60" fill={dark ? "#1c1d21" : "#eaeaec"} />
      {dark ? <g fill="#fafafa">
        <path d="M67 9a8 8 0 1 0 9 11 9 9 0 0 1-9-11Z" />
        <circle cx="32" cy="14" r="1.1" /><circle cx="16" cy="23" r="0.8" /><circle cx="55" cy="20" r=".8" /><circle cx="81" cy="10" r=".7" />
      </g> : <circle cx="23" cy="18" r="8" fill="white" />}
      <path d="M0 41 24 31l11 4 24-10 16 6 15-3v32H0Z" fill={dark ? "#54555b" : "#cdced1"} />
      <path d="m0 31 22 5 22 7 23-6 23-6v29H0Z" fill={dark ? "#36373b" : "#a4a5a9"} />
      <path d="m0 46 19-2 25 6 20-8 26-4v22H0Z" fill={dark ? "#0b0c0e" : "#797a80"} />
    </svg>
  );
}

function DiscoveryOptions() {
  const { me, openSettings, visit } = useApp();
  const { filters, setFilters } = useDiscovery(me?.id, me?.publicId);
  const [draft, setDraft] = useState(filters);
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.minAge > draft.maxAge) return setError("L’âge minimum dépasse l’âge maximum.");
    setFilters({ ...draft, location: draft.location.trim(), exactAge: null });
    openSettings();
    visit("/");
  }
  return (
    <form className="settings-stack" onSubmit={submit}>
      <p className="subtext">Choisissez les profils à afficher dans Découvrir. La recherche par nom et le filtre d’âge exact se règlent directement en haut de Découvrir.</p>
      <Field label="Afficher">
        <select value={draft.gender} onChange={(e) => setDraft({ ...draft, gender: e.target.value as Filters["gender"] })}>
          <option value="all">Tout le monde</option><option value="female">Femmes</option><option value="male">Hommes</option>
        </select>
      </Field>
      <div className="field-pair">
        <Field label="Âge min."><input type="number" min={18} max={80} required value={draft.minAge || ""} onChange={(e) => setDraft({ ...draft, minAge: Number(e.target.value) })} /></Field>
        <Field label="Âge max."><input type="number" min={18} max={80} required value={draft.maxAge || ""} onChange={(e) => setDraft({ ...draft, maxAge: Number(e.target.value) })} /></Field>
      </div>
      <Field label="Ville ou quartier"><input type="search" maxLength={60} placeholder="Tous les lieux" value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} /></Field>
      <Alert>{error}</Alert>
      <BlackButton>Appliquer les filtres</BlackButton>
      <button className="link-text" type="button" onClick={() => { setError(""); setDraft(defaultFilters); }}>Réinitialiser</button>
    </form>
  );
}

function Notifications() {
  const { device } = useApp();
  return (
    <>
      <p className="subtext">Ces alertes s’affichent dans SAFSEY lorsque vous êtes connecté.</p>
      <div className="option-group">
        <Switch label="Messages non lus" icon={<MessageCircle />} description="Compteur sur l’onglet Messages" checked={device.messages} onChange={(messages) => updatePreferences({ messages })} />
        <Switch label="Nouveaux matchs" icon={<Heart />} description="Bannière en cas d’intérêt mutuel" checked={device.matches} onChange={(matches) => updatePreferences({ matches })} />
      </div>
    </>
  );
}

function Help() {
  return (
    <div className="faq">
      <details><summary>Comment parcourir les profils et les photos ?</summary><p>Sur Découvrir, faites défiler vers le haut ou le bas pour passer d’un profil à l’autre. Touchez le côté gauche ou droit d’une photo (ou faites-la glisser) pour parcourir la galerie. Sur ordinateur, utilisez les flèches du clavier ou la molette. La barre de recherche en haut de Découvrir retrouve un profil par son nom, et le filtre « Âge exact » n’affiche que les profils de cet âge. Le cœur aime, le message écrit, « Partager » envoie le profil à un ami et l’icône profil ouvre la fiche complète.</p></details>
      <details><summary>Comment créer mon compte ?</summary><p>Créez votre compte avec votre nom, votre âge, votre genre, votre pays, votre ville, votre quartier, une adresse e-mail et un mot de passe. Le pays se choisit parmi les pays UEMOA (FCFA — XOF), CEMAC (FCFA — XAF) et la Guinée (GNF) ; ville et quartier se saisissent librement. Si la confirmation d’e-mail est demandée, ouvrez le lien reçu avant de vous connecter. Après l’inscription, un parcours rapide vous aide à renseigner vos centres d’intérêt et ce que vous recherchez, puis vous accédez à Découvrir.</p></details>
      <details><summary>J’ai oublié mon mot de passe</summary><p>Dans Connexion, touchez « Mot de passe oublié ? ». Un lien sécurisé est envoyé à l’adresse du compte. Ouvrez ce lien puis choisissez un nouveau mot de passe.</p></details>
      <details><summary>Comment fonctionnent les abonnements Standard et Premium ?</summary><p>Après l’inscription, une journée de découverte vous permet de parcourir librement les profils. Pour liker, écrire, ajouter en ami ou partager, activez un abonnement Standard ou Premium : les tarifs mensuels de base (500 FCFA homme / 350 FCFA femme en Standard, 1 000 / 700 FCFA en Premium) sont convertis automatiquement dans la devise de votre pays — FCFA (XOF) en UEMOA, FCFA (XAF) en CEMAC et GNF en Guinée. Déposez le montant affiché au {DEPOSIT_NUMBER} au nom de {DEPOSIT_BENEFICIARY} via Orange Money, Wave ou Mobile Money local selon votre zone, puis envoyez uniquement une capture d’écran du message de paiement dans Abonnement : le bénéficiaire, le numéro, la devise, le montant converti, la date et la référence sont vérifiés automatiquement, et une même capture ne peut jamais resservir. En cas de doute, l’administration vérifie manuellement. Chaque paiement validé crédite 30 jours + 3 jours offerts. Premium ajoute le badge bleu officiel, les messages éphémères (24 h à 90 jours), les visiteurs, les j’aime reçus et qui a liké, les partages, le boost 24 h, les messages prioritaires, les accusés « Vu », les brise-glaces, le mode discret et la possibilité de voir ce que recherchent les autres membres (Relation sérieuse, Mariage, Pour une nuit, Amitié).</p></details>
      <details><summary>Comment fonctionnent l’amitié et le partage ?</summary><p>Depuis un profil, touchez « Ajouter en ami ». Quand la demande est acceptée, le statut « Vous êtes amis » s’affiche et la personne rejoint votre liste d’amis. Le bouton « Partager » (sur les photos et les profils) ouvre cette liste : choisissez un ami pour envoyer le profil dans sa messagerie.</p></details>
      <details><summary>Comment effacer mes données ?</summary><p>Ouvrez Mon compte puis « Effacer mes données » pour supprimer votre profil, vos photos, vos stories, amitiés et justificatifs. Votre compte et votre abonnement ne sont pas supprimés.</p></details>
      <details><summary>Qui peut voir mes photos et ce que je recherche ?</summary><p>Vos photos publiées sont visibles sur votre profil et dans Découvrir ; vous pouvez les supprimer à tout moment depuis votre profil. Ce que vous recherchez (Relation sérieuse, Mariage, Pour une nuit, Amitié) est enregistré sur votre profil et visible uniquement par les membres Premium actifs. Vous pouvez le modifier à tout moment depuis votre profil.</p></details>
      <details><summary>Comment installer SAFSEY ?</summary><p>Sur Android, ouvrez le menu du navigateur et choisissez « Installer l’application ». Sur iPhone, ouvrez le partage de Safari puis « Sur l’écran d’accueil ».</p></details>
    </div>
  );
}

function About() {
  return (
    <div className="settings-stack">
      <strong className="about-brand">SAFSEY</strong>
      <p className="subtext">Une application de rencontres en Afrique de l’Ouest et centrale (UEMOA, CEMAC, Guinée) réservée aux adultes de 18 ans et plus.</p>
      <div className="info-box"><strong>Vos données</strong><p>Votre profil, vos photos, vos préférences et vos conversations sont réunis dans SAFSEY. Vous pouvez modifier ou supprimer vos publications à tout moment depuis votre profil.</p></div>
      <p className="subtext">Utilisez Confidentialité pour masquer votre profil, votre quartier ou votre statut en ligne (Premium). Vous pouvez supprimer vos publications depuis le profil et effacer vos données depuis Mon compte.</p>
    </div>
  );
}
