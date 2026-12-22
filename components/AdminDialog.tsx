"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { Alert, BlackButton, Field } from "@/components/ui";
import { errorMessage } from "@/lib/client";

/**
 * Formulaire de connexion à /admin. Le mot de passe est vérifié par la route
 * serveur ; aucun code n’est présent dans le bundle et le cookie de session
 * est httpOnly.
 */
export function AdminLogin({ onSuccess }: { onSuccess?: () => void }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Accès refusé.");
      setPassword("");
      onSuccess?.();
      router.refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="form-stack">
      <Field label="Mot de passe administrateur">
        <input type="password" maxLength={200} required autoComplete="current-password" data-initial-focus
          placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Alert>{error}</Alert>
      <BlackButton disabled={busy}><LockKeyhole size={17} />{busy ? "Connexion…" : "Entrer"}</BlackButton>
    </form>
  );
}
