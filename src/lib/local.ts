/** Browser-owned media storage. Images never leave this origin/device. */
const DB_NAME = "noir_photos_v1";
const STORE = "photos";
export const localPhotoUrl = () => `local:${crypto.randomUUID()}`;
export const previewPhotoUrl = () => `idb:${crypto.randomUUID()}`;

function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Impossible d’enregistrer l’image pour le moment. Réessayez dans un instant."));
  return new Promise((resolve, reject) => {
    let refused = false;
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
    };
    open.onerror = () => { refused = true; reject(new Error("Impossible d’ouvrir le stockage d’images.")); };
    open.onblocked = () => { refused = true; reject(new Error("Fermez les autres fenêtres de l’application et réessayez.")); };
    open.onsuccess = () => {
      const db = open.result;
      if (refused) { db.close(); return; }
      db.onversionchange = () => db.close();
      try {
        const tx = db.transaction(STORE, mode);
        const operation = run(tx.objectStore(STORE));
        tx.oncomplete = () => { db.close(); resolve(operation.result); };
        tx.onabort = () => { db.close(); reject(new Error("L’image n’a pas pu être enregistrée. Vérifiez l’espace disponible.")); };
      } catch (error) { db.close(); reject(error); }
    };
  });
}

export async function putLocalPhoto(key: string, file: Blob) {
  await transact("readwrite", (store) => store.put(file, key));
}

/** Store only a raster data URL already compressed by the browser. */
export async function putPreview(data: string) {  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || data.length > 2_800_000) throw new Error("Image invalide ou trop lourde. Choisissez une autre photo.");
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  const webp = binary.slice(0, 4) === "RIFF" && binary.slice(8, 12) === "WEBP";
  if (!(match[1] === "jpeg" && jpeg || match[1] === "png" && png || match[1] === "webp" && webp)) {
    throw new Error("Le fichier ne contient pas une image valide.");
  }
  const key = previewPhotoUrl();
  await putLocalPhoto(key, new Blob([bytes], { type: `image/${match[1]}` }));
  return key;
}

/**
 * Une même photo locale peut être affichée plusieurs fois (fil, profil, visionneuse).
 * L’URL d’objet est donc mémorisée : sans ce cache, chaque montage relit IndexedDB,
 * recrée un Blob et l’image réapparaît vide pendant le décodage — visible surtout
 * sur Android pendant un défilement rapide de galerie.
 */
const MAX_CACHED_PHOTOS = 40;
const photoUrls = new Map<string, string>();

function rememberPhotoUrl(key: string, url: string) {
  photoUrls.delete(key);
  photoUrls.set(key, url);
  while (photoUrls.size > MAX_CACHED_PHOTOS) {
    const oldest = photoUrls.keys().next().value;
    if (oldest === undefined) break;
    const stale = photoUrls.get(oldest);
    photoUrls.delete(oldest);
    if (stale) URL.revokeObjectURL(stale);
  }
}

export async function getLocalPhoto(key: string): Promise<string | null> {
  const cached = photoUrls.get(key);
  if (cached) return cached;
  try {
    const file = await transact<Blob | undefined>("readonly", (store) => store.get(key));
    if (!(file instanceof Blob)) return null;
    const url = URL.createObjectURL(file);
    rememberPhotoUrl(key, url);
    return url;
  } catch { return null; }
}

/** Best-effort cleanup must never undo a successfully saved publication. */
export async function deleteLocalPhoto(key: string) {
  const cached = photoUrls.get(key);
  if (cached) {
    photoUrls.delete(key);
    URL.revokeObjectURL(cached);
  }
  await transact("readwrite", (store) => store.delete(key)).catch(() => undefined);
}

/* ---------------- Messages vocaux (2 minutes maximum) ---------------- */

/** Clé IndexedDB d’un vocal, au même format que les photos locales. */
export const voiceLocalKey = () => `idb:${crypto.randomUUID()}`;

export async function putLocalVoice(key: string, blob: Blob) {
  await putLocalPhoto(key, blob);
}

export async function getLocalVoice(key: string) {
  return getLocalPhoto(key);
}
