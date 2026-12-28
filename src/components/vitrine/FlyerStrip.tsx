"use client";

/**
 * Les pages d'une circulaire, à la suite : côte à côte (ordinateur) ou l'une sous l'autre (téléphone).
 *
 * Tout est en pourcentages de la page : agrandir ne change qu'une variable CSS (`--z`), sans repasser
 * par React. Les images et les produits n'existent que pour les pages proches de l'écran.
 * Deux doigts, Ctrl + molette ou les boutons agrandissent ; un doigt, la molette ou la souris déplacent.
 */
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { Check, Plus } from "lucide-react";
import {
  clampStripZoom,
  itemBox,
  itemsByPageIndex,
  nextStripZoom,
  pageAspect,
  pageTiles,
  pickTileLevel,
} from "@/lib/flyer-strip";
import { resolveOfferTiming } from "@/lib/offer-timing";
import type { ReaderLayout } from "@/lib/reader-layout";
import type { FlyerDetailResponse, FlyerItem, FlyerPage } from "@/lib/types";
import { formatNote, validityLabel } from "@/lib/vitrine-format";
import type { FlyerPageCanvasHandle } from "../FlyerPageCanvas";

/** Ce que chaque produit doit savoir de l'écran autour de lui. */
export interface StripMarks {
  /** Faux : on regarde les pages sans pouvoir toucher les produits. */
  touchable: boolean;
  /** Montrer les offres d'un jour déjà passé (estompées). */
  showExpired: boolean;
  /** Vrai : un toucher encercle le produit et le met dans la liste. */
  circleMode: boolean;
  /** Filtre actif : les produits absents de l'ensemble s'effacent. */
  lit: Set<number> | null;
  /** Écrire la note des produits retenus par le filtre. */
  showNotes: boolean;
  selectedId: number | null;
  focusId: number | null;
  focusLabel: string | null;
  scores: Map<number, number>;
  isInList: (flyerItemId: number) => boolean;
  onOpen: (item: FlyerItem) => void;
  onToggleList: (item: FlyerItem) => void;
}

interface FlyerStripProps {
  ref?: Ref<FlyerPageCanvasHandle>;
  detail: FlyerDetailResponse;
  layout: ReaderLayout;
  pageIdx: number;
  onPageChange: (idx: number) => void;
  onZoomChange: (zoom: number) => void;
  /** Aller à ce produit dès qu'il change (résultat de recherche, saut depuis une autre offre). */
  goToItem: FlyerItem | null;
  onArrived?: () => void;
  /** La molette agrandit (choix « Souris » des réglages) au lieu de faire défiler. */
  wheelZooms: boolean;
  marks: StripMarks;
  label: string;
}

