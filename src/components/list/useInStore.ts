"use client";

import { useEffect } from "react";

type WakeLockLike = { release: () => Promise<void> };

/** Garde l'écran allumé tant que la page est ouverte (en magasin). Sans effet là où ce n'est pas permis. */
export function useScreenAwake() {
  useEffect(() => {
    const wakeLock = (navigator as { wakeLock?: { request: (type: "screen") => Promise<WakeLockLike> } }).wakeLock;
    if (!wakeLock) return;
    let lock: WakeLockLike | null = null;
    let over = false;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock.request("screen").then(
        (got) => {
          if (over) void got.release().catch(() => undefined);
          else lock = got;
        },
        () => undefined // Pile faible ou refus : l'écran se met en veille comme d'habitude.
      );
    };
    ask();
    // Le navigateur rend le verrou quand on change d'application : on le reprend au retour.
    document.addEventListener("visibilitychange", ask);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}
