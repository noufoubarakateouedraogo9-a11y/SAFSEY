"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Camera, Check, ImagePlus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { Alert, Avatar, BlackButton, Field, PageHeader } from "@/components/ui";
import { PhotoImage } from "@/components/PhotoImage";
import MemberPage from "@/components/MemberPage";
import InterestPicker from "@/components/InterestPicker";
import { errorMessage, fileToDataUrl, patch, post } from "@/lib/client";
import { COUNTRY_GROUPS, DEFAULT_COUNTRY, normalizeCountry } from "@/lib/countries";
import { deleteLocalPhoto, localPhotoUrl, putLocalPhoto } from "@/lib/local";
import { LOOKING_FOR_OPTIONS, normalizeInterests } from "@/lib/profile";
import { dataUrlToBlob, deleteRemoteMedia, getStorageInfo, uploadUserPhoto, type StorageInfo } from "@/lib/storage";
import { savePublicPhoto } from "@/lib/publicProfiles";
import type { LookingFor, User } from "@/lib/types";

const tabs = { photo: "Photo", story: "Story", profil: "Profil" };
type Tab = keyof typeof tabs;

export default function PublishClient() {
  const requested = useSearchParams().get("tab");
  const tab = requested === "story" || requested === "profil" ? requested : "photo";
  return (
    // L’édition du profil reste ouverte à tous les membres connectés (essai découverte compris).
    <MemberPage title={tab === "profil" ? "Profil" : "Publier"} allowExpired={tab === "profil"}>{(me) => <Editor key={`${me.id}:${tab}`} tab={tab} me={me} />}</MemberPage>
  );
}

function storageNote(info: StorageInfo | undefined) {
  return info ? "Votre photo sera visible sur votre profil et vos publications." : "Préparation de l’envoi de votre photo…";
}

