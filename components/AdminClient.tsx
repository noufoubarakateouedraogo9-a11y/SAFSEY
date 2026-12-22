"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheck, Ban, Check, Copy, EyeOff, LogOut, Megaphone, Pencil, RefreshCw, Rocket,
  RotateCcw, Save, Search, Trash2, UserPlus, X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Dialog from "@/components/Dialog";
import { PhotoImage } from "@/components/PhotoImage";
import { proofLabels } from "@/components/SubscribeDialog";
import { Alert, Avatar, Empty, Loading, PageHeader } from "@/components/ui";
import { APIError, api, dateLabel, errorMessage, post, timeAgo } from "@/lib/client";
import { planStatus, tierLabel, type PlanTier } from "@/lib/plan";
import {
  COUNTRY_GROUPS, countryName, currencyOfCountry, formatMoney, normalizeCountry, priceForCountry,
} from "@/lib/countries";
import { reportReasonLabel } from "@/lib/reports";
import type { AdminStats, PaymentProof, Photo, ReferralLink, Report, Story, User } from "@/lib/types";
import { LOCAL_CHANGE } from "@/lib/localStore";

type AdminUser = User & { uid: string };
type AdminProof = PaymentProof & { uid: string };
type AdminMedia = Photo & { hidden: boolean; uid: string; ownerName: string };
type AdminStory = Story & { hidden: boolean; uid: string; ownerName: string };
type AdminReport = Report & { uid: string; targetName: string; reporterName: string };
type AdminSeed = { id: number; name: string; gender: string; age: number; premium: boolean; hidden: boolean; boosted: boolean };
type Announcement = { id: number; title: string; body: string; at: string };
type Tables = {
  users: AdminUser[];
  photos: AdminMedia[];
  stories: AdminStory[];
  proofs: AdminProof[];
  reports: AdminReport[];
  seeds: AdminSeed[];
  announcements: Announcement[];
  invites: { code: string; clicks: number }[];
  referrals: ReferralLink[];
};
type Payload = { stats: AdminStats; tables: Tables };
type Run = (body: Record<string, unknown>, message?: string) => Promise<void>;

const tabs = ["Tableau de bord", "Validations", "Parrainage", "Utilisateurs", "Contenu", "Signalements", "Démo & annonces"] as const;
type Tab = (typeof tabs)[number];

