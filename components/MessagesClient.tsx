"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft, ArrowUp, Ban, Check, CheckCheck, Flag, Flame, Lock, MessageCircle, Mic, MoreVertical,
  Share2, Sparkles, Square, Timer, Trash2, X,
} from "lucide-react";
import MemberPage from "@/components/MemberPage";
import Dialog from "@/components/Dialog";
import ReportDialog from "@/components/ReportDialog";
import { Alert, Avatar, BlackButton, Empty, Loading, PageHeader, PremiumBadge } from "@/components/ui";
import { useApp } from "@/components/AppProvider";
import { errorMessage, locationOf, post, remove, timeAgo } from "@/lib/client";
import { deleteLocalPhoto, getLocalVoice, putLocalVoice, voiceLocalKey } from "@/lib/local";
import { EPHEMERAL_HOURS, EPHEMERAL_LABELS } from "@/lib/plan";
import { deleteRemoteMedia, getStorageInfo, uploadUserAudio } from "@/lib/storage";
import { useResource } from "@/lib/useResource";
import type { Conversation, FriendStatus, Message, Person, VoiceAttachment } from "@/lib/types";

const BREAKERS = [
  "Salut 👋 Comment se passe ta journée ?",
  "Quel est ton quartier préféré à Ouaga ?",
  "Un bon resto à me conseiller ?",
  "Tu es plutôt café ou thé le matin ?",
  "Quelle musique écoutes-tu en ce moment ?",
];

const MAX_VOICE = 120;

