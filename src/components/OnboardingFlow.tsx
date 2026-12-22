"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Lock } from "lucide-react";
import InterestPicker from "@/components/InterestPicker";
import { Alert, BlackButton } from "@/components/ui";
import { errorMessage, patch } from "@/lib/client";
import { localDiscoveryFilters } from "@/lib/preferences";
import { LOOKING_FOR_OPTIONS, normalizeInterests } from "@/lib/profile";
import { pushDiscoveryPrefs, syncPublicProfile } from "@/lib/publicProfiles";
import { getBrowserSupabase } from "@/lib/supabase/client";
import type { LookingFor, User } from "@/lib/types";

const STEP_COUNT = 3;
const BIO_MAX = 180;

/**
 * Parcours progressif affiché une seule fois après l’inscription, ou après une
 * connexion sur une fiche dont le parcours n’est pas encore complet
 * (`onboarding_completed = false`) : centres d’intérêt, intention, puis un mot
 * libre facultatif. Accessible à tous les membres (essai, Standard, Premium)
 * sans ouvrir l’abonnement.
 */
export default function OnboardingFlow({ me, onDone }: { me: User; onDone: () => void | Promise<void> }) {
  const [step, setStep] = useState(0);
  const [interests, setInterests] = useState<string[]>(() => normalizeInterests(me.interests ?? []));
  const [lookingFor, setLookingFor] = useState<LookingFor | null>(me.lookingFor ?? null);
  const [bio, setBio] = useState(me.bio ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => { root.style.overflow = previous; };
  }, []);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  function next() {
    setError("");
    if (step === 0) { setStep(1); return; }
    if (step === 1) {
      if (!lookingFor) { setError("Choisissez ce que vous recherchez pour continuer."); return; }
      setStep(2);
    }
  }

  function back() {
    setError("");
    if (step > 0) setStep((value) => value - 1);
  }

  async function finish() {
    if (busy) return;
    if (!lookingFor) { setStep(1); setError("Choisissez ce que vous recherchez pour continuer."); return; }
    setBusy(true); setError("");
    try {
      const cleanBio = bio.trim().slice(0, BIO_MAX);
      const { user } = await patch<{ ok: true; user: User }>("/api/profile", {
        interests, lookingFor, bio: cleanBio, onboardingDone: true,
      });
      const updated: User = { ...(user ?? me), interests, lookingFor, bio: cleanBio, onboardingDone: true };
      if (getBrowserSupabase()) {
        // La fiche Supabase est la source de vérité : sans cette écriture, la
        // relecture de session remettrait le parcours à faire. `create: true`
        // est réservé à cette complétion explicite (la connexion ne crée rien).
        const saved = await syncPublicProfile(updated, { create: true });
        if (!saved) throw new Error("Votre profil n’a pas pu être enregistré en ligne. Vérifiez votre connexion puis réessayez.");
        const publicId = updated.publicId || me.publicId;
        if (publicId) await pushDiscoveryPrefs(publicId, localDiscoveryFilters(updated.id));
      }
      await onDone();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <section className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-top">
        {step > 0 ? (
          <button type="button" className="icon-button soft" onClick={back} disabled={busy} aria-label="Étape précédente"><ArrowLeft size={19} /></button>
        ) : <span className="onboarding-top-spacer" aria-hidden="true" />}
        <span className="onboarding-brand">SAFSEY</span>
        <span className="onboarding-count" aria-hidden="true">{step + 1}/{STEP_COUNT}</span>
      </div>
      <div className="onboarding-progress" role="progressbar" aria-valuemin={1} aria-valuemax={STEP_COUNT} aria-valuenow={step + 1} aria-label={`Étape ${step + 1} sur ${STEP_COUNT}`}>
        {Array.from({ length: STEP_COUNT }, (_, index) => (
          <span key={index} className={index <= step ? "done" : ""} />
        ))}
      </div>

      <div className="onboarding-scroll">
        <div className="onboarding-step" key={step}>
          {step === 0 && <>
            <p className="onboarding-eyebrow">Étape 1 sur {STEP_COUNT}</p>
            <h2 id="onboarding-title" ref={headingRef} tabIndex={-1}>Qu’est-ce qui vous anime ?</h2>
            <p className="subtext">Sélectionnez quelques centres d’intérêt ou activités. Vous pourrez les modifier à tout moment.</p>
            <InterestPicker value={interests} onChange={(next) => { setInterests(next); setError(""); }} disabled={busy} />
            <Alert>{error}</Alert>
          </>}

          {step === 1 && <>
            <p className="onboarding-eyebrow">Étape 2 sur {STEP_COUNT}</p>
            <h2 id="onboarding-title" ref={headingRef} tabIndex={-1}>Ce que je recherche</h2>
            <p className="subtext">Dites ce que vous venez chercher sur SAFSEY. Votre réponse est enregistrée sur votre profil.</p>
            <div className="onboarding-options" role="radiogroup" aria-label="Ce que je recherche">
              {LOOKING_FOR_OPTIONS.map((option) => {
                const active = lookingFor === option.value;
                return (
                  <button key={option.value} type="button" role="radio" aria-checked={active}
                    className={`onboarding-option ${active ? "active" : ""}`} onClick={() => { setLookingFor(option.value); setError(""); }}>
                    <span><strong>{option.label}</strong><small>{option.hint}</small></span>
                    <span className="onboarding-radio" aria-hidden="true">{active && <Check size={14} />}</span>
                  </button>
                );
              })}
            </div>
            <p className="onboarding-note"><Lock size={14} aria-hidden="true" /> Seuls les membres Premium actifs voient ce que recherchent les autres membres.</p>
            <Alert>{error}</Alert>
          </>}

          {step === 2 && <>
            <p className="onboarding-eyebrow">Étape 3 sur {STEP_COUNT}</p>
            <h2 id="onboarding-title" ref={headingRef} tabIndex={-1}>Un mot sur vous</h2>
            <p className="subtext">Une courte présentation pour donner envie d’en savoir plus. Facultatif.</p>
            <label className="field">
              <span>Votre présentation</span>
              <textarea rows={4} maxLength={BIO_MAX} value={bio} placeholder="J’aime les sorties simples, la cuisine et les voyages…" onChange={(e) => setBio(e.target.value)} />
              <small className="onboarding-counter">{bio.length}/{BIO_MAX}</small>
            </label>
            <div className="onboarding-recap">
              <div><span>Centres d’intérêt</span><strong>{interests.length ? interests.join(" · ") : "Non renseignés"}</strong></div>
              <div><span>Ce que je recherche</span><strong>{LOOKING_FOR_OPTIONS.find((option) => option.value === lookingFor)?.label ?? "—"}</strong></div>
            </div>
            <p className="onboarding-note">Vous pourrez compléter vos photos, votre ville et vos préférences à tout moment.</p>
            <Alert>{error}</Alert>
          </>}
        </div>
      </div>

      <div className="onboarding-actions">
        {step === 2 ? (
          <BlackButton type="button" onClick={finish} disabled={busy}>{busy ? "Enregistrement…" : "Terminer et découvrir"}<ArrowRight size={17} aria-hidden="true" /></BlackButton>
        ) : (
          <BlackButton type="button" onClick={next} disabled={busy}>Continuer<ArrowRight size={17} aria-hidden="true" /></BlackButton>
        )}
        {step === 0 && <button type="button" className="link-text" onClick={() => { setError(""); setStep(1); }}>Passer cette étape</button>}
      </div>
    </section>
  );
}
