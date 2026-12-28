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

/** Écrans ouverts l'un par-dessus l'autre, du premier au dernier (En magasin, puis Cartes, puis une carte). */
const layers: Array<{ close: () => void }> = [];
let syncTimer: ReturnType<typeof setTimeout> | undefined;

/** Combien d'écrans la page actuelle de l'historique compte. */
const layerDepth = () => Number((window.history.state as { vtLayer?: number } | null)?.vtLayer ?? 0);

const closeAboveHistory = () => {
  for (const layer of layers.slice(layerDepth()).reverse()) layer.close();
};

/** Une page d'historique par écran ouvert : Retour en ferme un seul, et rien ne traîne une fois tout fermé. */
function matchHistory() {
  const depth = layerDepth();
  if (depth > layers.length) window.history.go(layers.length - depth);
  for (let next = depth + 1; next <= layers.length; next += 1) window.history.pushState({ vtLayer: next }, "");
}

/** Le bouton Retour du téléphone ferme l'écran ouvert au lieu de quitter la page. */
export function useBackToClose(onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const layer = { close: () => close.current() };
    const changed = () => {
      // Un écran qui en remplace un autre garde la même page d'historique.
      clearTimeout(syncTimer);
      syncTimer = setTimeout(matchHistory, 0);
    };
    if (layers.length === 0) window.addEventListener("popstate", closeAboveHistory);
    layers.push(layer);
    changed();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      if (layers.length === 0) window.removeEventListener("popstate", closeAboveHistory);
      changed();
    };
  }, []);
}
