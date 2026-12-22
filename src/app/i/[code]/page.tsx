"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useParams } from "next/navigation";
import { Avatar, Empty, Loading, PageHeader } from "@/components/ui";
import { useResource } from "@/lib/useResource";
import { post } from "@/lib/client";
import { rememberReferral } from "@/lib/localStore";

type InviteData = {
  person: { id: number; name: string; avatar: string } | null;
  referral: { name: string; code: string } | null;
};

export default function InvitePage() {
  const code = String(useParams().code || "").slice(0, 48).toUpperCase();
  return <Invitation key={code} code={code} />;
}
function Invitation({ code }: { code: string }) {
  const { data, error } = useResource<InviteData>(`/api/invite?code=${encodeURIComponent(code)}`);
  const person = data?.person ?? null;
  const referral = data?.referral ?? null;
  const sponsor = referral?.name ?? person?.name ?? "";
  const found = !!sponsor;
  useEffect(() => {
    if (!found) return;
    if (referral) rememberReferral(referral.code);
    const key = `safsey.invite-view.${code}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
      void post("/api/invite", { code }).catch(() => {});
    } catch { /* Browsers without sessionStorage can still open the invitation. */ }
  }, [found, referral, code]);
  return (
    <div className="page">
      <PageHeader title="Invitation" />
      {!data && !error ? <Loading /> : <Empty title={found ? `${sponsor} vous invite sur SAFSEY.` : "Invitation indisponible"}>
        {person && <Avatar src={person.avatar} name={person.name} size={84} />}
        {!person && found && <span className="onboarding-brand">SAFSEY</span>}
        <p className="subtext">
          {referral
            ? "Ce lien vous permet de créer votre compte sur SAFSEY et de découvrir les profils de votre quartier."
            : "Ce lien vous permet de retrouver ce profil sur SAFSEY."}
        </p>
        {error && <p className="subtext">{error}</p>}
        {referral && <Link className="button primary" href="/">Créer mon compte</Link>}
        {person && <Link className="button primary" href={`/profile/${person.id}`}>Voir son profil</Link>}
        <Link className="button subtle" href="/">Découvrir</Link>
      </Empty>}
    </div>
  );
}
