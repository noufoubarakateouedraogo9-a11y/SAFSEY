"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Send } from "lucide-react";
import Dialog from "@/components/Dialog";
import { Alert, Avatar, Loading, PremiumBadge } from "@/components/ui";
import { useApp } from "@/components/AppProvider";
import { useResource } from "@/lib/useResource";
import { errorMessage, post, timeAgo } from "@/lib/client";
import type { FriendsPayload } from "@/lib/types";

/** Liste d’amis (style TikTok) pour envoyer un profil dans la messagerie. */
export default function ShareProfileDialog({ profileId, profileName, onClose }: { profileId: number; profileName: string; onClose: () => void }) {
  const { notify } = useApp();
  const { data, error } = useResource<FriendsPayload>("/api/friends");
  const [sent, setSent] = useState<number[]>([]);
  const [busy, setBusy] = useState(0);
  const [warning, setWarning] = useState("");

  async function send(friendId: number) {
    if (busy) return;
    setBusy(friendId);
    setWarning("");
    try {
      await post("/api/share", { profileId, friendId });
      setSent((previous) => [...new Set([...previous, friendId])]);
      const friend = data?.friends.find((item) => item.id === friendId);
      notify(`Profil partagé à ${friend?.name ?? "votre ami"}`);
    } catch (e) { setWarning(errorMessage(e)); }
    finally { setBusy(0); }
  }

  return (
    <Dialog title={`Partager ${profileName}`} onClose={onClose}>
      <div className="share-dialog">
        <p className="subtext">Envoyez ce profil dans la messagerie d’un de vos amis.</p>
        {error ? <p className="subtext">{error}</p> : !data ? <Loading /> : !data.friends.length ? (
          <div className="info-box"><p>Vous n’avez pas encore d’ami. Ajoutez une personne en ami depuis son profil pour lui partager des profils.</p></div>
        ) : (
          <div className="share-list" role="list" aria-label="Mes amis">
            {data.friends.map((friend) => {
              const done = sent.includes(friend.id);
              return (
                <div className="share-row" role="listitem" key={friend.id}>
                  <Avatar src={friend.avatar} name={friend.name} size={46} />
                  <div>
                    <strong>{friend.name} {friend.premium && <PremiumBadge size={16} />}</strong>
                    <span>{friend.age} ans{friend.since ? ` · amis depuis ${timeAgo(friend.since)}` : ""}</span>
                  </div>
                  <button type="button" className={`button small ${done ? "outline" : "primary"}`} disabled={done || busy === friend.id}
                    aria-label={done ? `Profil envoyé à ${friend.name}` : `Envoyer le profil à ${friend.name}`} onClick={() => void send(friend.id)}>
                    {done ? <><Check size={15} />Envoyé</> : <><Send size={15} />Envoyer</>}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {data && !data.friends.length && <Link href="/" className="button outline full" onClick={onClose}>Découvrir des profils</Link>}
        <Alert>{warning}</Alert>
        <p className="subtext fine">Le profil partagé arrive sous forme de carte dans la conversation avec votre ami.</p>
      </div>
    </Dialog>
  );
}