function Editor({ tab, me }: { tab: Tab; me: User }) {
  const { visit, refreshMe, notify, refreshContent } = useApp();
  const [picture, setPicture] = useState<{ preview: string; file: File }>();
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [storage, setStorage] = useState<StorageInfo>();
  const [interests, setInterests] = useState<string[]>(() => normalizeInterests(me.interests ?? []));
  const [lookingFor, setLookingFor] = useState<LookingFor | "">(me.lookingFor ?? "");
  const [country, setCountry] = useState(() => normalizeCountry(me.country || DEFAULT_COUNTRY));
  const editing = tab === "profil";
  const story = tab === "story";
  useEffect(() => { let active = true; void getStorageInfo().then((info) => { if (active) setStorage(info); }); return () => { active = false; }; }, []);
  function choose(file?: File) {
    if (!file || busy) return;
    setPicture(undefined);
    setError("");
    setBusy(true);
    void (async () => {
      try { setPicture({ file, preview: await fileToDataUrl(file, editing ? 360 : 1200) }); }
      catch (e) { setError(errorMessage(e)); }
      finally { setBusy(false); }
    })();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!editing && !picture) return setError("Sélectionnez d’abord une photo.");
    const form = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const storageInfo = storage ?? await getStorageInfo();
      if (!story) {
        const info = {
          name: String(form.get("name") || ""), age: Number(form.get("age")), country,
          city: String(form.get("city") || ""), quartier: String(form.get("quartier") || ""), bio: String(form.get("bio") || ""),
          interests, lookingFor: lookingFor || null,
        };
        const sameList = (a: string[], b: string[]) => a.join("|").toLocaleLowerCase("fr") === b.join("|").toLocaleLowerCase("fr");
        const changed = info.name !== me.name || info.age !== me.age || info.country !== me.country || info.city !== me.city || info.quartier !== me.quartier
          || info.bio !== me.bio || !sameList(info.interests, me.interests ?? []) || info.lookingFor !== (me.lookingFor ?? null);
        // Photo de profil : l’image compressée (360 px) part sur Vercel Blob
        // (accès public) puis son URL https est enregistrée dans Supabase
        // `profiles.avatar_url`. Repli local si le stockage distant échoue.
        let avatarUrl = "";
        if (editing && picture) {
          try {
            if (storageInfo.available) {
              const uploaded = await uploadUserPhoto(dataUrlToBlob(picture.preview), storageInfo, "Photo de profil", "avatar");
              if (uploaded) avatarUrl = uploaded.url;
            }
          } catch { avatarUrl = ""; }
        }
        if (editing || changed) {
          await patch("/api/profile", {
            ...info,
            ...(editing && picture ? (avatarUrl ? { avatarUrl } : { avatar: picture.preview }) : {}),
          });
          await refreshMe();
        }
      }
      if (picture && !editing) {
        const path = story ? "/api/stories" : "/api/photos";
        if (storageInfo.available) {
          const uploaded = await uploadUserPhoto(dataUrlToBlob(picture.preview), storageInfo, caption, story ? "story" : "photo");
          if (uploaded) {
            try {
              await post(path, { url: uploaded.url, remote: uploaded.remote, caption });
              // Vercel Blob enregistre déjà la ligne côté serveur ; les autres
              // stockages distants sont miroités dans `profile_photos`.
              if (uploaded.remote.provider !== "blob") await savePublicPhoto(uploaded.url, caption, story ? "story" : "photo");
            } catch (e) { await deleteRemoteMedia(uploaded.remote); throw e; }
          } else {
            await saveLocally(path);
          }
        } else {
          await saveLocally(path);
        }
      }
      notify(editing ? "Profil mis à jour" : story ? "Story publiée pour 24 h" : "Photo publiée");
      refreshContent();
      visit(story ? "/stories" : editing ? "/profile" : "/");
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  /** Repli interne si l’envoi distant échoue (session expirée ou réseau indisponible). */
  async function saveLocally(path: string) {
    if (!picture) return;
    const key = localPhotoUrl();
    try { await putLocalPhoto(key, picture.file); }
    catch { throw new Error("Impossible d’enregistrer la photo pour le moment. Réessayez dans un instant."); }
    try { await post(path, { url: key, preview: picture.preview, caption }); }
    catch (e) { await deleteLocalPhoto(key); throw e; }
  }

  const details = (
    <div className="form-stack">
      <div className="field-pair names">
        <Field label="Nom"><input name="name" defaultValue={me.name} required minLength={2} maxLength={40} /></Field>
        <Field label="Âge"><input name="age" type="number" defaultValue={me.age} min={18} max={80} required /></Field>
      </div>
      <label className="field" htmlFor="profile-country">
        <span>Pays</span>
        <select id="profile-country" name="country" value={country} disabled={busy} onChange={(e) => setCountry(e.target.value)}>
          {COUNTRY_GROUPS.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.countries.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </optgroup>
          ))}
        </select>
        <small className="field-hint">Le pays détermine la devise et le montant de votre abonnement.</small>
      </label>
      <div className="field-pair">
        <Field label="Ville"><input name="city" defaultValue={me.city} required minLength={2} maxLength={60} /></Field>
        <Field label="Quartier"><input name="quartier" defaultValue={me.quartier} required minLength={2} maxLength={60} /></Field>
      </div>
      <Field label="Bio"><textarea defaultValue={me.bio} name="bio" maxLength={180} rows={3} placeholder="Quelques mots sur vous…" /></Field>
      <div className="field">
        <span>Centres d’intérêt</span>
        <InterestPicker value={interests} onChange={setInterests} disabled={busy} />
      </div>
      <label className="field" htmlFor="profile-looking-for">
        <span>Ce que je recherche</span>
        <select id="profile-looking-for" value={lookingFor} disabled={busy} onChange={(e) => setLookingFor(e.target.value as LookingFor | "")}>
          <option value="">Non précisé</option>
          {LOOKING_FOR_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <small className="field-hint">Visible uniquement par les membres Premium actifs.</small>
      </label>
    </div>
  );
  const note = editing
    ? "Votre photo de profil est compressée avant l’envoi."
    : storageNote(storage);
  return (
    <div className="page publish-page">
      <PageHeader title={editing ? "Modifier mon profil" : "Publier"} />
      <div className="segments" aria-label="Type de publication">
        {Object.entries(tabs).map(([value, label]) => <Link key={value} href={`/publish?tab=${value}`} aria-current={tab === value ? "page" : undefined}>{label}</Link>)}
      </div>
      <form className="form-stack editor" onSubmit={submit}>
        <label className={`file-picker ${editing ? "avatar-picker" : "post-picker"}`}>
          {editing ? <>
            <Avatar src={picture?.preview || me.avatar} name={me.name} size={86} />
            <span><Camera size={18} />Changer ma photo</span>
          </> : picture ? <>
            <PhotoImage src={picture.preview} alt="Aperçu de votre publication" />
            <span className="replace-photo">Changer de photo</span>
          </> : <><ImagePlus size={32} /><strong>Choisir une photo</strong><span>{story ? "Visible pendant 24 h" : "Ajouter à ma galerie"}</span></>}
          <input type="file" aria-label={editing ? "Photo de profil" : "Choisir une photo"} disabled={busy} accept="image/*" onChange={(e) => choose(e.target.files?.[0])} />
        </label>
        {!editing && <>
          <p className="subtext fine">{note}</p>
          <Field label="Légende (facultatif)"><input maxLength={140} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Quelques mots…" /></Field>
        </>}
        {editing ? details : !story && <details className="editor-details"><summary>Modifier mes informations</summary>{details}</details>}
        <Alert>{error}</Alert>
        <BlackButton disabled={busy}>{busy ? "Patientez…" : editing ? "Enregistrer" : story ? "Publier la story" : "Publier la photo"}<Check size={17} /></BlackButton>
      </form>
    </div>
  );
}
