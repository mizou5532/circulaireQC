/**
 * Audit déc. 2026 (PERF-8) : une longue liste (« Afficher tout le catalogue », ~460 cartes) est
 * affichée par tranches. Les premières cartes arrivent tout de suite ; les suivantes s'ajoutent
 * quand on approche du bas, ou d'un clic sur « Afficher plus ». Le compteur garde le vrai total.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const PROGRESSIVE_CHUNK = 60;

/** Nombre de cartes à montrer après une demande de plus, sans jamais dépasser le total. */
export function nextVisibleCount(current: number, total: number, chunk = PROGRESSIVE_CHUNK): number {
  return Math.min(total, Math.max(0, current) + chunk);
}

/** Nombre de cartes montrées au départ (ou après un changement de filtre). */
export function initialVisibleCount(total: number, chunk = PROGRESSIVE_CHUNK): number {
  return Math.min(total, chunk);
}

/**
 * Tranche visible d'une liste. `resetKey` change quand les filtres changent : on revient à la
 * première tranche. Retourne aussi une référence à poser sur un repère en bas de la liste : quand
 * il approche de l'écran, la tranche suivante s'ajoute toute seule.
 */
export function useProgressiveList<T>(items: T[], resetKey: string, chunk = PROGRESSIVE_CHUNK) {
  const [state, setState] = useState({ key: resetKey, count: chunk });
  const count = state.key === resetKey ? state.count : chunk;
  if (state.key !== resetKey) setState({ key: resetKey, count: chunk });
  const visible = items.length > count ? items.slice(0, count) : items;
  const remaining = Math.max(0, items.length - visible.length);
  const showMore = useCallback(
    () => setState((s) => ({ key: resetKey, count: nextVisibleCount(s.key === resetKey ? s.count : chunk, items.length, chunk) })),
    [resetKey, items.length, chunk]
  );
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || remaining === 0 || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) showMore();
      },
      { rootMargin: "800px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [remaining, showMore]);
  return { visible, remaining, showMore, sentinelRef };
}
