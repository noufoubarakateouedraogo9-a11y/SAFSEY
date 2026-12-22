"use client";

import { CURRENCIES, currencyMatch, formatMoney, type CurrencyCode } from "@/lib/countries";
import { DEPOSIT_BENEFICIARY, DEPOSIT_NUMBER } from "@/lib/plan";
import type { ProofCheck } from "@/lib/types";

/**
 * Vérification automatique prioritaire des preuves d’abonnement.
 *
 * L’image est analysée dans le navigateur dès son envoi (sans attendre l’admin) :
 *  - intégrité et qualité minimale de l’image ;
 *  - OCR (Tesseract chargé à la demande) pour lire le justificatif ;
 *  - nom du bénéficiaire « Noufou Barakate Ouédraogo » (casse, accents et ordre tolérés) ;
 *  - numéro de dépôt enregistré (65 88 28 44) ;
 *  - montant exact de la formule converti dans la devise du pays (XOF, XAF ou GNF)
 *    et présence de la devise attendue ;
 *  - date + heure visibles et preuve de moins de 30 minutes ;
 *  - référence de transaction présente et jamais utilisée (l’anti-doublon par
 *    empreinte de capture est contrôlé en complément dans localStore.createProof) ;
 *  - heuristique de retouche (analyse d’erreur de recompression JPEG / ELA).
 *
 * Une preuve n’est validée automatiquement que si TOUS les contrôles sont
 * explicitement réussis. Une anomalie claire entraîne un refus automatique.
 * En cas de doute (OCR indisponible, confiance faible, devise ou montant non
 * lisibles, retouche suspectée), la preuve part en vérification manuelle.
 */

const BENEFICIARY_TOKENS = DEPOSIT_BENEFICIARY.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .split(/\s+/)
  .filter(Boolean);
const DEPOSIT_DIGITS = DEPOSIT_NUMBER.replace(/\D/g, "");
const OCR_SCRIPT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";
const MAX_PROOF_AGE_MS = 30 * 60_000;

export type AutoProofAnalysis = {
  status: "approved" | "pending" | "refused";
  reason: string;
  verification: string;
  reference: string;
  amount: number;
  currency: CurrencyCode;
  when: string | null;
  confidence: number;
  createdAt: string;
  nameOk: boolean | null;
  numberOk: boolean | null;
  amountOk: boolean | null;
  currencyOk: boolean | null;
  dateOk: boolean | null;
  referenceOk: boolean | null;
  integrityOk: boolean | null;
  suspicious: boolean;
  checks: ProofCheck[];
};

type OcrWorker = {
  recognize: (image: string) => Promise<{ data?: { text?: string; confidence?: number } }>;
  terminate: () => Promise<unknown>;
};
type TesseractGlobal = {
  createWorker: (lang: string, oem?: number, options?: Record<string, unknown>) => Promise<OcrWorker>;
};

const normalizeText = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image illisible."));
    image.src = src;
  });
}

function drawToCanvas(image: HTMLImageElement, maxSize: number) {
  const ratio = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Lecture de l’image impossible.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

/** Estimation d’éventuelles retouches : les zones modifiées réagissent différemment à une recompression JPEG. */
async function retouchScore(image: HTMLImageElement): Promise<{ suspicious: boolean; ratio: number }> {
  try {
    const first = drawToCanvas(image, 700);
    const source = first.ctx.getImageData(0, 0, first.canvas.width, first.canvas.height).data;
    const recompressed = await loadImage(first.canvas.toDataURL("image/jpeg", 0.9));
    const second = drawToCanvas(recompressed, 700);
    const target = second.ctx.getImageData(0, 0, second.canvas.width, second.canvas.height).data;
    const width = Math.min(first.canvas.width, second.canvas.width);
    const height = Math.min(first.canvas.height, second.canvas.height);
    const block = 8;
    const diffs: number[] = [];
    for (let y = 0; y + block <= height; y += block) {
      for (let x = 0; x + block <= width; x += block) {
        let sum = 0, count = 0;
        for (let dy = 0; dy < block; dy += 2) {
          for (let dx = 0; dx < block; dx += 2) {
            const fx = x + dx, fy = y + dy;
            const i1 = (fy * first.canvas.width + fx) * 4;
            const i2 = (fy * second.canvas.width + fx) * 4;
            sum += (Math.abs(source[i1] - target[i2]) + Math.abs(source[i1 + 1] - target[i2 + 1]) + Math.abs(source[i1 + 2] - target[i2 + 2])) / 3;
            count++;
          }
        }
        diffs.push(sum / Math.max(1, count));
      }
    }
    if (!diffs.length) return { suspicious: false, ratio: 0 };
    const mean = diffs.reduce((total, value) => total + value, 0) / diffs.length;
    const variance = diffs.reduce((total, value) => total + (value - mean) ** 2, 0) / diffs.length;
    const std = Math.sqrt(variance);
    const threshold = Math.max(14, mean + 4 * std);
    const outliers = diffs.filter((value) => value > threshold).length;
    const ratio = outliers / diffs.length;
    return { suspicious: ratio > 0.06, ratio };
  } catch {
    return { suspicious: false, ratio: 0 };
  }
}

let ocrScriptPromise: Promise<TesseractGlobal> | null = null;
function loadTesseract(): Promise<TesseractGlobal> {
  const existing = (window as unknown as { Tesseract?: TesseractGlobal }).Tesseract;
  if (existing) return Promise.resolve(existing);
  if (ocrScriptPromise) return ocrScriptPromise;
  ocrScriptPromise = new Promise<TesseractGlobal>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = OCR_SCRIPT_URL;
    script.async = true;
    script.dataset.safseyOcr = "1";
    script.onload = () => {
      const api = (window as unknown as { Tesseract?: TesseractGlobal }).Tesseract;
      if (api) resolve(api);
      else { ocrScriptPromise = null; reject(new Error("OCR indisponible.")); }
    };
    script.onerror = () => { ocrScriptPromise = null; reject(new Error("OCR indisponible.")); };
    document.head.appendChild(script);
  });
  return ocrScriptPromise;
}