const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const FlyerStrip = memo(function FlyerStrip({
  ref,
  detail,
  layout,
  pageIdx,
  onPageChange,
  onZoomChange,
  goToItem,
  onArrived,
  wheelZooms,
  marks,
  label,
}: FlyerStripProps) {
  const { flyer, pages, items } = detail;
  const box = useRef<HTMLDivElement | null>(null);
  const zoom = useRef(1);
  /** Page déjà signalée au parent : un numéro différent veut dire qu'on nous demande d'y aller. */
  const told = useRef(-1);
  const wentTo = useRef<number | null>(null);
  /** Pendant un déplacement demandé, le défilement ne change pas le numéro de page. */
  const travelling = useRef(false);
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set([pageIdx, pageIdx + 1]));
  const [size, setSize] = useState<{ page: number; density: number; base: number } | null>(null);
  const [brokenLevels, setBrokenLevels] = useState(false);
  const failures = useRef(0);

  const byPage = useMemo(() => itemsByPageIndex(pages, items), [pages, items]);

  /* ---------- Mesurer : quelle grosseur d'image demander ---------- */

  const measure = useCallback(() => {
    const first = box.current?.querySelector<HTMLElement>(".vt-leaf");
    if (!first) return;
    const page = Math.round(layout === "row" ? first.offsetHeight : first.offsetWidth);
    if (!page) return;
    const density = window.devicePixelRatio || 1;
    setSize((prev) =>
      prev && prev.page === page && prev.density === density
        ? prev
        : { page, density, base: Math.round(page / zoom.current) }
    );
  }, [layout]);

  /* ---------- Se déplacer ---------- */

  const travel = useCallback((left: number, top: number, instant: boolean) => {
    const el = box.current;
    if (!el) return;
    travelling.current = true;
    el.scrollTo({ left, top, behavior: instant || calmMotion() ? "instant" : "smooth" });
  }, []);

  const showPage = useCallback(
    (idx: number, instant = false) => {
      const el = box.current;
      const page = el?.children[idx] as HTMLElement | undefined;
      if (!el || !page) return;
      if (layout === "row") {
        const room = el.clientWidth - page.offsetWidth;
        travel(page.offsetLeft - Math.max(12, room / 2), el.scrollTop, instant);
      } else {
        travel(el.scrollLeft, page.offsetTop - 12, instant);
      }
    },
    [layout, travel]
  );

  const showItem = useCallback(
    (item: FlyerItem, instant = false) => {
      const el = box.current;
      const idx = byPage.findIndex((list) => list.some((it) => it.id === item.id));
      const page = el?.children[idx] as HTMLElement | undefined;
      if (!el || !page) return;
      const at = itemBox(item, pages[idx]);
      const x = page.offsetLeft + ((at.left + at.width / 2) / 100) * page.offsetWidth;
      const y = page.offsetTop + ((at.top + at.height / 2) / 100) * page.offsetHeight;
      travel(x - el.clientWidth / 2, y - el.clientHeight / 2, instant);
      if (told.current !== idx) {
        told.current = idx;
        onPageChange(idx);
      }
    },
    [byPage, pages, travel, onPageChange]
  );

  /** Agrandit autour d'un point de l'écran : ce qui est sous les doigts y reste. */
  const zoomAt = useCallback(
    (next: number, clientX?: number, clientY?: number) => {
      const el = box.current;
      if (!el) return;
      const z = clampStripZoom(next);
      if (Math.abs(z - zoom.current) < 0.001) return;
      const rect = el.getBoundingClientRect();
      const px = (clientX ?? rect.left + rect.width / 2) - rect.left;
      const py = (clientY ?? rect.top + rect.height / 2) - rect.top;
      const x = el.scrollLeft + px;
      const y = el.scrollTop + py;
      let page: HTMLElement | null = null;
      let best = Infinity;
      for (const child of el.children) {
        const c = child as HTMLElement;
        const away =
          layout === "row"
            ? Math.max(c.offsetLeft - x, x - c.offsetLeft - c.offsetWidth, 0)
            : Math.max(c.offsetTop - y, y - c.offsetTop - c.offsetHeight, 0);
        if (away < best) {
          best = away;
          page = c;
        }
      }
      if (!page) return;
      const fx = (x - page.offsetLeft) / page.offsetWidth;
      const fy = (y - page.offsetTop) / page.offsetHeight;
      zoom.current = z;
      el.style.setProperty("--z", String(z));
      travelling.current = true;
      el.scrollLeft = page.offsetLeft + fx * page.offsetWidth - px;
      el.scrollTop = page.offsetTop + fy * page.offsetHeight - py;
      onZoomChange(z);
    },
    [layout, onZoomChange]
  );

  const glide = useRef(0);
  const zoomTo = useCallback(
    (target: number, clientX?: number, clientY?: number) => {
      cancelAnimationFrame(glide.current);
      const from = zoom.current;
      const to = clampStripZoom(target);
      if (calmMotion()) {
        zoomAt(to, clientX, clientY);
        return;
      }
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 180);
        zoomAt(from + (to - from) * (1 - (1 - t) ** 3), clientX, clientY);
        if (t < 1) glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    },
    [zoomAt]
  );
  useEffect(() => () => cancelAnimationFrame(glide.current), []);

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (delta) => zoomTo(nextStripZoom(zoom.current, delta > 0 ? 1 : -1)),
      setZoom: (z) => zoomAt(z),
      resetCamera: () => {
        onZoomChange(zoom.current);
        zoomTo(1);
      },
      centerOnItem: (item) => showItem(item),
    }),
    [zoomTo, zoomAt, showItem, onZoomChange]
  );

  /* ---------- Ouverture, changement de disposition, demandes du parent ---------- */

  const shownLayout = useRef<ReaderLayout | null>(null);
  useLayoutEffect(() => {
    const fresh = shownLayout.current !== layout;
    if (fresh) {
      shownLayout.current = layout;
      zoom.current = 1;
      box.current?.style.setProperty("--z", "1");
      onZoomChange(1);
      measure();
    }
    if (goToItem && wentTo.current !== goToItem.id) {
      wentTo.current = goToItem.id;
      showItem(goToItem, fresh);
      onArrived?.();
      return;
    }
    if (!goToItem) wentTo.current = null;
    if (fresh || told.current !== pageIdx) {
      const first = told.current === -1 && pageIdx === 0;
      // Page voisine : on glisse. Plus loin : on saute, sans charger les pages traversées.
      const far = Math.abs(pageIdx - told.current) > 1;
      told.current = pageIdx;
      if (!first) showPage(pageIdx, fresh || far);
    }
  }, [layout, pageIdx, goToItem, measure, showItem, showPage, onArrived, onZoomChange]);

  /* ---------- Images et produits : seulement les pages proches ---------- */

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        setNear((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const idx = Number((e.target as HTMLElement).dataset.idx);
            if (e.isIntersecting) next.add(idx);
            else next.delete(idx);
          }
          return next.size === prev.size && [...next].every((i) => prev.has(i)) ? prev : next;
        });
      },
      { root: el, rootMargin: "70% 60%" }
    );
    for (const child of el.children) io.observe(child);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    ro?.observe(el);
    return () => {
      io.disconnect();
      ro?.disconnect();
    };
  }, [pages, measure]);

  /* ---------- Défilement : quelle page regarde-t-on ? ---------- */

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let frame = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      travelling.current = false;
      measure();
    };
    const look = () => {
      frame = 0;
      if (travelling.current) return;
      // Le point de lecture glisse d'un bord à l'autre : première page au départ, dernière page à la fin.
      const row = layout === "row";
      const at = row ? el.scrollLeft : el.scrollTop;
      const view = row ? el.clientWidth : el.clientHeight;
      const max = Math.max(1, (row ? el.scrollWidth : el.scrollHeight) - view);
      const point = at + view * Math.min(1, Math.max(0, at / max));
      let idx = 0;
      for (let i = 0; i < el.children.length; i += 1) {
        const c = el.children[i] as HTMLElement;
        if ((row ? c.offsetLeft : c.offsetTop) <= point + 1) idx = i;
      }
      if (idx !== told.current) {
        told.current = idx;
        onPageChange(idx);
      }
    };
    const onScroll = () => {
      clearTimeout(idle);
      idle = setTimeout(settle, 160);
      if (!frame) frame = requestAnimationFrame(look);
    };
    const release = () => {
      travelling.current = false;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("pointerdown", release, { passive: true });
    return () => {
      clearTimeout(idle);
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointerdown", release);
    };
  }, [layout, measure, onPageChange]);

  /* ---------- Molette, deux doigts, glisser à la souris ---------- */

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let slide = 0;
    let slideTo = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const settled = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        travelling.current = false;
        measure();
      }, 180);
    };
    const pinchZoom = (z: number, x: number, y: number) => {
      cancelAnimationFrame(glide.current);
      zoomAt(z, x, y);
      settled();
    };
    const onWheel = (e: WheelEvent) => {
      const lines = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1;
      const dy = e.deltaY * lines;
      if (e.ctrlKey || e.metaKey || wheelZooms) {
        e.preventDefault();
        // Deux doigts sur un pavé tactile envoient de petits pas ; un cran de molette, un gros : on le retient.
        const amount = Math.max(-24, Math.min(24, dy));
        pinchZoom(zoom.current * Math.exp(-amount * 0.01), e.clientX, e.clientY);
        return;
      }
      travelling.current = false;
      const flat = el.scrollHeight <= el.clientHeight + 2;
      if (layout !== "row" || !flat || e.shiftKey || Math.abs(dy) <= Math.abs(e.deltaX * lines)) return;
      e.preventDefault();
      if (Math.abs(dy) < 40 || calmMotion()) {
        el.scrollLeft += dy;
        return;
      }
      // Cran de molette : on glisse vers la cible au lieu de sauter.
      const max = el.scrollWidth - el.clientWidth;
      slideTo = Math.max(0, Math.min(max, (slide ? slideTo : el.scrollLeft) + dy * 1.6));
      if (slide) return;
      const go = () => {
        const left = slideTo - el.scrollLeft;
        if (Math.abs(left) < 2) {
          el.scrollLeft = slideTo;
          slide = 0;
          return;
        }
        el.scrollLeft += left * 0.24 + Math.sign(left);
        slide = requestAnimationFrame(go);
      };
      slide = requestAnimationFrame(go);
    };

    let pinch: { d: number; z: number } | null = null;
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onTouchStart = (e: TouchEvent) => {
      cancelAnimationFrame(slide);
      slide = 0;
      if (e.touches.length !== 2) return;
      e.preventDefault();
      pinch = { d: Math.max(20, spread(e.touches)), z: zoom.current };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const [a, b] = [e.touches[0], e.touches[1]];
      pinchZoom(
        pinch.z * (spread(e.touches) / pinch.d),
        (a.clientX + b.clientX) / 2,
        (a.clientY + b.clientY) / 2
      );
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    // Safari sur Mac : le pincement du pavé tactile arrive par ces événements à lui.
    let gestureFrom = 1;
    const onGesture = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      if (e.type === "gesturestart") gestureFrom = zoom.current;
      else if (!pinch) pinchZoom(gestureFrom * g.scale, g.clientX, g.clientY);
    };

    let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      cancelAnimationFrame(slide);
      slide = 0;
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        el.dataset.dragging = "";
        el.setPointerCapture(e.pointerId);
      }
      el.scrollLeft = drag.left - dx;
      el.scrollTop = drag.top - dy;
    };
    const onUp = () => {
      if (drag?.moved) {
        // Relâcher après avoir déplacé la page n'est pas un clic sur le produit dessous.
        const stop = (c: Event) => {
          c.stopPropagation();
          c.preventDefault();
        };
        el.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => el.removeEventListener("click", stop, { capture: true }), 60);
      }
      delete el.dataset.dragging;
      drag = null;
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: false });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    for (const g of ["gesturestart", "gesturechange", "gestureend"]) el.addEventListener(g, onGesture, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    return () => {
      cancelAnimationFrame(slide);
      clearTimeout(settle);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      for (const g of ["gesturestart", "gesturechange", "gestureend"]) el.removeEventListener(g, onGesture);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
    };
  }, [layout, measure, wheelZooms, zoomAt]);

  /** Une grosseur d'image absente chez le fournisseur : on revient à la plus fine, toujours publiée. */
  const onTileError = useCallback(() => {
    failures.current += 1;
    if (failures.current === 3) setBrokenLevels(true);
  }, []);

  const last = flyer.resolutions.length - 1;
  return (
    <div
      ref={box}
      className="vt-strip"
      data-layout={layout}
      data-circle={marks.circleMode || undefined}
      role="group"
      aria-label={label}
      style={{ "--z": 1 } as CSSProperties}
    >
      {pages.map((page, idx) => {
        const width = size ? (layout === "row" ? size.page * pageAspect(page) : size.page) : 0;
        const base = size ? (layout === "row" ? size.base * pageAspect(page) : size.base) : 0;
        const level = brokenLevels ? last : pickTileLevel(flyer.resolutions, page, width, size?.density);
        const under = brokenLevels ? last : pickTileLevel(flyer.resolutions, page, base, size?.density);
        return (
          <StripPage
            key={page.id}
            idx={idx}
            page={page}
            flyer={flyer}
            items={byPage[idx]}
            level={size && near.has(idx) ? level : null}
            under={size && near.has(idx) && under < level ? under : null}
            marks={marks}
            onTileError={onTileError}
          />
        );
      })}
    </div>
  );
});

