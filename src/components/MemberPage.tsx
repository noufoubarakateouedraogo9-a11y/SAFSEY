"use client";

import type { ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { Empty, Loading, PageHeader } from "@/components/ui";
import type { User } from "@/lib/types";

/** Also guard direct URLs and back/forward navigation. Never mount private clients in read-only mode. */
export default function MemberPage({ title, allowExpired = false, children }: { title: string; allowExpired?: boolean; children: (me: User) => ReactNode }) {
  const { loading, allowed, me, status, openAuth, openSubscribe, logout } = useApp();
  if (loading) return <Loading />;
  const moderated = status === "restricted" || status === "banned";
  if (me && !moderated && (allowed || allowExpired)) return children(me);
  return (
    <div className="page">
      <PageHeader title={title} />
      <Empty title={!me ? "Réservé aux membres" : status === "banned" ? "Compte banni" : moderated ? "Compte restreint" : "Abonnement requis"}>
        <p className="subtext">{!me ? "Inscrivez-vous pour créer votre profil, publier et discuter." :
          moderated ? "L’administration a limité votre compte. La consultation des profils reste disponible." :
          status === "trial" ? "Votre essai découverte est en cours : parcourez librement les profils. Activez un abonnement Standard ou Premium pour liker, écrire, publier et partager." :
          status === "locked" ? "Activez votre abonnement pour liker, écrire, publier et partager. Le fil de découverte reste accessible." :
          "Votre abonnement a expiré. Renouvelez-le pour retrouver les interactions et vos conversations."}</p>
        {!me ? <>
          <button className="button primary" onClick={() => openAuth()}>S’inscrire</button>
          <button className="link-text" onClick={() => openAuth("login")}>Se connecter</button>
        </> : <>
          {!moderated && <button className="button primary" onClick={openSubscribe}>{status === "expired" ? "Renouveler l’abonnement" : "Voir les abonnements"}</button>}
          <button className="link-text" onClick={logout}>Se déconnecter</button>
        </>}
      </Empty>
    </div>
  );
}