async function recognizeText(dataUrl: string): Promise<{ ok: boolean; text: string; confidence: number }> {
  try {
    const Tesseract = await loadTesseract();
    const worker = await Tesseract.createWorker("eng", 1, { logger: () => {}, errorHandler: () => {} });
    try {
      const result = await worker.recognize(dataUrl);
      return {
        ok: true,
        text: String(result.data?.text || ""),
        confidence: Number(result.data?.confidence) || 0,
      };
    } finally {
      try { await worker.terminate(); } catch { /* rien */ }
    }
  } catch {
    return { ok: false, text: "", confidence: 0 };
  }
}

/**
 * Vérifie que le montant exact figure sur la capture, quels que soient les
 * séparateurs de milliers lus par l’OCR (15 000, 15.000, 15,000, 15000…).
 * Les chiffres ne doivent pas être collés à un autre chiffre (7500 ≠ 75000).
 */
export function amountMatches(text: string, amount: number): boolean {
  const pattern = String(amount).split("").map((digit) => digit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s.,\\u00a0\\u202f]*");
  return new RegExp(`(^|[^0-9])${pattern}([^0-9]|$)`).test(text);
}

function extractReference(text: string): string {
  const upper = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const banned = new Set([
    "TRANSACTION", "ORANGE", "MONEY", "WAVE", "FCFA", "FCFA.", "GNF", "XOF", "XAF", "MOBILE", "LOCAL",
    "TRANSFERT", "PAIEMENT", "MONTANT", "MONTANTS", "REFERENCE", "RECU", "DETAILS", "BENIN", "BURKINA",
    "GUINEE", "CAMEROUN", "SENEGAL", "MALI", "NIGER", "TOGO", "TRANSACTIONID",
  ]);
  const labelRe = /(?:REFERENCE|REF\.?|ID\s*(?:DE\s*)?TRANSACTION|TRANSACTION\s*(?:ID|N[°O]?)|N[°O]\s*(?:DE\s*)?TRANSACTION)[^A-Z0-9]{0,15}([A-Z0-9][A-Z0-9._-]{4,})/g;
  for (const match of upper.matchAll(labelRe)) {
    const token = match[1].replace(/[^A-Z0-9-]/g, "");
    if (token.length < 5 || banned.has(token)) continue;
    if (!/[A-Z]/.test(token) || !/\d/.test(token)) continue;
    if (/^\d{1,4}[-/.]?\d{1,2}[-/.]?\d{2,4}$/.test(token)) continue;
    return token.slice(0, 64);
  }
  for (const match of upper.matchAll(/\b[A-Z0-9][A-Z0-9._-]{7,}\b/g)) {
    const token = match[0].replace(/[._-]+$/g, "");
    if (banned.has(token) || token.length < 8) continue;
    if (!/[A-Z]/.test(token) || !/\d/.test(token)) continue;
    if (token.replace(/\D/g, "").includes(DEPOSIT_DIGITS)) continue;
    if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(token)) continue;
    if (/^\d{1,2}[:H]\d{2}/.test(token)) continue;
    return token.slice(0, 64);
  }
  return "";
}

const MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};

