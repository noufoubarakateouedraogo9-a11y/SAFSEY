"use client";

import { useState } from "react";
import { Check, Copy, Paperclip, ShieldCheck, Sparkles, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Dialog from "@/components/Dialog";
import { PhotoImage } from "@/components/PhotoImage";
import { Alert } from "@/components/ui";
import { api, dateLabel, errorMessage, fileToDataUrl, post, timeAgo } from "@/lib/client";
import {
  DEPOSIT_BENEFICIARY, DEPOSIT_NUMBER, FREE_DAYS_PER_MONTH, PAID_PERIOD_DAYS, PLAN_DAYS, TIER_LABELS,
  tierLabel, type PlanTier,
} from "@/lib/plan";
import {
  CURRENCIES, countryByCode, formatMoney, formatNumber, methodHint, normalizeCountry,
  paymentMethodsForCountry, priceForCountry, upgradePriceForCountry, type PaymentMethod,
} from "@/lib/countries";
import { verifyPaymentImage, type AutoProofAnalysis } from "@/lib/proofCheck";
import type { PaymentProof } from "@/lib/types";
import { useResource } from "@/lib/useResource";

export const proofLabels: Record<string, string> = { pending: "En attente de validation", refused: "Refusé", approved: "Validé" };

const FEATURES: Record<PlanTier, string[]> = {
  standard: [
    "Liker les profils et écrire",
    "Demande d’amitié et statut « Vous êtes amis »",
    "Partager un profil à vos amis",
    "Publier photos et stories",
  ],
  premium: [
    "Tout l’abonnement Standard inclus",
    "Badge bleu officiel sur votre profil",
    "Messages éphémères : 24 h, 48 h, 72 h jusqu’à 90 jours",
    "Liste des visiteurs de votre profil",
    "J’aime reçus : qui aime votre profil et vos photos",
    "Nombre de partages de votre profil",
    "Boost de profil : mis en avant 24 h",
    "Messages prioritaires et accusés « Vu »",
    "Brise-glaces rapides et mode discret",
    "Voir ce que recherchent les autres : Relation sérieuse, Mariage, Pour une nuit, Amitié",
  ],
};

export function SubscribePanel() {
  const { me, status, billingError, refreshMe } = useApp();
  const { data, refresh, error: loadError } = useResource<{ proofs: PaymentProof[] }>("/api/subscription/proofs", 20_000);
  const [tier, setTier] = useState<PlanTier>("standard");
  const [method, setMethod] = useState<PaymentMethod>("Orange Money");
  const [capture, setCapture] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<AutoProofAnalysis | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  if (!me) return null;
  const active = status === "active";
  const trial = status === "trial";
  const locked = status === "locked";
  const currentTier = me.planTier;
  const country = normalizeCountry(me.country);
  const countryInfo = countryByCode(country);
  const currency = countryInfo.currency;
  const currencyInfo = CURRENCIES[currency];
  const methods = paymentMethodsForCountry(country);
  const activeMethod: PaymentMethod = methods.includes(method) ? method : methods[0];
  const price = priceForCountry(country, me.gender, tier);
  const priceLabel = formatMoney(price, currency);
  const upgrading = active && currentTier === "standard" && tier === "premium";
  const keeping = active && currentTier === tier;

  function chooseTier(next: PlanTier) {
    if (busy) return;
    setTier(next);
    setResult(null);
    setNotice("");
    setError("");
  }

  async function attach(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setResult(null);
    setCapture("");
    try {
      setChecking(true);
      const image = await fileToDataUrl(file, 1600);
      setCapture(image);
      const { references } = await api<{ references: string[] }>("/api/subscription/references");
      // Vérification automatique prioritaire : l’image est analysée dès son envoi
      // avec le montant converti dans la devise du pays (XOF, XAF ou GNF).
      const auto = await verifyPaymentImage(image, { amount: price, currency, usedReferences: references });
      setChecking(false);
      setResult(auto);
      const saved = await post<{ status: string; verification: string }>("/api/subscription/proofs", {
        method: activeMethod, tier, capture: image, auto,
      });
      if (saved.status === "approved") {
        setNotice(`Preuve validée automatiquement (${TIER_LABELS[tier]}, ${priceLabel}). Votre abonnement est actif.`);
        await refreshMe();
      } else if (saved.status === "refused") {
        setNotice(`Preuve refusée automatiquement : ${saved.verification}`);
      } else {
        setNotice("Analyse automatique incertaine : votre preuve est en attente de vérification manuelle par l’administration.");
      }
      refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setChecking(false);
      setBusy(false);
    }
  }

  return (
    <div className="billing">
      {billingError && <Alert>{billingError}</Alert>}
      <p className="subtext">
        {active ? `Abonnement ${tierLabel(currentTier)} actif jusqu’au ${dateLabel(me.planExpiresAt)} (${me.planTier === "premium" ? "badge bleu et fonctions Premium inclus" : "toutes les interactions incluses"}).` :
          trial ? `Essai découverte en cours jusqu’au ${dateLabel(me.planExpiresAt)} : parcourez librement les profils. Activez un abonnement pour liker, écrire, ajouter en ami et partager.` :
          locked ? "Activez un abonnement pour débloquer les interactions : liker, écrire, demande d’amitié, partage et publication." :
          `Abonnement expiré le ${dateLabel(me.planExpiresAt)}. Renouvelez pour retrouver les interactions.`}
      </p>
      <p className="subtext fine">
        Pays : <strong>{countryInfo.name}</strong> · Devise : <strong>{currencyInfo.name}</strong> ({currency}). Les tarifs sont convertis automatiquement selon votre pays.
      </p>
      <div className="tier-grid" role="radiogroup" aria-label="Choisir une formule">
        {(["standard", "premium"] as const).map((key) => (
          <button key={key} type="button" role="radio" aria-checked={tier === key} disabled={busy} className={`tier-card ${tier === key ? "selected" : ""}`} onClick={() => chooseTier(key)}>
            <span className="tier-head">
              <strong>{TIER_LABELS[key]} {key === "premium" && <Sparkles size={16} />}</strong>
              {active && currentTier === key && <em className="tier-current">Formule actuelle</em>}
            </span>
            <span className="tier-price">{formatNumber(priceForCountry(country, me.gender, key))} <small>{currencyInfo.label} / mois</small></span>
            <ul>
              {FEATURES[key].map((line) => <li key={line}><Check size={14} />{line}</li>)}
            </ul>
            {key === "premium" && <span className="tier-note">Soit +{formatMoney(upgradePriceForCountry(country, me.gender), currency)} par rapport à Standard</span>}
          </button>
        ))}
      </div>
      <div className="price-tag">{formatNumber(price)} <span>{currencyInfo.label} / mois · {TIER_LABELS[tier]}</span></div>
      <p className="subtext fine">Chaque mois payé crédite {PAID_PERIOD_DAYS} jours ({PLAN_DAYS} jours payés + {FREE_DAYS_PER_MONTH} jours offerts). Aucun prélèvement automatique.</p>
      <div className="transfer">
        <div>
          <span className="eyebrow">Bénéficiaire</span><strong>{DEPOSIT_BENEFICIARY}</strong>
          <span className="eyebrow">Numéro de dépôt ({currencyInfo.label})</span><strong>{DEPOSIT_NUMBER}</strong>
        </div>
        <button type="button" className="icon-button" aria-label="Copier le numéro de dépôt" onClick={async () => {
          try { await navigator.clipboard.writeText(DEPOSIT_NUMBER.replaceAll(" ", "")); setCopied(true); }
          catch { setError("Copie indisponible. Sélectionnez le numéro de dépôt."); }
        }}>{copied ? <Check size={19} /> : <Copy size={19} />}</button>
      </div>
      <div className="form-stack">
        <div className="segments" role="group" aria-label="Moyen de paiement">
          {methods.map((m) => <button key={m} type="button" disabled={busy} onClick={() => setMethod(m)} aria-pressed={activeMethod === m}>{m}</button>)}
        </div>
        <p className="subtext fine">{methodHint(activeMethod, country)}</p>
        <p className="subtext fine">
          Après votre dépôt de {priceLabel} ({TIER_LABELS[tier]}) via {activeMethod}, envoyez une capture d’écran ou une photo du message de paiement.
          Le bénéficiaire « {DEPOSIT_BENEFICIARY} », le numéro {DEPOSIT_NUMBER}, la devise ({currencyInfo.label}), le montant de {priceLabel}, la date et l’heure doivent être clairement lisibles. La preuve doit dater de moins de 30 minutes et chaque capture ne peut servir qu’une seule fois. L’analyse est automatique dès l’envoi.
        </p>
        {capture ? <div className="capture-preview">
          <PhotoImage src={capture} alt="Aperçu de la capture de paiement" />
          {!busy && <button type="button" className="icon-button soft" aria-label="Retirer la capture" onClick={() => setCapture("")}><X size={17} /></button>}
        </div> : <label className={`file-picker capture-picker ${busy ? "is-busy" : ""}`}>
          <Paperclip size={17} /> {checking ? "Analyse de l’image…" : busy ? "Vérification en cours…" : "Envoyer une capture / photo"}
          <input type="file" accept="image/*" disabled={busy} onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void attach(file);
          }} />
        </label>}
        {checking && <p role="status" className="subtext"><ShieldCheck size={15} /> Vérification automatique de la capture en cours…</p>}
        {result && <div className="info-box auto-proof-result" role="status">
          <strong>
            {result.status === "approved" ? "Validation automatique" : result.status === "refused" ? "Refus automatique" : "Vérification manuelle requise"}
          </strong>
          <p className="subtext">{result.verification}</p>
          <ul className="proof-checks">
            {result.checks.map((item, index) => <li key={`${item.label}:${index}`} className={item.ok === true ? "ok" : item.ok === false ? "ko" : "unknown"}>
              <span aria-hidden="true">{item.ok === true ? "✓" : item.ok === false ? "✗" : "?"}</span>
              <span><strong>{item.label}</strong>{item.detail ? ` — ${item.detail}` : ""}</span>
            </li>)}
          </ul>
          {result.status !== "approved" && <button type="button" className="link-text" disabled={busy} onClick={() => { setResult(null); setNotice(""); }}>Envoyer une autre capture</button>}
        </div>}
        <Alert>{error}</Alert>
        {notice && <p role="status" className="subtext">{notice}</p>}
      </div>
      <Alert>{loadError}</Alert>
      {!!data?.proofs.length && <section className="content-group">
        <h3>Mes preuves</h3>
        {data.proofs.map((p) => <div className="proof-row" key={p.id}>
          <div>
            <strong>{p.method} · {tierLabel(p.tier)} · {formatMoney(p.amount ?? priceForCountry(p.country ?? country, me.gender, p.tier), p.currency ?? currency)}</strong>
            <p>{timeAgo(p.createdAt)} · {p.auto ? "Analyse automatique" : "Vérification manuelle"}</p>
            {p.status === "refused" && p.reviewNote && <p className="proof-reason">Motif du refus : {p.reviewNote}</p>}
          </div>
          <span className={`status-pill ${p.status}`}>{proofLabels[p.status]}</span>
        </div>)}
      </section>}
      {active && <p className="subtext fine">Astuce : après validation d’un paiement, votre abonnement est mis à jour automatiquement.</p>}
    </div>
  );
}

export default function SubscribeDialog({ open, onClose }: { open: boolean; onClose: () => void; meId?: number; gender?: string }) {
  return open ? <Dialog title="Abonnement" onClose={onClose}><SubscribePanel /></Dialog> : null;
}
