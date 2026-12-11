// Audit 11 déc. 2026 (C4) : garde une zone défilante à la même position pendant qu'un
// changement d'apparence (thème appliqué juste après le rendu) modifie la page.
type Raf = (cb: () => void) => number;
type CancelRaf = (id: number) => void;

export function keepScrollTop(
  el: { scrollTop: number },
  top: number,
  frames = 2,
  raf: Raf = (cb) => requestAnimationFrame(cb),
  cancel: CancelRaf = (id) => cancelAnimationFrame(id)
): () => void {
  el.scrollTop = top;
  let id: number | null = null;
  let left = frames;
  const tick = () => {
    if (el.scrollTop !== top) el.scrollTop = top;
    left -= 1;
    id = left > 0 ? raf(tick) : null;
  };
  if (left > 0) id = raf(tick);
  return () => {
    if (id !== null) cancel(id);
  };
}