export default function AdminClient() {
  const router = useRouter();
  const { notify, refreshMe, refreshContent } = useApp();
  const [payload, setPayload] = useState<Payload | null>();
  const [tab, setTab] = useState<Tab>("Tableau de bord");
  const [warning, setWarning] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");

  const load = useCallback((silent = false) => {
    api<Payload>("/api/admin").then((data) => { setPayload(data); setWarning(""); })
      .catch((e) => {
        if (silent) return;
        setPreview(""); setPayload(null); setWarning(errorMessage(e));
      });
  }, []);
  useEffect(() => {
    load();
    // Suivi en temps réel : rafraîchissement automatique + événements de stockage.
    const timer = window.setInterval(() => { if (!document.hidden) load(true); }, 4000);
    const live = () => { if (!document.hidden) load(true); };
    window.addEventListener("storage", live);
    window.addEventListener(LOCAL_CHANGE, live);
    window.addEventListener("focus", live);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", live);
      window.removeEventListener(LOCAL_CHANGE, live);
      window.removeEventListener("focus", live);
    };
  }, [load]);

  const run: Run = useCallback(async (body, message = "Mise à jour effectuée") => {
    if (busy) return;
    setBusy(true);
    setWarning("");
    try {
      const data = await post<Payload>("/api/admin", body);
      setPayload(data);
      notify(message);
      void refreshMe();
      refreshContent();
    } catch (e) {
      setWarning(errorMessage(e));
      if (e instanceof APIError && e.status === 401) setPayload(null);
      if (e instanceof APIError && e.status === 409) load();
    } finally { setBusy(false); }
  }, [busy, load, notify, refreshContent, refreshMe]);

  async function logout() {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
      router.replace("/");
      router.refresh();
    } catch (e) { setWarning(errorMessage(e)); }
  }

  if (payload === undefined) return <Loading label="Administration" />;
  if (!payload) return (
    <div className="page">
      <PageHeader title="Administration" />
      <Alert>{warning || "Impossible de lire les données locales de cet appareil."}</Alert>
      <button className="button primary" onClick={() => load()}><RefreshCw size={16} />Réessayer</button>
    </div>
  );

  const { stats, tables } = payload;
  const needle = query.toLowerCase().trim();
  const people = tables.users.filter((person) => `${person.name} ${person.email} ${person.quartier} ${person.city} ${countryName(person.country)} ${person.country}`.toLowerCase().includes(needle));
  const media = [
    ...tables.photos.map((photo) => ({ ...photo, kind: "photo" as const })),
    ...tables.stories.map((story) => ({ ...story, kind: "story" as const })),
  ];
  const pending = tables.proofs.filter((proof) => proof.status === "pending");
  const openReports = tables.reports.filter((report) => report.status === "open");

  return (
    <div className="page admin">
      <PageHeader title="Administration" right={<button className="button small outline" onClick={logout}><LogOut size={15} />Quitter</button>} />
      <div className="metrics">
        {Object.entries({
          Profils: stats.users, Abonnés: stats.active, Premium: stats.premium, Essai: stats.trial,
          Verrouillés: stats.locked, Expirés: stats.expired, Validations: stats.pendingProofs,
          Signalements: stats.openReports,
        }).map(([label, value]) => <div key={label}><strong>{value}</strong>{label}</div>)}
        <div><strong>{stats.revenue.toLocaleString("fr-FR")}</strong>Revenus consolidés (FCFA)</div>
      </div>
      <div className="segments admin-tabs">
        {tabs.map((name) => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </div>
      <Alert>{warning}</Alert>

      {tab === "Tableau de bord" && (
        <section className="content-group">
          <h3>Vue d’ensemble</h3>
          <p className="subtext">{stats.messages} messages · {stats.likes} mentions J’aime · {stats.friends} amitiés · {stats.shares} partages · {stats.photos} photos · {stats.stories} stories.</p>
          <div className="admin-dashboard-grid">
            <button className="admin-dashboard-card" onClick={() => setTab("Validations")}><strong>{stats.pendingProofs}</strong><span>Preuves en attente</span></button>
            <button className="admin-dashboard-card" onClick={() => setTab("Signalements")}><strong>{stats.openReports}</strong><span>Signalements ouverts</span></button>
            <button className="admin-dashboard-card" onClick={() => setTab("Parrainage")}><strong>{stats.referralSignups}</strong><span>Inscriptions parrainées ({stats.referralVisits} entrées)</span></button>
            <button className="admin-dashboard-card" onClick={() => setTab("Utilisateurs")}><strong>{stats.approvedProofs}</strong><span>Paiements validés</span></button>
          </div>
          <h3>Activité récente</h3>
          {!stats.recent.length ? <p className="subtext">Aucune activité pour l’instant.</p> : stats.recent.map((entry, index) => (
            <div className="proof-row" key={`${entry.at}:${index}`}><div><strong>{entry.kind}</strong><p>{entry.label}</p></div><span>{timeAgo(entry.at)}</span></div>
          ))}
          <h3>Parrainage <span>{stats.referralSignups} inscriptions · {stats.referralVisits} entrées</span></h3>
          {!tables.referrals.length
            ? <p className="subtext">Aucun lien de parrainage pour l’instant. Créez-en dans l’onglet Parrainage.</p>
            : tables.referrals.map((item) => <div className="proof-row" key={item.id}>
              <span><strong>{item.name}</strong> · /i/{item.code}</span>
              <span>{item.signups.length} inscrit{item.signups.length > 1 ? "s" : ""} · {item.visits} entrée{item.visits > 1 ? "s" : ""}</span>
            </div>)}
        </section>
      )}

      {tab === "Parrainage" && <ReferralPanel referrals={tables.referrals} run={run} busy={busy} />}

      {tab === "Validations" && (
        <section className="content-group">
          <h3>Validation des abonnements <span>{pending.length} en attente</span><button aria-label="Actualiser" onClick={() => load()} className="icon-button soft"><RefreshCw size={16} /></button></h3>
          <p className="subtext">Les captures sont analysées automatiquement dès leur envoi (nom du bénéficiaire, numéro, montant, date de moins de 30 minutes, référence unique, absence de retouche). Vous pouvez toujours valider ou refuser manuellement une preuve.</p>
          {!tables.proofs.length && <p className="subtext">Aucune preuve reçue pour l’instant.</p>}
          {tables.proofs.map((proof) => <ProofCard key={`${proof.uid}:${proof.id}`} proof={proof} run={run} busy={busy} onPreview={setPreview} />)}
        </section>
      )}

      {tab === "Utilisateurs" && <>
        <label className="field admin-search"><span>Rechercher un compte</span>
          <span className="admin-search-input"><Search size={16} /><input type="search" aria-label="Rechercher un compte" placeholder="Nom, e-mail, ville ou quartier" value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        </label>
        {!people.length && <Empty title="Aucun membre trouvé" />}
        {people.map((user) => <UserCard key={user.uid} user={user} run={run} busy={busy} />)}
      </>}

      {tab === "Contenu" && <div>
        {!media.length && <Empty title="Aucune publication" />}
        {media.map((item) => <article key={`${item.uid}:${item.kind}:${item.id}`} className="moderate-row">
          <button onClick={() => setPreview(item.url)} disabled={!item.url}><PhotoImage src={item.url} alt={item.caption || item.kind} /></button>
          <div>
            <strong>{item.ownerName} · {item.kind === "photo" ? "Photo" : "Story"}</strong>
            <p className="subtext">{item.caption || timeAgo(item.createdAt)} {item.hidden && " · Masqué"}</p>
            <div className="admin-buttons">
              <button className="button outline small" disabled={busy} onClick={() => run({ action: `toggle-${item.kind}`, uid: item.uid, id: item.id })}>{item.hidden ? "Afficher" : "Masquer"}</button>
              <button className="icon-button soft" aria-label="Supprimer la publication" disabled={busy} onClick={() => { if (window.confirm("Supprimer cette publication définitivement ?")) void run({ action: `delete-${item.kind}`, uid: item.uid, id: item.id }, "Publication supprimée"); }}><Trash2 size={16} /></button>
            </div>
          </div>
        </article>)}
      </div>}

      {tab === "Signalements" && (
        <section className="content-group">
          <h3>Signalements <span>{openReports.length} ouverts</span></h3>
          {!tables.reports.length ? <p className="subtext">Aucun signalement.</p> : tables.reports.map((report) => (
            <article key={`${report.uid}:${report.id}`} className={`admin-entry report-entry ${report.status}`}>
              <div className="proof-row">
                <div><strong>{reportReasonLabel(report.reason)}</strong><p>Contre {report.targetName} · par {report.reporterName}</p></div>
                <span className={`status-pill ${report.status === "open" ? "pending" : report.status === "reviewed" ? "approved" : "refused"}`}>{report.status === "open" ? "Ouvert" : report.status === "reviewed" ? "Traité" : "Ignoré"}</span>
              </div>
              <p className="subtext">{dateLabel(report.createdAt)}{report.details ? ` · ${report.details}` : ""}</p>
              {report.resolution && <p className="info-box">Résolution : {report.resolution}</p>}
              <div className="admin-buttons">
                {report.status === "open" && <>
                  <button className="button small primary" disabled={busy} onClick={() => run({ action: "review-report", uid: report.uid, id: report.id }, "Signalement traité")}><Check size={15} />Marquer traité</button>
                  <button className="button small outline" disabled={busy} onClick={() => run({ action: "dismiss-report", uid: report.uid, id: report.id }, "Signalement ignoré")}>Ignorer</button>
                </>}
                <button className="button small outline" disabled={busy} onClick={() => run({ action: "toggle-seed-hidden", id: report.profileId }, "Profil de démo masqué")}><EyeOff size={15} />Masquer le profil</button>
              </div>
            </article>
          ))}
        </section>
      )}

      {tab === "Démo & annonces" && (
        <section className="content-group">
          <h3>Profils de démonstration <span>{tables.seeds.length}</span></h3>
          <p className="subtext">Masquez un profil du catalogue ou mettez-le en avant dans Découvrir. Les profils Premium portent le badge bleu.</p>
          <div className="seed-admin-list">
            {tables.seeds.map((seed) => <div key={seed.id} className="seed-admin-row">
              <div><strong>{seed.name}, {seed.age}</strong><span className="subtext">{seed.gender === "female" ? "Femme" : "Homme"}{seed.premium ? " · Premium" : ""}{seed.hidden ? " · Masqué" : ""}{seed.boosted ? " · Boosté" : ""}</span></div>
              <div className="admin-buttons">
                <button className="button small outline" disabled={busy} onClick={() => run({ action: "toggle-seed-hidden", id: seed.id }, seed.hidden ? "Profil affiché" : "Profil masqué")}><EyeOff size={14} />{seed.hidden ? "Afficher" : "Masquer"}</button>
                <button className="button small outline" disabled={busy} onClick={() => run({ action: "toggle-seed-boost", id: seed.id }, seed.boosted ? "Boost retiré" : "Profil boosté")}><Rocket size={14} />{seed.boosted ? "Retirer le boost" : "Booster"}</button>
              </div>
            </div>)}
          </div>
          <h3><Megaphone size={16} /> Annonces</h3>
          <AnnouncementForm run={run} busy={busy} />
          {tables.announcements.map((item) => <div key={item.id} className="proof-row">
            <div><strong>{item.title}</strong><p>{item.body}</p><p className="subtext">{timeAgo(item.at)}</p></div>
            <button className="icon-button soft" aria-label="Supprimer l’annonce" disabled={busy} onClick={() => run({ action: "delete-announcement", id: item.id }, "Annonce supprimée")}><Trash2 size={16} /></button>
          </div>)}
        </section>
      )}

      {preview && <Dialog variant="viewer" title="Aperçu" onClose={() => setPreview("")}>
        <div className="media-viewer"><div><button aria-label="Fermer" onClick={() => setPreview("")}><X /></button></div><PhotoImage src={preview} alt="Aperçu" /></div>
      </Dialog>}
    </div>
  );
}

function ReferralPanel({ referrals, run, busy }: { referrals: ReferralLink[]; run: Run; busy: boolean }) {
  const [name, setName] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [copyError, setCopyError] = useState("");
  // Le panneau n’est rendu qu’après chargement côté client des données admin.
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const totalVisits = referrals.reduce((total, item) => total + item.visits, 0);
  const totalSignups = referrals.reduce((total, item) => total + item.signups.length, 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length < 2) return;
    void run({ action: "create-referral", name: clean }, "Lien de parrainage créé");
    setName("");
  }

  async function copy(item: ReferralLink) {
    const url = `${origin || "https://safsey.app"}/i/${item.code}`;
    setCopyError("");
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else {
        const area = document.createElement("textarea");
        area.value = url; area.style.position = "fixed"; area.style.opacity = "0";
        document.body.appendChild(area); area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        if (!ok) throw new Error("copy failed");
      }
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((current) => (current === item.id ? "" : current)), 2200);
    } catch {
      setCopyError("Copie automatique indisponible : sélectionnez le lien et copiez-le manuellement.");
    }
  }

  return (
    <section className="content-group referral-panel">
      <h3>Liens de parrainage <span>{referrals.length} lien{referrals.length > 1 ? "s" : ""} · {totalVisits} entrée{totalVisits > 1 ? "s" : ""} · {totalSignups} inscription{totalSignups > 1 ? "s" : ""}</span></h3>
      <p className="subtext">Créez un lien nominatif pour chaque personne. Chaque ouverture du lien est comptée en direct, et chaque nouvelle inscription via ce lien est attribuée au parrain.</p>
      <form className="admin-edit-form referral-form" onSubmit={submit}>
        <label className="field"><span>Nom de la personne</span>
          <input required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. : Awa Ouédraogo" />
        </label>
        <button className="button small primary" disabled={busy || name.trim().length < 2}><UserPlus size={15} />Générer le lien</button>
      </form>
      <Alert>{copyError}</Alert>
      {!referrals.length && <p className="subtext">Aucun lien de parrainage pour l’instant.</p>}
      {referrals.map((item) => {
        const url = `${origin}/i/${item.code}`;
        const copied = copiedId === item.id;
        return (
          <article className="admin-entry referral-entry" key={item.id}>
            <div className="proof-row">
              <div><strong>{item.name}</strong><p className="subtext">Créé {timeAgo(item.createdAt)}</p></div>
              <div className="referral-counters">
                <span><strong>{item.visits}</strong> entrée{item.visits > 1 ? "s" : ""}</span>
                <span><strong>{item.signups.length}</strong> inscription{item.signups.length > 1 ? "s" : ""}</span>
              </div>
            </div>
            <div className="referral-link-row">
              <code className="referral-url">{url}</code>
              <button type="button" className="button small primary" onClick={() => void copy(item)}>
                {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Lien copié" : "Copier le lien"}
              </button>
              <button type="button" className="icon-button soft" aria-label={`Supprimer le lien de ${item.name}`} disabled={busy}
                onClick={() => { if (window.confirm(`Supprimer le lien de parrainage de ${item.name} ?`)) void run({ action: "delete-referral", id: item.id }, "Lien de parrainage supprimé"); }}>
                <Trash2 size={16} />
              </button>
            </div>
            {!!item.signups.length && <details className="proof-details" open>
              <summary>Inscriptions via ce lien ({item.signups.length})</summary>
              <ul className="referral-signups">
                {item.signups.map((signup) => <li key={`${signup.uid}:${signup.at}`}>
                  <strong>{signup.name || "Nouveau membre"}</strong>{signup.email ? ` · ${signup.email}` : ""} · <span className="subtext">{timeAgo(signup.at)}</span>
                </li>)}
              </ul>
            </details>}
          </article>
        );
      })}
    </section>
  );
}