const StripPage = memo(function StripPage({
  idx,
  page,
  flyer,
  items,
  level,
  under,
  marks,
  onTileError,
}: {
  idx: number;
  page: FlyerPage;
  flyer: FlyerDetailResponse["flyer"];
  items: FlyerItem[];
  /** Grosseur d'image affichée ; rien quand la page est loin de l'écran. */
  level: number | null;
  /** Image plus légère gardée dessous pendant que la fine se charge. */
  under: number | null;
  marks: StripMarks;
  onTileError: () => void;
}) {
  const near = level !== null;
  const tiles = useMemo(
    () => [
      ...(under !== null ? pageTiles(flyer, page, under) : []),
      ...(level !== null ? pageTiles(flyer, page, level) : []),
    ],
    [flyer, page, level, under]
  );
  return (
    <section
      className="vt-leaf"
      data-idx={idx}
      aria-label={`Page ${idx + 1}`}
      style={{ "--ar": pageAspect(page) } as CSSProperties}
    >
      {tiles.map((t) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={t.key}
          src={t.url}
          alt=""
          decoding="async"
          draggable={false}
          onError={onTileError}
          style={{ left: `${t.left}%`, top: `${t.top}%`, width: `${t.width}%`, height: `${t.height}%` }}
        />
      ))}
      {near && marks.touchable && <Spots page={page} items={items} marks={marks} />}
    </section>
  );
});

