import type { ReportReason } from "@/lib/types";

/** Motifs proposés sur chaque profil et dans chaque discussion. */
export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "scam", label: "Signaler un code / tentative d’arnaque" },
  { value: "fake", label: "Faux profil / usurpation" },
  { value: "behavior", label: "Comportement inapproprié" },
  { value: "spam", label: "Spam / harcèlement" },
  { value: "other", label: "Autre" },
];

export function reportReasonLabel(reason: string) {
  return REPORT_REASONS.find((item) => item.value === reason)?.label ?? "Autre";
}
