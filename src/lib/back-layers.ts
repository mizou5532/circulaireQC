"use client";

import { useEffect, useRef } from "react";

/** Écrans ouverts l'un par-dessus l'autre, du premier au dernier (En magasin, puis Cartes, puis une carte). */
const layers: Array<{ close: () => void }> = [];
let syncTimer: ReturnType<typeof setTimeout> | undefined;
/** Vrai pendant que l'appli recule elle-même dans l'historique (un écran fermé avec son bouton). */
let ownMove = false;

/** Combien d'écrans la page actuelle de l'historique compte. */
const layerDepth = () => Number((window.history.state as { vtLayer?: number } | null)?.vtLayer ?? 0);

const closeAboveHistory = () => {
  for (const layer of layers.slice(layerDepth()).reverse()) layer.close();
};

/** Une page d'historique par écran ouvert : Retour en ferme un seul, et rien ne traîne une fois tout fermé. */
function matchHistory() {
  const depth = layerDepth();
  if (depth > layers.length) {
    ownMove = true;
    window.addEventListener("popstate", () => setTimeout(() => (ownMove = false)), { once: true });
    window.history.go(layers.length - depth);
  }
  for (let next = depth + 1; next <= layers.length; next += 1) window.history.pushState({ vtLayer: next }, "");
}

/**
 * À demander pendant un `popstate` : ce mouvement ne concerne-t-il qu'un écran posé par-dessus la page ?
 * Alors l'onglet, la circulaire et la recherche en dessous ne bougent pas.
 */
export const isLayerNavigation = () => ownMove || layers.length > layerDepth();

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
