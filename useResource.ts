"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import { readResourceCache, writeResourceCache } from "@/lib/resourceCache";

/** Fetch on mount and optionally while a view is visible. Ignore stale updates after navigation. */
export function useResource<T>(path: string, pollMs = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let active = true;
    let timer: number;
    const controller = new AbortController();
    // Réaffiche immédiatement la dernière réponse connue (retour depuis un
    // profil, réouverture d’une fiche) avant la revalidation en arrière-plan.
    async function load() {
      await Promise.resolve();
      const cached = readResourceCache<T>(path);
      if (active && cached !== undefined) {
        setData(cached);
        setError("");
      }
      try {
        const next = await api<T>(path, { signal: controller.signal });
        if (active) {
          writeResourceCache(path, next);
          setData(next);
          setError("");
        }
      } catch (e) {
        if (active) { setError(errorMessage(e)); setData(undefined); }
      } finally {
        if (active && pollMs) timer = window.setTimeout(tick, pollMs);
      }
    }
    function tick() {
      if (document.hidden) timer = window.setTimeout(tick, pollMs);
      else void load();
    }
    void load();
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [path, pollMs, version]);
  return { data, setData, error, refresh };
}