function ProofCard({ proof, run, busy, onPreview }: { proof: AdminProof; run: Run; busy: boolean; onPreview: (src: string) => void }) {
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState("");
  function refuse(event: FormEvent) {
    event.preventDefault();
    if (!note.trim()) return;
    void run({ action: "refuse-proof", uid: proof.uid, id: proof.id, note }, "Preuve refusée");
    setRefusing(false);
    setNote("");
  }
  const canApprove = proof.status !== "approved";
  const canRefuse = proof.status !== "refused";
  return (
    <article className={`admin-entry ${proof.status}`}>
      <div className="proof-row"><div><strong>{proof.userName}</strong><p>{proof.userEmail}</p></div><span className={`status-pill ${proof.status}`}>{proofLabels[proof.status]}</span></div>
      <p><strong>{proof.method} · {tierLabel(proof.tier)} · {formatMoney(proof.amount ?? priceForCountry(proof.country, proof.userGender, proof.tier), proof.currency ?? currencyOfCountry(proof.country))}</strong> · {dateLabel(proof.createdAt)}</p>
      <p className="subtext">Pays : {countryName(proof.country)} · Devise : {proof.currency ?? currencyOfCountry(proof.country)}</p>
      <p className="subtext">
        {proof.auto ? "Décision : vérification automatique" : proof.reviewedAt ? "Décision : validation manuelle" : "Décision : en attente de vérification"}
        {proof.reference ? ` · Référence : ${proof.reference}` : " · Référence non lue"}
      </p>
      {proof.reviewNote && <p className={proof.status === "refused" ? "proof-reason" : "subtext"}>{proof.status === "refused" ? "Motif : " : "Analyse : "}{proof.reviewNote}</p>}
      {!!proof.checks?.length && <details className="proof-details">
        <summary>Contrôles automatiques ({proof.checks.filter((item) => item.ok === true).length}/{proof.checks.length} réussis)</summary>
        <ul className="proof-checks">
          {proof.checks.map((item, index) => <li key={`${item.label}:${index}`} className={item.ok === true ? "ok" : item.ok === false ? "ko" : "unknown"}>
            <span aria-hidden="true">{item.ok === true ? "✓" : item.ok === false ? "✗" : "?"}</span>
            <span><strong>{item.label}</strong>{item.detail ? ` — ${item.detail}` : ""}</span>
          </li>)}
        </ul>
      </details>}
      {proof.capture && <button type="button" className="admin-capture" onClick={() => onPreview(proof.capture)}><PhotoImage src={proof.capture} alt="Voir la capture de dépôt" /></button>}
      <div className="admin-buttons">
        {canApprove && <button className="button small primary" disabled={busy} onClick={() => {
          if (proof.status === "refused" && !window.confirm("Cette preuve a été refusée automatiquement. La valider manuellement et activer l’abonnement ?")) return;
          void run({ action: "approve-proof", uid: proof.uid, id: proof.id }, "Paiement validé manuellement, formule activée");
        }}><Check size={16} />{proof.status === "refused" ? "Valider manuellement" : "Accepter"}</button>}
        {canRefuse && <button className="button small outline" disabled={busy} onClick={() => setRefusing(true)}>Refuser</button>}
        <button className="icon-button soft" aria-label="Supprimer la preuve" disabled={busy} onClick={() => { if (window.confirm("Supprimer cette preuve définitivement ?")) void run({ action: "delete-proof", uid: proof.uid, id: proof.id }, "Preuve supprimée"); }}><Trash2 size={16} /></button>
      </div>
      {refusing && <Dialog title="Refuser la preuve" onClose={() => setRefusing(false)}>
        <form className="form-stack" onSubmit={refuse}>
          <p className="subtext">Indiquez le motif du refus. Il sera visible par {proof.userName} dans son historique d’abonnement.</p>
          <label className="field"><span>Motif du refus</span><textarea rows={3} maxLength={300} required autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : montant non reçu, référence introuvable…" /></label>
          <button className="button primary full" disabled={busy || !note.trim()}>Refuser la preuve</button>
          <button type="button" className="link-text" onClick={() => setRefusing(false)}>Annuler</button>
        </form>
      </Dialog>}
    </article>
  );
}

