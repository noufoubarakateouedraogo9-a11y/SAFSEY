"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff } from "lucide-react";
import Dialog from "@/components/Dialog";
import { Alert, BlackButton, Field } from "@/components/ui";
import { authErrorMessage } from "@/lib/authMessages";
import {
  COUNTRY_GROUPS, DEFAULT_COUNTRY, countryByCode, currencyOfCountry, formatMoney, priceForCountry,
} from "@/lib/countries";
import { getBrowserSupabase } from "@/lib/supabase/client";

export type AuthMode = "register" | "login";
export type AuthSuccess = { signup?: boolean; message?: string };
type Mode = AuthMode | "forgot" | "email-confirm";
type Props = { open: boolean; initial?: AuthMode; onClose: () => void; onSuccess: (result?: AuthSuccess) => void | Promise<void>; reason?: string };
const titles: Record<Mode, string> = { register: "Inscription", login: "Connexion", forgot: "Mot de passe oublié", "email-confirm": "Consultez votre e-mail" };
const UNAVAILABLE = "Le service de connexion est momentanément indisponible. Réessayez dans un instant.";

export default function AuthDialog({ open, initial = "register", onClose, onSuccess, reason }: Props) {
  const [mode, setMode] = useState<Mode>(initial);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [gender, setGender] = useState("male");
  const [age, setAge] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [city, setCity] = useState("");
  const [quartier, setQuartier] = useState("");
  const [confirmationPurpose, setConfirmationPurpose] = useState<"register" | "recovery">("register");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) return null;

  function change(next: Mode) { setMode(next); setError(""); setReveal(false); setPassword(""); }

  /**
   * URL de retour PKCE calculée sur l’origine réelle (Vercel, domaine perso,
   * localhost) : confirmation d’e-mail et réinitialisation du mot de passe.
   */
  function callbackUrl(next = "/") {
    return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
  }

  async function forgotPassword() {
    const client = getBrowserSupabase();
    if (!client) throw new Error(UNAVAILABLE);
    if (!email.trim()) throw new Error("Indiquez votre adresse e-mail.");
    const { error: resetError } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: callbackUrl("/auth/reset-password"),
    });
    if (resetError) throw resetError;
    setConfirmationPurpose("recovery");
    setMode("email-confirm");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const client = getBrowserSupabase();
      if (!client) throw new Error(UNAVAILABLE);
      if (mode === "forgot") {
        await forgotPassword();
      } else if (mode === "register") {
        const { data, error: signupError } = await client.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            emailRedirectTo: callbackUrl("/"),
            data: {
              name: name.trim(), full_name: name.trim(), gender, age: Number(age), country,
              city: city.trim(), quartier: quartier.trim(),
            },
          },
        });
        if (signupError) throw signupError;
        // Confirmation e-mail désactivée : la session est immédiatement active.
        // L’inscription est le seul parcours autorisé à créer la fiche profil.
        if (data.session) await onSuccess({ signup: true });
        else { setConfirmationPurpose("register"); setMode("email-confirm"); }
      } else {
        const { data, error: signinError } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (signinError) throw signinError;
        if (!data.session) throw new Error("Confirmez votre adresse e-mail, puis reconnectez-vous.");
        // Connexion : lecture seule du compte et du profil existants, jamais de création.
        await onSuccess();
      }
    } catch (e) { setError(authErrorMessage(e)); }
    finally { setBusy(false); }
  }

  const registering = mode === "register";
  const selectedCountry = countryByCode(country);
  const currency = currencyOfCountry(country);
  const standardPrice = formatMoney(priceForCountry(country, gender, "standard"), currency);
  const premiumPrice = formatMoney(priceForCountry(country, gender, "premium"), currency);
  const passwordField = (
    <div className="field password-field">
      <label htmlFor="auth-password">Mot de passe</label>
      <input id="auth-password" name="password" required type={reveal ? "text" : "password"} autoComplete={registering ? "new-password" : "current-password"}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint={registering ? "done" : "go"}
        placeholder={registering ? "8 caractères minimum" : "Votre mot de passe"} maxLength={128} minLength={registering ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} />
      <button type="button" aria-label={reveal ? "Masquer le mot de passe" : "Afficher le mot de passe"} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={19} /> : <Eye size={19} />}</button>
    </div>
  );

  return <Dialog title={titles[mode]} onClose={() => { if (!busy) onClose(); }}>
    <form className="form-stack" onSubmit={submit} key={mode} aria-label={titles[mode]}
      onFocus={(event) => {
        // Clavier mobile ouvert : garde le champ actif visible au-dessus du clavier.
        const target = event.target as HTMLElement | null;
        if (!target || !target.matches("input, select, textarea")) return;
        const timer = window.setTimeout(() => target.scrollIntoView({ block: "nearest", inline: "nearest" }), 280);
        target.addEventListener("blur", () => window.clearTimeout(timer), { once: true });
      }}>
      {mode === "email-confirm" ? <>
        <p className="subtext">Si l’adresse <strong>{email}</strong> est enregistrée, ouvrez le lien reçu par e-mail pour {confirmationPurpose === "register" ? "confirmer votre inscription" : "modifier votre mot de passe"}. Vérifiez également les courriers indésirables.</p>
        <button className="button outline full" type="button" onClick={() => change("login")}>Retour à la connexion</button>
      </> : mode === "forgot" ? <>
        <p className="subtext">Un lien de réinitialisation vous sera envoyé par e-mail à l’adresse indiquée.</p>
        <Field label="E-mail du compte"><input name="email" autoFocus required type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nom@exemple.bf" /></Field>
        <Alert>{error}</Alert><BlackButton disabled={busy}>{busy ? "Patientez…" : "Envoyer le lien"}<ArrowRight size={17} /></BlackButton>
        <button className="link-text" disabled={busy} type="button" onClick={() => change("login")}><ArrowLeft size={14} className="inline" /> Retour à la connexion</button>
      </> : <>
        {registering && reason && <p className="subtext">{reason}</p>}
        {registering && <>
          <Field label="Nom"><input name="name" required minLength={2} maxLength={40} autoComplete="given-name" enterKeyHint="next" data-initial-focus={registering ? "" : undefined} placeholder="Votre prénom" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="field-pair"><Field label="Âge"><input name="age" type="number" min={18} max={80} required value={age} onChange={(e) => setAge(e.target.value)} /></Field>
            <Field label="Genre"><select name="gender" value={gender} onChange={(e) => setGender(e.target.value)}><option value="male">Homme</option><option value="female">Femme</option></select></Field></div>
          <Field label="Pays">
            <select name="country" required value={country} onChange={(e) => setCountry(e.target.value)}>
              {COUNTRY_GROUPS.map((group) => (
                <optgroup key={group.id} label={group.label}>
                  {group.countries.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
          <p className="subtext fine">Pays sélectionné : {selectedCountry.name} — devise {formatMoney(priceForCountry(country, gender, "standard"), currency)} / mois (Standard).</p>
          <div className="field-pair">
            <Field label="Ville"><input name="city" required minLength={2} maxLength={60} autoComplete="address-level2" autoCapitalize="words" value={city} placeholder="Ouagadougou" onChange={(e) => setCity(e.target.value)} /></Field>
            <Field label="Quartier"><input name="quartier" required minLength={2} maxLength={60} autoComplete="address-level3" autoCapitalize="words" value={quartier} placeholder="Pissy" onChange={(e) => setQuartier(e.target.value)} /></Field>
          </div>
        </>}
        <Field label="E-mail"><input name="email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" required maxLength={254} placeholder="nom@exemple.bf" data-initial-focus={!registering ? "" : undefined} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {passwordField}
        {!registering && <button className="link-text self-end" type="button" disabled={busy} onClick={() => change("forgot")}>Mot de passe oublié ?</button>}
        <Alert>{error}</Alert>
        <p className="subtext fine">{registering ? `1 journée découverte à l’inscription pour parcourir les profils, puis abonnement Standard (${standardPrice}/mois) ou Premium (${premiumPrice}/mois) en ${selectedCountry.name}, avec 3 jours offerts. Aucun prélèvement automatique.` : "Votre compte sera confirmé selon les réglages e-mail du service."}</p>
        <BlackButton disabled={busy}>{busy ? "Patientez…" : registering ? "Continuer" : "Se connecter"}<ArrowRight size={17} /></BlackButton>
        <button className="link-text" type="button" disabled={busy} onClick={() => change(registering ? "login" : "register")}>{registering ? "Déjà inscrit ? Se connecter" : "Créer un compte"}</button>
      </>}
    </form>
  </Dialog>;
}
