"use client";

import { useEffect, useRef } from "react";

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

/** Le bouton Retour du téléphone ferme l'écran ouvert au lieu de quitter la page. */
export function useBackToClose(onClose: () => void) {
  const close = useRef(onClose);
  const open = useRef(false);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const isOurs = () => Boolean((window.history.state as { vtLayer?: boolean } | null)?.vtLayer);
    open.current = true;
    if (!isOurs()) window.history.pushState({ vtLayer: true }, "");
    const onPop = () => close.current();
    window.addEventListener("popstate", onPop);
    return () => {
      open.current = false;
      window.removeEventListener("popstate", onPop);
      setTimeout(() => {
        if (!open.current && isOurs()) window.history.back();
      }, 0);
    };
  }, []);
}