/** Tracés à main levée : quatre gestes, pour que deux produits voisins ne soient pas encerclés pareil. */
const RINGS = [
  "M61 5C28 0 3 17 3 50c0 35 30 47 56 46 27-1 39-21 38-47C96 21 74 5 43 9",
  "M40 5C71-1 97 16 97 48c0 34-29 49-55 48C16 95 3 76 4 50 5 23 27 7 58 8",
  "M66 8C36-2 4 12 3 47c-1 33 27 50 55 49 26-1 40-19 39-46C96 25 78 9 50 6",
  "M35 94C5 88-1 58 6 36 14 11 37 3 58 4c28 1 41 22 39 47-2 27-22 44-50 45",
];

/** « dès mar. 29 déc. » devient « Dès mar. » : la semaine est déjà écrite en haut, la place manque ici. */
const shortTag = (text: string) => (text.charAt(0).toUpperCase() + text.slice(1)).replace(/\s\d+\S*\s\S+$/, "").replace(/\s*\(.*\)$/, "");

function Spots({ page, items, marks }: { page: FlyerPage; items: FlyerItem[]; marks: StripMarks }) {
  const spots = useMemo(() => {
    const now = new Date();
    return (
      items
        .map((item) => ({ item, box: itemBox(item, page), timing: resolveOfferTiming(item, now) }))
        // Les petites offres passent par-dessus les grandes quand elles se chevauchent.
        .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)
    );
  }, [items, page]);
  return spots.map(({ item, box, timing }) => {
    if (timing.isExpired && !marks.showExpired) return null;
    const added = marks.isInList(item.id);
    const lit = marks.lit === null || (marks.lit.has(item.id) && !timing.isExpired);
    const focus = marks.focusId === item.id;
    const score = marks.scores.get(item.id);
    const tag = focus
      ? marks.focusLabel
      : timing.isExpired
        ? "Terminé"
        : marks.showNotes && lit && score !== undefined
          ? formatNote(score)
          : timing.isLimitedDays && lit
            ? shortTag(validityLabel(item)?.text ?? "offre courte")
            : null;
    return (
      <div
        key={item.id}
        className="vt-spot"
        data-off={lit ? undefined : ""}
        data-hit={marks.lit !== null && lit ? "" : undefined}
        data-expired={timing.isExpired ? "" : undefined}
        data-selected={marks.selectedId === item.id ? "" : undefined}
        data-focus={focus ? (box.top < 7 ? "below" : "above") : undefined}
        style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }}
      >
        <button
          type="button"
          className="vt-spot-open"
          aria-label={`${item.name}, ${item.priceDisplay}${added ? ", dans ta liste" : ""}`}
          aria-pressed={marks.circleMode ? added : undefined}
          onClick={() => (marks.circleMode ? marks.onToggleList(item) : marks.onOpen(item))}
        />
        {added && (
          <svg className="vt-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={RINGS[item.id % RINGS.length]} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {tag && <span className="vt-spot-tag">{tag}</span>}
        {!marks.circleMode && (
          <button
            type="button"
            className="vt-spot-add"
            tabIndex={-1}
            aria-label={added ? `Retirer ${item.name} de ma liste` : `Ajouter ${item.name} à ma liste`}
            onClick={() => marks.onToggleList(item)}
          >
            {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          </button>
        )}
      </div>
    );
  });
}
