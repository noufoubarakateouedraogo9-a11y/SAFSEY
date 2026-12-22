"use client";

import { useMemo, useState } from "react";
import { Check, Plus } from "lucide-react";
import { INTEREST_SUGGESTIONS, MAX_INTERESTS, MAX_INTEREST_LENGTH, normalizeInterests } from "@/lib/profile";

const sameLabel = (a: string, b: string) => a.toLocaleLowerCase("fr") === b.toLocaleLowerCase("fr");

/** Sélecteur de centres d’intérêt (choix multiples + saisie libre). */
export default function InterestPicker({ value, onChange, disabled = false }: {
  value: string[]; onChange: (next: string[]) => void; disabled?: boolean;
}) {
  const [custom, setCustom] = useState("");
  const [customs, setCustoms] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  // Les suggestions incluent les ajouts libres de la session et ceux déjà
  // enregistrés sur le profil (pour qu’un centre d’intérêt personnalisé reste
  // visible et puisse être retiré).
  const suggestions = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    for (const item of [...INTEREST_SUGGESTIONS, ...customs, ...value]) {
      const key = item.toLocaleLowerCase("fr");
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(item);
    }
    return list;
  }, [customs, value]);

  function toggle(label: string) {
    if (disabled) return;
    if (value.some((item) => sameLabel(item, label))) {
      onChange(value.filter((item) => !sameLabel(item, label)));
      setNotice("");
      return;
    }
    if (value.length >= MAX_INTERESTS) {
      setNotice(`Vous pouvez choisir jusqu’à ${MAX_INTERESTS} centres d’intérêt.`);
      return;
    }
    onChange([...value, label]);
    setNotice("");
  }

  function addCustom() {
    if (disabled) return;
    const label = normalizeInterests(custom)[0];
    if (!label) { setCustom(""); return; }
    if (!value.some((item) => sameLabel(item, label))) {
      if (value.length >= MAX_INTERESTS) {
        setNotice(`Vous pouvez choisir jusqu’à ${MAX_INTERESTS} centres d’intérêt.`);
        return;
      }
      onChange([...value, label]);
    }
    setCustoms((list) => list.some((item) => sameLabel(item, label)) ? list : [...list, label]);
    setCustom("");
    setNotice("");
  }

  return (
    <div className="interest-picker">
      <div className="onboarding-chips" role="group" aria-label="Centres d’intérêt">
        {suggestions.map((label) => {
          const active = value.some((item) => sameLabel(item, label));
          return (
            <button key={label} type="button" className={`onboarding-chip ${active ? "active" : ""}`} aria-pressed={active} disabled={disabled} onClick={() => toggle(label)}>
              {active && <Check size={15} aria-hidden="true" />}{label}
            </button>
          );
        })}
      </div>
      <div className="onboarding-add">
        <input value={custom} maxLength={MAX_INTEREST_LENGTH} placeholder="Autre centre d’intérêt…" aria-label="Ajouter un centre d’intérêt" disabled={disabled}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
        <button type="button" className="button outline" onClick={addCustom} disabled={disabled || !custom.trim()}><Plus size={16} aria-hidden="true" /> Ajouter</button>
      </div>
      {notice ? <p className="form-error" role="alert">{notice}</p> : null}
      <div className="onboarding-selected" aria-live="polite">
        <span>{value.length}/{MAX_INTERESTS} choix</span>
      </div>
    </div>
  );
}