function durationLabel(hours: number) {
  return EPHEMERAL_LABELS[hours] ?? `${Math.round(hours / 24)} jours`;
}
function clock(seconds: number) {
  const value = Math.max(0, Math.min(MAX_VOICE, Math.round(seconds)));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
function expiryLabel(expiresAt: string | null | undefined) {
  if (!expiresAt) return "";
  const remaining = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(remaining)) return "";
  if (remaining <= 0) return "Expiré";
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return `Disparaît dans ${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 48) return `Disparaît dans ${hours} h`;
  return `Disparaît dans ${Math.ceil(hours / 24)} j`;
}

export default function MessagesClient() {
  const withId = Number(useSearchParams().get("with"));
  const { contentVersion } = useApp();
  return <MemberPage title="Messages">{(me) => withId ? <Thread key={`${me.id}:${withId}`} id={withId} contentVersion={contentVersion} /> : <Inbox key={me.id} contentVersion={contentVersion} />}</MemberPage>;
}

function Inbox({ contentVersion }: { contentVersion: number }) {
  const { device } = useApp();
  const { data, error, refresh } = useResource<{ conversations: Conversation[] }>("/api/messages", 7500);
  useEffect(() => { refresh(); }, [contentVersion, refresh]);
  return (
    <div className="page inbox">
      <PageHeader title="Messages" />
      {error ? <Empty title={error} action={<button className="button primary" onClick={refresh}>Réessayer</button>} /> : !data ? <Loading /> :
        !data.conversations.length ? <Empty title="Pas encore de message" action={<Link href="/" className="button primary"><MessageCircle size={18} />Découvrir</Link>}>
          <p className="subtext">Un premier message arrive environ une heure après l’inscription. Vous pouvez aussi écrire depuis un profil.</p>
        </Empty> : data.conversations.map((c) => (
          <Link key={c.user.id} href={`/messages?with=${c.user.id}`} className="conversation-row">
            <Avatar src={c.user.avatar} name={c.user.name} size={58} />
            <div>
              <strong className="name-with-badge">{c.user.name}{c.user.premium && <PremiumBadge size={17} />}{c.friend && <span className="friend-chip">Ami</span>}</strong>
              <time>{timeAgo(c.lastAt)}</time>
              <p>{c.ephemeralHours ? <Timer size={13} className="inline-icon" /> : null}{c.lastBody}</p>
            </div>
            {device.messages && c.unread > 0 && <b>{c.unread}</b>}
          </Link>
        ))}
    </div>
  );
}

type ThreadData = {
  messages: Message[]; meId: number; partner: Person; canSend: boolean;
  premium: boolean; ephemeralHours: number | null; friendship: FriendStatus; readReceipts: boolean;
};

function Thread({ id, contentVersion }: { id: number; contentVersion: number }) {
  const { unread, refreshMe, openSubscribe, notify, refreshContent } = useApp();
  const router = useRouter();
  const { data, setData, error, refresh } = useResource<ThreadData>(`/api/messages?with=${id}`, 4000);
  const [text, setText] = useState("");
  const [warning, setWarning] = useState("");
  const [sending, setSending] = useState(false);
  const [savingTimer, setSavingTimer] = useState(false);
  const [recording, setRecording] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockError, setBlockError] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const firstLoad = useRef(true);
  const previousLast = useRef<number | undefined>(undefined);
  const last = data?.messages.at(-1)?.id;

  useEffect(() => { refresh(); }, [contentVersion, refresh]);
  // Ne force le défilement vers le bas que sur un nouveau message arrivé
  // pendant qu’on est en bas de conversation (ou un message qu’on envoie).
  useEffect(() => {
    const el = scroll.current;
    if (!el || last === undefined) return;
    const newest = data?.messages.at(-1);
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    const own = newest?.fromId === data?.meId;
    if (firstLoad.current || previousLast.current === undefined || own || (previousLast.current !== last && nearBottom)) {
      el.scrollTo({ top: el.scrollHeight, behavior: firstLoad.current ? "auto" : "smooth" });
    }
    firstLoad.current = false;
    previousLast.current = last;
  }, [last, data]);
  useEffect(() => { if (last && unread) void refreshMe(); }, [last, refreshMe, unread]);

  function append(message: Message) {
    setData((previous) => previous && !previous.messages.some((m) => m.id === message.id) ?
      { ...previous, messages: [...previous.messages, message] } : previous);
  }

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    if (!data?.canSend) { openSubscribe(); return; }
    setSending(true);
    setWarning("");
    try {
      const { message } = await post<{ message: Message }>("/api/messages", { toId: id, body });
      append(message);
      setText("");
      refresh();
    } catch (e) { setWarning(errorMessage(e)); }
    finally { setSending(false); }
  };
  // Vocal : 2 minutes maximum, écoute avant envoi, stockage distant ou local.
  async function sendVoice(blob: Blob, seconds: number) {
    if (!data?.canSend) { openSubscribe(); throw new Error("Activez un abonnement pour envoyer un message vocal."); }
    const info = await getStorageInfo();
    const uploaded = await uploadUserAudio(blob, info);
    let localKey = "";
    try {
      let voice: Record<string, unknown>;
      if (uploaded) {
        voice = { duration: seconds, url: uploaded.url, remote: uploaded.remote };
      } else {
        localKey = voiceLocalKey();
        await putLocalVoice(localKey, blob);
        voice = { duration: seconds, url: localKey, key: localKey };
      }
      const { message } = await post<{ message: Message }>("/api/messages", { toId: id, voice });
      append(message);
      setRecording(false);
      refresh();
    } catch (e) {
      if (uploaded) await deleteRemoteMedia(uploaded.remote);
      else if (localKey) await deleteLocalPhoto(localKey);
      throw e;
    }
  }
  async function erase(messageId: number) {
    if (!window.confirm("Supprimer ce message pour les deux participants ?")) return;
    try { await remove("/api/messages", { id: messageId }); refresh(); }
    catch (e) { setWarning(errorMessage(e)); }
  }
  async function changeEphemeral(hours: number) {
    if (!data || savingTimer) return;
    setSavingTimer(true);
    setWarning("");
    try {
      const result = await post<{ ephemeralHours: number | null }>("/api/messages/ephemeral", { toId: id, hours });
      setData({ ...data, ephemeralHours: result.ephemeralHours });
      notify(result.ephemeralHours ? `Messages éphémères activés : ${durationLabel(result.ephemeralHours)}.` : "Messages éphémères désactivés.");
      refresh();
    } catch (e) { setWarning(errorMessage(e)); }
    finally { setSavingTimer(false); }
  }
  async function blockProfile() {
    if (blockBusy) return;
    setBlockBusy(true);
    setBlockError("");
    try {
      await post("/api/settings", { action: "block", userId: id });
      notify(`${data?.partner.name ?? "Ce profil"} a été bloqué.`);
      refreshContent();
      void refreshMe();
      router.replace("/messages");
    } catch (e) { setBlockError(errorMessage(e)); }
    finally { setBlockBusy(false); }
  }
  function applyBreaker(line: string) {
    setText(line);
    inputRef.current?.focus();
  }

  const back = <Link href="/messages" className="icon-button soft" aria-label="Retour aux messages"><ArrowLeft size={19} /></Link>;
  if (error) return <div className="page"><PageHeader title="Messages" left={back} /><Empty title={error} action={<button className="button primary" onClick={refresh}>Réessayer</button>} /></div>;
  if (!data) return <Loading />;
  const ephemeral = data.ephemeralHours ?? 0;
  return (
    <div className="thread page">
      <PageHeader title={data.partner.name} left={back} right={
        <div className="thread-head-actions">
          <Link href={`/profile/${id}`} aria-label="Voir le profil"><Avatar src={data.partner.avatar} name={data.partner.name} size={40} /></Link>
          <button type="button" className="icon-button soft" aria-label="Plus d’options" aria-expanded={menu} onClick={() => setMenu((value) => !value)}><MoreVertical size={19} /></button>
          {menu && (
            <div className="thread-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setMenu(false); setReporting(true); }}><Flag size={16} />Signaler</button>
              <button type="button" role="menuitem" className="danger-text" onClick={() => { setMenu(false); setBlocking(true); }}><Ban size={16} />Bloquer</button>
            </div>
          )}
        </div>
      } />
      <div className="thread-options">
        <Link href={`/profile/${id}`} className="thread-contact">
          <Avatar src={data.partner.avatar} name={data.partner.name} size={66} />
          <strong>{data.partner.name}{data.partner.premium && <PremiumBadge size={19} />}, {data.partner.age}</strong>
          <span className="subtext">{locationOf(data.partner)}{data.friendship === "friends" ? " · Vous êtes amis" : ""}</span>
        </Link>
        {data.premium ? (
          <label className="ephemeral-setting">
            <Timer size={16} />
            <span>{ephemeral ? `Éphémère ${durationLabel(ephemeral)}` : "Messages éphémères"}</span>
            <select aria-label="Durée des messages éphémères" value={ephemeral} disabled={savingTimer} onChange={(e) => void changeEphemeral(Number(e.target.value))}>
              {EPHEMERAL_HOURS.map((hours) => <option key={hours} value={hours}>{hours === 0 ? "Désactivés" : durationLabel(hours)}</option>)}
            </select>
          </label>
        ) : (
          <button type="button" className="ephemeral-upsell" onClick={openSubscribe}><Lock size={15} /> Messages éphémères et accusés « Vu » · Premium</button>
        )}
      </div>
      <div ref={scroll} className="thread-messages no-scrollbar" role="log" aria-label="Conversation">
        {!data.messages.length && <p className="subtext intro-chat">Dites bonjour à {data.partner.name}.</p>}
        {data.messages.map((m) => {
          const mine = m.fromId === data.meId;
          const expiry = expiryLabel(m.expiresAt);
          const meta = [
            timeAgo(m.createdAt),
            ...(m.expiresAt ? [expiry] : []),
            ...(m.priority ? ["Prioritaire"] : []),
            ...(mine ? [data.readReceipts && m.readAt ? "Vu" : "Envoyé"] : []),
          ].filter(Boolean).join(" · ");
          return (
            <div key={m.id} className={`bubble-row ${mine ? "mine" : ""}`}>
              {mine && <button type="button" className="icon-button" onClick={() => erase(m.id)} aria-label="Supprimer mon message"><Trash2 size={15} /></button>}
              {m.kind === "profile" && m.profileId ? (
                <Link href={`/profile/${m.profileId}`} className={`shared-profile-card ${mine ? "mine" : ""}`}>
                  <span className="shared-profile-icon"><Share2 size={18} /></span>
                  <span>
                    <strong>{m.body.replace(/^Profil partagé\s*:\s*/i, "")}</strong>
                    <small>Profil partagé · voir le profil</small>
                    <time>{meta}</time>
                  </span>
                </Link>
              ) : m.kind === "voice" && m.voice ? (
                <div className="bubble voice-bubble">
                  <VoicePlayer voice={m.voice} />
                  <time className="bubble-meta">
                    {data.readReceipts && mine && m.readAt ? <CheckCheck size={13} /> : mine && <Check size={13} />}
                    {meta}
                  </time>
                </div>
              ) : (
                <div className="bubble">
                  <p>{m.body}</p>
                  <time className="bubble-meta">
                    {data.readReceipts && mine && m.readAt ? <CheckCheck size={13} /> : mine && <Check size={13} />}
                    {meta}
                  </time>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Alert>{warning}</Alert>
      {data.premium && (
        <div className="breakers no-scrollbar" aria-label="Brise-glaces rapides">
          <span className="breakers-label"><Flame size={14} />Brise-glaces</span>
          {BREAKERS.map((line) => <button key={line} type="button" onClick={() => applyBreaker(line)}>{line}</button>)}
        </div>
      )}
      {recording && data.canSend ? (
        <VoiceRecorder onCancel={() => setRecording(false)} onSend={sendVoice} />
      ) : data.canSend ? (
        <form onSubmit={send} className="send-form">
          <button type="button" className="icon-button soft mic-button" aria-label="Enregistrer un message vocal" title="Message vocal (2 min max)" onClick={() => setRecording(true)}><Mic size={20} /></button>
          <input ref={inputRef} type="text" aria-label="Message" autoComplete="off" spellCheck className="text-input" placeholder="Votre message…" maxLength={800} value={text} readOnly={sending} onChange={(e) => setText(e.target.value)} />
          <button className="button primary" aria-label="Envoyer" disabled={sending || !text.trim()}><ArrowUp size={22} /></button>
        </form>
      ) : (
        <div className="form-stack">
          <p className="info-box subtext">Activez votre abonnement pour répondre et envoyer des messages texte ou vocaux.</p>
          <button type="button" className="button primary full" onClick={openSubscribe}><Sparkles size={17} />Voir les abonnements</button>
        </div>
      )}
      {reporting && <ReportDialog profileId={id} name={data.partner.name} onClose={() => setReporting(false)} />}
      {blocking && <Dialog title={`Bloquer ${data.partner.name} ?`} onClose={() => setBlocking(false)}>
        <div className="form-stack">
          <p className="subtext">La discussion sera masquée et vous ne verrez plus ce profil. Vous pourrez le débloquer depuis Paramètres → Utilisateurs bloqués.</p>
          <Alert>{blockError}</Alert>
          <BlackButton disabled={blockBusy} onClick={blockProfile}>{blockBusy ? "Blocage…" : "Bloquer"}</BlackButton>
          <button type="button" className="link-text" onClick={() => setBlocking(false)}>Annuler</button>
        </div>
      </Dialog>}
    </div>
  );
}

/** Lecture d’un vocal : URL distante ou fichier local résolu depuis IndexedDB. */
function VoicePlayer({ voice }: { voice: VoiceAttachment }) {
  const [src, setSrc] = useState(/^https:\/\//i.test(voice.url) ? voice.url : "");
  useEffect(() => {
    if (/^https:\/\//i.test(voice.url)) return;
    let active = true;
    void getLocalVoice(voice.localKey || voice.url).then((url) => {
      // URL partagée et mise en cache : jamais révoquée au démontage.
      if (active && url) setSrc(url);
    });
    return () => { active = false; };
  }, [voice.localKey, voice.url]);
  return (
    <div className="voice-player">
      <span className="voice-icon" aria-hidden="true"><Mic size={16} /></span>
      {src ? <audio controls preload="metadata" src={src} aria-label="Message vocal" /> : <span className="subtext voice-loading">Chargement du vocal…</span>}
      <span className="voice-duration">{clock(voice.duration)}</span>
    </div>
  );
}

/**
 * Enregistrement d’un message vocal : chronomètre visible, arrêt automatique à
 * 02:00, écoute avant envoi et annulation sans laisser de fichier.
 */
function VoiceRecorder({ onCancel, onSend }: { onCancel: () => void; onSend: (blob: Blob, seconds: number) => Promise<void> }) {
  const [phase, setPhase] = useState<"starting" | "recording" | "ready" | "error">("starting");
  const [seconds, setSeconds] = useState(0);
  const [preview, setPreview] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const timerRef = useRef(0);
  const mounted = useRef(true);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);
  const finish = useCallback(() => {
    window.clearInterval(timerRef.current);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") { try { recorder.stop(); } catch { /* déjà arrêté */ } }
    stopStream();
  }, [stopStream]);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("unsupported");
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
          .find((type) => MediaRecorder.isTypeSupported(type)) || "";
        const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        recorderRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
        recorder.onstop = () => {
          const duration = Math.max(1, Math.min(MAX_VOICE, Math.round((Date.now() - startedRef.current) / 1000)));
          const data = new Blob(chunksRef.current, { type: recorder.mimeType || mime || "audio/webm" });
          if (!mounted.current) return;
          setBlob(data);
          setSeconds(duration);
          setPreview(URL.createObjectURL(data));
          setPhase("ready");
        };
        startedRef.current = Date.now();
        recorder.start(200);
        setPhase("recording");
        timerRef.current = window.setInterval(() => {
          const value = Math.min(MAX_VOICE, Math.floor((Date.now() - startedRef.current) / 1000));
          if (mounted.current) setSeconds(value);
          if (value >= MAX_VOICE) finish();
        }, 200);
      } catch {
        if (!active) return;
        setError("Micro indisponible. Autorisez le microphone dans votre navigateur puis réessayez.");
        setPhase("error");
      }
    }
    void start();
    return () => {
      active = false;
      mounted.current = false;
      window.clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") { try { recorder.stop(); } catch { /* ignore */ } }
      stopStream();
    };
  }, [finish, stopStream]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function submit() {
    if (!blob || busy) return;
    setBusy(true);
    setError("");
    try { await onSend(blob, seconds); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  }

  return (
    <div className="voice-recorder" role="group" aria-label="Message vocal">
      {phase === "starting" && <p className="subtext"><Mic size={16} className="inline-icon" /> Préparation du micro…</p>}
      {phase === "recording" && <>
        <span className="recording-dot" aria-hidden="true" />
        <strong className="recording-time" aria-live="polite">{clock(seconds)} <span>/ {clock(MAX_VOICE)}</span></strong>
        <button type="button" className="button primary small" onClick={finish}><Square size={15} />Arrêter</button>
        <button type="button" className="icon-button soft" aria-label="Annuler le message vocal" onClick={onCancel}><X size={18} /></button>
      </>}
      {phase === "ready" && <>
        <audio controls src={preview} aria-label="Écouter avant envoi" />
        <span className="voice-duration">{clock(seconds)}</span>
        <button type="button" className="icon-button soft" aria-label="Recommencer" onClick={onCancel}><Trash2 size={17} /></button>
        <button type="button" className="button primary small" onClick={submit} disabled={busy}><ArrowUp size={16} />{busy ? "Envoi…" : "Envoyer"}</button>
      </>}
      {phase === "error" && <>
        <p className="form-error" role="alert">{error}</p>
        <button type="button" className="icon-button soft" aria-label="Fermer" onClick={onCancel}><X size={18} /></button>
      </>}
      {phase === "ready" && <Alert>{error}</Alert>}
    </div>
  );
}
