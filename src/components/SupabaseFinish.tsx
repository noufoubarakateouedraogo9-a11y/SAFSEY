"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { COUNTRY_GROUPS, DEFAULT_COUNTRY, countryFromInput } from "@/lib/countries";
import { authErrorMessage, callbackErrorMessage } from "@/lib/authMessages";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { Alert, BlackButton, Field, Loading, PageHeader } from "@/components/ui";

function safeNext(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/";
}

export default function SupabaseFinish() {
  const params = useSearchParams();
  const router = useRouter();
  const { refreshMe, refreshContent } = useApp();
  const errorParam = params.get("error");
  const next = safeNext(params.get("next"));
  const initialError = errorParam
    ? (callbackErrorMessage(errorParam) || (errorParam.length > 3 && errorParam !== "error" ? errorParam : "La connexion n’a pas pu être finalisée. Réessayez."))
    : "";
  const [error, setError] = useState(initialError);
  const [attempt, setAttempt] = useState(0);
  const [profileNeeded, setProfileNeeded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [gender, setGender] = useState<"female" | "male">("female");
  const [age, setAge] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [city, setCity] = useState("");
  const [quartier, setQuartier] = useState("");

  useEffect(() => {
    if (errorParam) return;
    let mounted = true;
    async function connect() {
      try {
        const client = getBrowserSupabase();
        if (!client) throw new Error("Le service de connexion est momentanément indisponible.");
        const { data, error: authError } = await client.auth.getUser();
        if (authError || !data.user) {
          setError("Votre session a expiré ou la connexion a été interrompue. Reconnectez-vous.");
          return;
        }
        const profile = data.user.user_metadata || {};
        if (profile.gender !== "female" && profile.gender !== "male" ||
            !Number.isInteger(Number(profile.age)) || Number(profile.age) < 18 || Number(profile.age) > 80 ||
            !countryFromInput(profile.country) ||
            typeof profile.city !== "string" || profile.city.trim().length < 2 ||
            typeof profile.quartier !== "string" || profile.quartier.trim().length < 2) {
          if (mounted) {
            setName(String(profile.full_name || profile.name || ""));
            setCountry(countryFromInput(profile.country) ?? DEFAULT_COUNTRY);
            setAge(Number.isInteger(Number(profile.age)) ? String(profile.age) : "");
            setCity(typeof profile.city === "string" ? profile.city : "");
            setQuartier(typeof profile.quartier === "string" ? profile.quartier : "");
            setProfileNeeded(true);
          }
          return;
        }
        if (!mounted) return;
        const session = await refreshMe();
        if (!session?.me) throw new Error("Votre profil n’a pas pu être préparé. Réessayez dans un instant.");
        refreshContent();
        router.replace(next);
      } catch (e) { if (mounted) setError(authErrorMessage(e)); }
    }
    void connect();
    return () => { mounted = false; };
  }, [attempt, next, errorParam, refreshMe, refreshContent, router]);

  async function completeProfile(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const client = getBrowserSupabase();
      if (!client) throw new Error("Le service de connexion est momentanément indisponible.");
      const { error: updateError } = await client.auth.updateUser({ data: { name: name.trim(), gender, age: Number(age), country, city: city.trim(), quartier: quartier.trim() } });
      if (updateError) throw updateError;
      setProfileNeeded(false);
      setAttempt((value) => value + 1);
    } catch (e) { setError(authErrorMessage(e)); }
    finally { setBusy(false); }
  }

  return <div className="page"><PageHeader title="Connexion" />
    {profileNeeded ? <form className="form-stack" onSubmit={completeProfile}>
      <h2>Complétez votre profil</h2>
      <p className="subtext">Ces informations complètent votre profil et nous permettent de personnaliser votre expérience et de déterminer le tarif de l’abonnement.</p>
      <Field label="Prénom"><input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={40} autoComplete="given-name" /></Field>
      <div className="field-pair">
        <Field label="Âge"><input type="number" min={18} max={80} required value={age} onChange={(e) => setAge(e.target.value)} /></Field>
        <Field label="Genre"><select value={gender} onChange={(e) => setGender(e.target.value as "female" | "male")}><option value="female">Femme</option><option value="male">Homme</option></select></Field>
      </div>
      <Field label="Pays">
        <select required value={country} onChange={(e) => setCountry(e.target.value)}>
          {COUNTRY_GROUPS.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.countries.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      <div className="field-pair">
        <Field label="Ville"><input required minLength={2} maxLength={60} autoComplete="address-level2" autoCapitalize="words" placeholder="Ouagadougou" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        <Field label="Quartier"><input required minLength={2} maxLength={60} autoComplete="address-level3" autoCapitalize="words" placeholder="Pissy" value={quartier} onChange={(e) => setQuartier(e.target.value)} /></Field>
      </div>
      <Alert>{error}</Alert><BlackButton disabled={busy}>{busy ? "Enregistrement…" : "Continuer"}</BlackButton>
    </form> : error ? <section className="empty-state"><h2>Connexion non finalisée</h2><p className="subtext" role="alert">{error}</p>
      {!errorParam && <button className="button primary" onClick={() => { setError(""); setAttempt((a) => a + 1); }}>Réessayer</button>}
      <Link href="/" className="button outline">Retour à l’accueil</Link>
    </section> : <Loading label="Finalisation de votre connexion" />}
  </div>;
}
