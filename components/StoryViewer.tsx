"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Pause, Play, Trash2, UserRound, X } from "lucide-react";
import Dialog from "@/components/Dialog";
import { Alert, Avatar } from "@/components/ui";
import { PhotoImage } from "@/components/PhotoImage";
import { useApp } from "@/components/AppProvider";
import { errorMessage, post, remove, timeAgo } from "@/lib/client";
import { deleteLocalPhoto, getLocalPhoto } from "@/lib/local";
import type { Story } from "@/lib/types";

type Props = {
  stories: Story[];
  startIndex: number;
  onClose: () => void;
  onViewed?: (id: number) => void;
  onDeleted?: (story: Story) => void;
  onProfile?: (story: Story) => void;
};

export default function StoryViewer({ stories, startIndex, onClose, onViewed, onDeleted, onProfile }: Props) {
  const { allowed, device, me } = useApp();
  const [index, setIndex] = useState(startIndex);
  const [running, setRunning] = useState(device.autoplay);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onVisibility = () => setVisible(!document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  const story = stories[index];
  const mine = Boolean(me && story && story.userId === me.id);
  const move = (step: number) => {
    if (index + step >= stories.length) return onClose();
    setIndex(Math.max(0, index + step));
  };
  const keys = useEffectEvent((e: KeyboardEvent) => {
    if (confirming) return;
    if (e.key === "ArrowRight") move(1);
    if (e.key === "ArrowLeft") move(-1);
  });
  const mark = useEffectEvent((id: number) => {
    onViewed?.(id);
    if (allowed) void post("/api/stories/view", { storyId: id }).catch(() => {});
  });
  useEffect(() => {
    if (story) mark(story.id);
  }, [story]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => keys(e);
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  // Précharge la story suivante : le passage d’une story à l’autre ne montre
  // plus de cadre vide, notamment sur Android où le décodage est plus lent.
  useEffect(() => {
    const next = stories[index + 1];
    if (!next) return;
    let cancelled = false;
    async function preload() {
      const remote = /^(https?:|data:|blob:)/i.test(next.url) ? next.url : null;
      const src = remote || await getLocalPhoto(next.localKey || next.url);
      if (!cancelled && src) {
        const image = new window.Image();
        image.decoding = "async";
        image.src = src;
      }
    }
    void preload();
    return () => { cancelled = true; };
  }, [index, stories]);
  if (!story) return null;
  const name = story.userName || "Membre";
  async function destroy() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await remove("/api/stories", { id: story.id });
      if (story.localKey) await deleteLocalPhoto(story.localKey);
      if (story.url.startsWith("local:") || story.url.startsWith("idb:")) await deleteLocalPhoto(story.url);
      onDeleted?.(story);
      onClose();
    } catch (e) { setError(errorMessage(e)); setConfirming(false); }
    finally { setBusy(false); }
  }
  return (
    <Dialog title={`Story de ${name}`} onClose={onClose} variant="viewer">
      <div className="story-viewer" data-story-id={story.id}>
        <PhotoImage key={story.id} src={story.url} localKey={story.localKey} alt={story.caption || `Story de ${name}`} className="story-image" eager />
        <div className="story-progress">
          {stories.map((s, i) => <span key={s.id}>{i === index ? <Progress running={running && visible && !confirming} onFinish={() => move(1)} /> : i < index && <b />}</span>)}
        </div>
        <div className="viewer-controls">
          <Avatar src={story.userAvatar || ""} name={name} size={38} />
          <strong>{mine ? "Ma story" : name}</strong><span>{timeAgo(story.createdAt)}</span>
          <button type="button" onClick={() => setRunning(!running)} aria-label={running ? "Pause" : "Lecture"}>{running ? <Pause size={19} /> : <Play size={19} />}</button>
          {onProfile && !mine && <button type="button" onClick={() => onProfile(story)} aria-label={`Voir le profil de ${name}`}><UserRound size={19} /></button>}
          {mine && <button type="button" onClick={() => setConfirming(true)} aria-label="Supprimer ma story"><Trash2 size={19} /></button>}
          <button type="button" onClick={onClose} aria-label="Fermer"><X /></button>
        </div>
        <button aria-label="Story précédente" className="viewer-zone previous" onClick={() => move(-1)} />
        <button aria-label="Story suivante" className="viewer-zone" onClick={() => move(1)} />
        {story.caption && <p>{story.caption}</p>}
        {confirming && (
          <div className="dialog-standard viewer-confirm" role="dialog" aria-label="Supprimer ma story">
            <div className="dialog-body">
              <div className="dialog-header"><h2>Supprimer ma story ?</h2><button className="icon-button soft" type="button" onClick={() => setConfirming(false)} aria-label="Annuler"><X size={19} /></button></div>
              <div className="form-stack">
                <p className="subtext">Cette action est définitive. Elle supprime la story et ses vues.</p>
                <Alert>{error}</Alert>
                <button className="button danger-button full" disabled={busy} onClick={destroy}>{busy ? "Suppression…" : "Supprimer"}</button>
                <button className="link-text" type="button" disabled={busy} onClick={() => setConfirming(false)}>Annuler</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Progress({ running, onFinish }: { running: boolean; onFinish: () => void }) {
  // Barre animée en CSS : plus aucun rendu React toutes les 50 ms, ce qui
  // supprime les saccades de la story plein écran sur Android.
  return <b className="story-progress-fill" style={{ animationPlayState: running ? "running" : "paused" }} onAnimationEnd={onFinish} />;
}
