"use client";

import { useEffect } from "react";

/**
 * V3.6.1 — Enregistrement du service worker avec mise à jour garantie.
 * - `updateViaCache: "none"` + `registration.update()` : le navigateur revérifie /sw.js à chaque visite.
 * - Quand un NOUVEAU service worker prend le contrôle d'une page déjà contrôlée par un ancien,
 *   on recharge UNE fois : l'utilisateur passe immédiatement à la version déployée (au lieu de
 *   rester sur une application mise en cache par l'ancien worker).
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;
    const onControllerChange = () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => registration.update().catch(() => {}))
      .catch(() => {
        // Non bloquant en développement ou dans un environnement restreint
      });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
