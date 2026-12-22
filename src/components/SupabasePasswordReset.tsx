"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { Alert, BlackButton, Field, Loading, PageHeader } from "@/components/ui";
import { useApp } from "@/components/AppProvider";

export default function SupabasePasswordReset() {
  const { refreshMe } = useApp();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  useEffect(() => {
    const client = getBrowserSupabase();
    if (!client) { queueMicrotask(() => setError("Le service de récupération est momentanément indisponible.")); return; }
    let active = true;
    void client.auth.getUser().then(({ data, error: authError }) => {
      if (!active) return;
      if (authError || !data.user) setError("Lien de récupération expiré. Demandez un nouveau lien.");
      else setReady(true);
    }).catch(() => { if (active) setError("Impossible de vérifier le lien de récupération."); });
    return () => { active = false; };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) { setError("Les mots de passe ne correspondent pas."); return; }
    const client = getBrowserSupabase();
    if (!client) return setError("Le service de récupération est momentanément indisponible.");
    setBusy(true); setError("");
    try {
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;
      await refreshMe();
      setPassword(""); setConfirm(""); setDone(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Modification impossible."); }
    finally { setBusy(false); }
  }
  return <div className="page"><PageHeader title="Nouveau mot de passe" />
    {done ? <section className="empty-state"><h2>Mot de passe mis à jour</h2><Link href="/" className="button primary">Retour à l’accueil</Link></section> :
      ready ? <form className="form-stack" onSubmit={submit}>
        <p className="subtext">Choisissez un nouveau mot de passe pour votre compte.</p>
        <Field label="Nouveau mot de passe"><input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Confirmer"><input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <Alert>{error}</Alert><BlackButton disabled={busy}>{busy ? "Modification…" : "Enregistrer"}</BlackButton>
      </form> : error ? <section className="empty-state"><p className="subtext" role="alert">{error}</p><Link href="/" className="button outline">Retour à l’accueil</Link></section> : <Loading label="Vérification du lien" />}
  </div>;
}