function extractDateCandidates(text: string): number[] {
  const lower = normalizeText(text);
  const candidates: number[] = [];
  const times: { index: number; hour: number; minute: number }[] = [];
  for (const match of lower.matchAll(/(\d{1,2})\s*[:h]\s*(\d{2})/g)) {
    const hour = Number(match[1]), minute = Number(match[2]);
    if (hour <= 23 && minute <= 59) times.push({ index: match.index ?? 0, hour, minute });
  }
  const nearestTime = (start: number, end: number) => {
    const local = times.find((time) => time.index >= start - 12 && time.index <= end + 24);
    if (local) return local;
    if (!times.length) return null;
    return times.reduce((best, time) => Math.abs(time.index - start) < Math.abs(best.index - start) ? time : best);
  };
  const push = (year: number, month: number, day: number, hour: number, minute: number) => {
    if (year < 100) year += 2000;
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return;
    const date = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return;
    candidates.push(date.getTime());
  };
  // Formats JJ/MM/AAAA, JJ-MM-AA, JJ.MM.AAAA
  for (const match of lower.matchAll(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/g)) {
    const start = match.index ?? 0;
    const time = nearestTime(start, start + match[0].length);
    if (!time) continue;
    push(Number(match[3]), Number(match[2]), Number(match[1]), time.hour, time.minute);
  }
  // Format ISO AAAA-MM-JJ
  for (const match of lower.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g)) {
    const start = match.index ?? 0;
    const time = nearestTime(start, start + match[0].length);
    if (!time) continue;
    push(Number(match[1]), Number(match[2]), Number(match[3]), time.hour, time.minute);
  }
  // Format texte « 17 décembre 2026 »
  for (const match of lower.matchAll(/(\d{1,2})\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+(\d{4})/g)) {
    const start = match.index ?? 0;
    const time = nearestTime(start, start + match[0].length);
    if (!time) continue;
    push(Number(match[3]), MONTHS[match[2]] || 0, Number(match[1]), time.hour, time.minute);
  }
  // « Aujourd’hui à 10:30 » / « Hier à 10:30 »
  const today = new Date();
  const relative = (offsetDays: number) => {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offsetDays);
    return day;
  };
  const addRelative = (pattern: RegExp, offsetDays: number) => {
    for (const match of lower.matchAll(pattern)) {
      const start = match.index ?? 0;
      const time = nearestTime(start, start + match[0].length);
      if (!time) continue;
      const day = relative(offsetDays);
      push(day.getFullYear(), day.getMonth() + 1, day.getDate(), time.hour, time.minute);
    }
  };
  addRelative(/aujourd[\s']?hui/g, 0);
  addRelative(/today/g, 0);
  addRelative(/hier/g, -1);
  addRelative(/yesterday/g, -1);
  return candidates;
}

export async function verifyPaymentImage(
  dataUrl: string,
  options: { amount: number; currency?: CurrencyCode; usedReferences: string[]; now?: number },
): Promise<AutoProofAnalysis> {
  const nowMs = options.now ?? Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const currency: CurrencyCode = options.currency ?? "XOF";
  const checks: ProofCheck[] = [];
  const result: AutoProofAnalysis = {
    status: "pending", reason: "", verification: "", reference: "", amount: options.amount, currency, when: null,
    confidence: 0, createdAt,
    nameOk: null, numberOk: null, amountOk: null, currencyOk: null, dateOk: null, referenceOk: null, integrityOk: null,
    suspicious: false, checks,
  };
  const refuse = (reason: string) => {
    result.status = "refused";
    result.reason = reason;
    result.verification = reason;
    return result;
  };
  const pend = (reason: string) => {
    result.status = "pending";
    result.reason = reason;
    result.verification = reason;
    return result;
  };

  let image: HTMLImageElement;
  try {
    image = await loadImage(dataUrl);
  } catch {
    result.integrityOk = false;
    checks.push({ label: "Intégrité de l’image", ok: false, detail: "Image illisible." });
    return refuse("Image illisible : renvoyez une capture d’écran ou une photo nette.");
  }

  // 1. Intégrité de base
  const width = image.naturalWidth, height = image.naturalHeight;
  const integrityOk = width >= 240 && height >= 240 && width <= 12000 && height <= 12000;
  result.integrityOk = integrityOk;
  checks.push({
    label: "Intégrité de l’image", ok: integrityOk,
    detail: integrityOk ? `${width} × ${height} px` : `Dimensions insuffisantes (${width} × ${height} px).`,
  });
  if (!integrityOk) return refuse("Image trop petite ou invalide : envoyez une capture d’écran complète et lisible.");

  // 2. Détection de retouche (heuristique)
  const retouch = await retouchScore(image);
  result.suspicious = retouch.suspicious;
  checks.push({
    label: "Absence de retouche", ok: retouch.suspicious ? null : true,
    detail: retouch.suspicious
      ? "Anomalie visuelle détectée (zones possiblement retouchées) : contrôle manuel requis."
      : "Aucune incohérence visuelle notable.",
  });

  // 3. OCR
  const ocr = await recognizeText(dataUrl);
  result.confidence = ocr.confidence;
  if (!ocr.ok) {
    checks.push({ label: "Lecture du justificatif", ok: null, detail: "Analyse OCR indisponible sur cet appareil." });
    return pend("Analyse automatique indisponible : votre preuve sera vérifiée manuellement.");
  }
  const text = ocr.text || "";
  const letters = normalizeText(text).replace(/[^a-z]/g, "");
  const digits = text.replace(/\D/g, "");

  // 4. Bénéficiaire
  const nameOk = BENEFICIARY_TOKENS.every((token) => letters.includes(token));
  result.nameOk = nameOk;
  checks.push({
    label: `Nom du bénéficiaire (${DEPOSIT_BENEFICIARY})`, ok: nameOk,
    detail: nameOk ? "Nom reconnu." : "Nom du bénéficiaire absent ou illisible.",
  });

  // 5. Numéro de dépôt enregistré
  const numberOk = digits.includes(DEPOSIT_DIGITS);
  result.numberOk = numberOk;
  checks.push({
    label: `Numéro de dépôt (${DEPOSIT_NUMBER})`, ok: numberOk,
    detail: numberOk ? "Numéro reconnu." : "Le numéro de dépôt enregistré est absent ou différent.",
  });

  // 6. Montant exact de la formule converti dans la devise du pays
  const expectedLabel = formatMoney(options.amount, currency);
  const amountOk = amountMatches(text, options.amount);
  result.amountOk = amountOk;
  checks.push({
    label: `Montant (${expectedLabel})`, ok: amountOk,
    detail: amountOk ? "Montant conforme." : `Le montant de ${expectedLabel} est absent ou ne correspond pas.`,
  });

  // 6 bis. Devise attendue selon le pays (GNF en Guinée, FCFA en zone XOF/XAF)
  const currencyOk = currencyMatch(text, currency);
  result.currencyOk = currencyOk;
  const currencyInfo = CURRENCIES[currency];
  checks.push({
    label: `Devise (${currencyInfo.name})`, ok: currencyOk,
    detail: currencyOk === true
      ? `Devise ${currencyInfo.label} reconnue.`
      : currencyOk === false
        ? `La devise lisible ne correspond pas à ${currencyInfo.label} attendu pour ce pays.`
        : `Devise ${currencyInfo.label} non lisible sur la capture.`,
  });

  // 7. Date et heure (< 30 minutes)
  const dateCandidates = extractDateCandidates(text);
  let when: number | null = null;
  let fresh = false;
  for (const timestamp of dateCandidates) {
    if (timestamp > nowMs + 5 * 60_000) continue;
    if (when === null || timestamp > when) when = timestamp;
    if (nowMs - timestamp <= MAX_PROOF_AGE_MS) { fresh = true; when = timestamp; break; }
  }
  const dateOk = fresh;
  result.dateOk = dateOk;
  result.when = when !== null ? new Date(when).toISOString() : null;
  checks.push({
    label: "Date et heure (moins de 30 minutes)", ok: dateOk,
    detail: dateOk && when !== null
      ? `Daté du ${new Date(when).toLocaleString("fr-FR")}.`
      : when !== null
        ? "La preuve date de plus de 30 minutes."
        : "Date et heure absentes ou illisibles.",
  });

  // 8. Référence de transaction unique
  const reference = extractReference(text);
  result.reference = reference;
  const normalizeRef = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const alreadyUsed = !!reference && options.usedReferences.some((used) => normalizeRef(used) === normalizeRef(reference));
  const referenceOk = !!reference && !alreadyUsed;
  result.referenceOk = referenceOk;
  checks.push({
    label: "Référence de transaction unique", ok: referenceOk,
    detail: !reference
      ? "Référence de transaction introuvable sur l’image."
      : alreadyUsed
        ? "Cette référence a déjà été utilisée."
        : `Référence reconnue : ${reference}.`,
  });

  // 9. Décision
  if (ocr.confidence < 45) {
    checks.push({ label: "Lisibilité du texte", ok: null, detail: `Confiance OCR faible (${Math.round(ocr.confidence)} %).` });
    return pend("Capture peu lisible : vérification manuelle requise.");
  }
  const failures = checks.filter((check) => check.ok === false);
  if (failures.length) {
    const first = failures[0];
    return refuse(`${first.label} : ${first.detail || "contrôle non conforme."}`);
  }
  if (retouch.suspicious) {
    return pend("Anomalie visuelle détectée : contrôle manuel requis avant validation.");
  }
  if (!nameOk || !numberOk || !amountOk || currencyOk !== true || !dateOk || !referenceOk || !integrityOk || !reference) {
    return pend("Vérification automatique incomplète : contrôle manuel requis.");
  }
  result.status = "approved";
  result.reason = "Tous les contrôles automatiques sont conformes.";
  result.verification = `Validée automatiquement : bénéficiaire, numéro, montant (${expectedLabel}), devise, date récente et référence unique vérifiés.`;
  return result;
}
