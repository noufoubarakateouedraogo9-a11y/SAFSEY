"use client";

import { useState, type FormEvent } from "react";
import { Check, ShieldAlert } from "lucide-react";
import Dialog from "@/components/Dialog";
import { Alert, BlackButton, Field } from "@/components/ui";
import { errorMessage, post } from "@/lib/client";
import { REPORT_REASONS } from "@/lib/reports";
import type { ReportReason } from "@/lib/types";

/**
 * Signalement d’un profil ou d’une discussion : motif obligatoire, précision
 * libre, confirmation visuelle. Le blocage reste une action distincte.
 */
export default function ReportDialog({ profileId, name, onClose }: { profileId: number; name: string; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason>("scam");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await post("/api/reports", { profileId, reason, details });
      setSent(true);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  if (sent) {
    return (
      <Dialog title="Signalement envoyé" onClose={onClose}>
        <div className="form-stack report-confirm" role="status">
          <span className="report-confirm-icon"><Check size={26} /></span>
          <p><strong>Merci.</strong> Votre signalement concernant {name} a bien été transmis à l’administration. Elle l’examinera et pourra masquer le profil ou prendre une mesure.</p>
          <BlackButton onClick={onClose}>Fermer</BlackButton>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={`Signaler ${name}`} onClose={onClose}>
      <form className="form-stack" onSubmit={submit}>
        <p className="subtext"><ShieldAlert size={16} className="inline-icon" /> Choisissez le motif qui correspond à la situation.</p>
        <fieldset className="report-reasons">
          <legend className="sr-only">Motif du signalement</legend>
          {REPORT_REASONS.map((item) => (
            <label key={item.value} className={`report-choice ${reason === item.value ? "selected" : ""}`}>
              <input type="radio" name="reason" value={item.value} checked={reason === item.value} onChange={() => setReason(item.value)} />
              <span>{item.label}</span>
            </label>
          ))}
        </fieldset>
        <Field label={reason === "other" ? "Précisez le motif" : "Précision (facultatif)"}>
          <textarea rows={3} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Décrivez brièvement ce qui s’est passé" />
        </Field>
        <Alert>{error}</Alert>
        <BlackButton disabled={busy}>{busy ? "Envoi…" : "Envoyer le signalement"}</BlackButton>
        <button type="button" className="link-text" onClick={onClose}>Annuler</button>
      </form>
    </Dialog>
  );
}
