"use client";

import { useSyncExternalStore } from "react";

/** Vrai quand l'écran répond à la condition (par défaut : assez large pour un panneau de côté). */
export function useWideScreen(query = "(min-width: 1024px)"): boolean {
  return useSyncExternalStore(
    (changed) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", changed);
      return () => mq.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches,
    () => true
  );
}