function UserCard({ user, run, busy }: { user: AdminUser; run: Run; busy: boolean }) {
  const [tier, setTier] = useState<PlanTier>("premium");
  const [days, setDays] = useState("30");
  const [modDays, setModDays] = useState("7");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: user.name, age: String(user.age), country: normalizeCountry(user.country), city: user.city, quartier: user.quartier });
  const status = user.banned ? "Compte banni" : user.restricted ? "Compte restreint" : planStatus(user) === "active" ? `${tierLabel(user.planTier)} actif` : { trial: "Essai découverte", expired: "Expiré", active: "Abonné", locked: "Abonnement requis" }[planStatus(user)];
  const badgeLabel = user.badge === "on" ? "Badge forcé" : user.badge === "off" ? "Badge retiré" : "Badge automatique";
  const nextBadge = user.badge === "auto" ? "on" : user.badge === "on" ? "off" : "auto";
  function saveProfile(event: FormEvent) {
    event.preventDefault();
    void run({ action: "update-user", uid: user.uid, name: form.name, age: Number(form.age), country: form.country, city: form.city, quartier: form.quartier }, "Profil mis à jour");
    setEditing(false);
  }
  return (
    <article className="admin-entry">
      <div className="account-overview">
        <Avatar src={user.avatar} name={user.name} size={46} />
        <div><strong>{user.name}, {user.age}{user.premium && <BadgeCheck size={16} className="premium-badge" fill="#1d9bf0" stroke="#fff" />}</strong><span>{user.email} · {user.quartier || user.city} · {countryName(user.country)}</span></div>
      </div>
      <p className="subtext">{status}{user.restricted ? ` (${user.restrictedScope === "messages" ? "messages" : user.restrictedScope === "discover" ? "découverte" : "tout"})` : ""} · {user.planExpiresAt ? dateLabel(user.planExpiresAt) : "sans échéance"} · {badgeLabel} · Tarif {formatMoney(priceForCountry(user.country, user.gender, user.planTier), currencyOfCountry(user.country))}</p>
      <div className="admin-user-grid">
        <div className="admin-control">
          <span className="eyebrow">Offrir un abonnement</span>
          <div className="admin-inline">
            <select aria-label="Formule offerte" value={tier} onChange={(e) => setTier(e.target.value as PlanTier)}>
              <option value="standard">Standard</option><option value="premium">Premium</option>
            </select>
            <input aria-label="Durée en jours (0 = illimité)" type="number" min={0} max={3650} value={days} onChange={(e) => setDays(e.target.value)} title="0 = illimité" />
            <button className="button small primary" disabled={busy} onClick={() => run({ action: "activate", uid: user.uid, tier, days: Number(days) || 0 }, "Abonnement offert")}>Activer</button>
          </div>
          <span className="subtext fine">0 jour = accès illimité offert par l’administration.</span>
        </div>
        <div className="admin-control">
          <span className="eyebrow">Modération temporaire</span>
          <div className="admin-inline">
            <input aria-label="Durée de la restriction en jours (0 = définitive)" type="number" min={0} max={3650} value={modDays} onChange={(e) => setModDays(e.target.value)} title="0 = définitive" />
            <button className="button small outline" disabled={busy} onClick={() => run({ action: "moderate", uid: user.uid, days: Number(modDays) || 0 }, "Restriction appliquée")}>Restreindre</button>
            {user.restricted && <button className="button small outline" disabled={busy} onClick={() => run({ action: "unrestrict", uid: user.uid }, "Restriction levée")}>Lever</button>}
          </div>
          <span className="subtext fine">0 jour = restriction définitive. Toutes les interactions sont bloquées jusqu’à l’échéance.</span>
        </div>
      </div>
      <div className="admin-buttons">
        <button className="button small outline" disabled={busy} onClick={() => run({ action: "set-badge", uid: user.uid, badge: nextBadge }, `Badge : ${nextBadge === "on" ? "forcé" : nextBadge === "off" ? "retiré" : "automatique"}`)}><BadgeCheck size={15} />{badgeLabel}</button>
        <button className="button small outline" disabled={busy} onClick={() => setEditing((value) => !value)}><Pencil size={15} />Modifier</button>
        <button className="button small outline" disabled={busy} onClick={() => run({ action: user.banned ? "unban" : "ban", uid: user.uid }, user.banned ? "Compte débanni" : "Compte banni")}><Ban size={15} />{user.banned ? "Débannir" : "Bannir"}</button>
        <button className="button small outline" disabled={busy} onClick={() => run({ action: "reset", uid: user.uid }, "Compte réinitialisé")}><RotateCcw size={15} />Réinitialiser</button>
        <button className="icon-button soft" aria-label="Supprimer l’utilisateur" disabled={busy} onClick={() => { if (window.confirm(`Supprimer ${user.name} et toutes ses données locales ?`)) void run({ action: "delete-user", uid: user.uid }, "Utilisateur supprimé"); }}><Trash2 size={16} /></button>
      </div>
      {editing && <form className="admin-edit-form" onSubmit={saveProfile}>
        <label className="field"><span>Nom</span><input required minLength={2} maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="field"><span>Âge</span><input required type="number" min={18} max={80} value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} /></label>
        <label className="field"><span>Pays</span>
          <select required value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
            {COUNTRY_GROUPS.map((group) => (
              <optgroup key={group.id} label={group.label}>
                {group.countries.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="field"><span>Ville</span><input required minLength={2} maxLength={60} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
        <label className="field"><span>Quartier</span><input required minLength={2} maxLength={60} value={form.quartier} onChange={(e) => setForm({ ...form, quartier: e.target.value })} /></label>
        <button className="button small primary" disabled={busy}><Save size={15} />Enregistrer</button>
      </form>}
    </article>
  );
}

function AnnouncementForm({ run, busy }: { run: Run; busy: boolean }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || !body.trim()) return;
    void run({ action: "add-announcement", title, body }, "Annonce publiée");
    setTitle("");
    setBody("");
  }
  return (
    <form className="admin-edit-form announcement-form" onSubmit={submit}>
      <label className="field"><span>Titre</span><input required minLength={2} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. : Nouveaux profils Premium" /></label>
      <label className="field"><span>Message</span><textarea required minLength={2} maxLength={500} rows={2} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <button className="button small primary" disabled={busy}><Megaphone size={15} />Publier</button>
    </form>
  );
}
