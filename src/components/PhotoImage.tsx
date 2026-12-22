"use client";

import Image from "next/image";
import { ImageOff } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { getLocalPhoto } from "@/lib/local";

/** Prefer the compressed local image. Fall back to the original only if necessary. Revoke every Blob URL. */
export function PhotoImage({ src, localKey, alt, className = "", style, eager = false }: {
  src: string; localKey?: string; alt: string; className?: string; style?: CSSProperties; eager?: boolean;
}) {
  const stored = /^(local|idb):/.test(src);
  const key = stored ? src : "";
  const requestId = `${key}|${localKey || ""}`;
  const [local, setLocal] = useState<{ id: string; value: string | null }>();
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (!key) return;
    let disposed = false;
    async function resolve() {
      let url = await getLocalPhoto(key);
      if (!url && localKey && localKey !== key) url = await getLocalPhoto(localKey);
      if (disposed || !url) return;
      // L’URL d’objet est partagée et mise en cache par `local.ts` : on ne la
      // révoque jamais au démontage, sinon la photo suivante réapparaît vide.
      setLocal({ id: requestId, value: url });
    }
    void resolve();
    return () => { disposed = true; };
  }, [key, localKey, requestId]);
  const display = stored ? local?.id === requestId ? local.value : null : src;
  if (!display || display === failed) {
    return <span className={`image-fallback ${className}`} style={style} role="img" aria-label={stored && local?.id !== requestId ? "Chargement de l’image" : "Image indisponible"}><ImageOff size={25} /></span>;
  }
  return <Image unoptimized draggable={false} decoding="async" src={display} alt={alt} className={className} style={style} width={900} height={1120}
    loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} onError={() => setFailed(display)} />;
}
