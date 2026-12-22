"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import StoryViewer from "@/components/StoryViewer";
import { PhotoImage } from "@/components/PhotoImage";
import { Avatar, Empty, Loading, PageHeader } from "@/components/ui";
import { api, errorMessage, timeAgo } from "@/lib/client";
import type { Story } from "@/lib/types";

export default function StoriesClient() {
  const { me, requireAuth, visit, device, contentVersion, refreshContent } = useApp();
  const [stories, setStories] = useState<Story[] | null>(null);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState<{ items: Story[]; start: number }>();
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const d = await api<{ stories: Story[] }>("/api/stories");
        if (active) { setStories(d.stories); setError(""); }
      } catch (e) { if (active) setError(errorMessage(e)); }
    }
    const refresh = () => { if (active) void load(); };
    void load(); // initial load, not just the 60-second timer
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    window.addEventListener("noir-data", refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener("noir-data", refresh); };
  }, [me?.id, contentVersion]);
  const mark = useCallback((id: number) => setStories((items) => items?.map((s) => s.id === id ? { ...s, viewed: true } : s) ?? null), []);
  const publish = () => requireAuth(() => visit("/publish?tab=story"), "Inscrivez-vous pour publier une story.");
  return (
    <div className="page">
      <PageHeader title="Stories" right={<button className="button primary small" onClick={publish} aria-label="Publier une story"><Plus size={17} />Ajouter</button>} />
      {error && <Empty title="Stories indisponibles" action={<button className="button primary" onClick={refreshContent}>Réessayer</button>}><p className="subtext">{error}</p></Empty>}
      {!error && (!stories ? <Loading /> : !stories.length ? (
        <Empty title="Aucune story pour le moment" action={<button className="button primary" onClick={publish}>Publier une story</button>} />
      ) : <>
        <div className="stories-summary"><span>Dernières 24 heures</span><span>{device.autoplay ? "Lecture auto" : "Lecture manuelle"}</span></div>
        <div className="stories-grid">
          {stories.map((s, i) => (
            <button key={s.id} type="button" className="story-tile" onClick={() => setViewer({ items: stories, start: i })}>
              <PhotoImage src={s.url} localKey={s.localKey} alt={s.caption || "Story"} />
              <Avatar src={s.userAvatar || ""} name={s.userName || ""} size={39} ring={!s.viewed} />
              <span><strong>{s.userName}</strong> · {timeAgo(s.createdAt)}{s.caption && <small>{s.caption}</small>}</span>
            </button>
          ))}
        </div>
      </>)}
      {viewer && <StoryViewer stories={viewer.items} startIndex={viewer.start} onClose={() => setViewer(undefined)} onViewed={mark} onProfile={(story) => { setViewer(undefined); visit(`/profile/${story.userId}`); }} />}
    </div>
  );
}
