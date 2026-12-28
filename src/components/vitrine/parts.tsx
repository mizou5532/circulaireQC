"use client";

/**
 * Pièces communes des pages Vitrine : logo de magasin, prix, scène de produit, carte, rangée,
 * section à faire défiler, pastilles et menus. L'habillage est dans `vitrine-pages.css`.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, TrendingDown } from "lucide-react";
import { useBackToClose } from "@/lib/back-layers";
import { isHalalBadgedDeal } from "@/lib/deal-filters";
import { formatCAD, formatUnitBadge } from "@/lib/pricing";
import { analyzeProductAnatomy } from "@/lib/product-anatomy";
import { getFoodEmoji, resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import type { FlyerItem, WeightDisplayUnit } from "@/lib/types";
import {
  displayProductName,
  formatNote,
  plainLabel,
  prettyUnitBadge,
  productHue,
  splitPriceDisplay,
  validityLabel,
} from "@/lib/vitrine-format";

/** Logo très large : illisible en petit, le nom écrit est plus clair. */
const TOO_WIDE = /marche-richelieu\./;
const TALL_LOGOS = /(adonis|mayrand|rachelle-bery|tigre-geant)\./;
/** Logos qui disparaissent sur un fond sombre : ils y passent en blanc. */
const INK_LOGOS = /(adonis|avril|familiprix|pharmaprix|provigo|rachelle-bery|tigre-geant|walmart)\.(svg|png)$/;

/** Logo net du magasin ; les autres commerces ont leur nom écrit, plutôt qu'une petite image floue. */
export function MerchantLogo({ merchant, className = "" }: { merchant: string; className?: string }) {
  const src = resolveHighResBannerLogo(merchant, null);
  const [failed, setFailed] = useState(false);
  if (!src || failed || TOO_WIDE.test(src)) return <span className={`vt-wordmark ${className}`}>{merchant}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={merchant}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`vt-logo ${INK_LOGOS.test(src) ? "vt-logo-ink" : ""} ${TALL_LOGOS.test(src) ? "vt-logo-tall" : ""} ${className}`}
    />
  );
}

/** Teinte de la scène, posée en variable CSS. */
export function sceneStyle(name: string, aisle?: string | null): CSSProperties {
  return { "--vt-h": productHue(name, aisle) } as CSSProperties;
}

/** Photo détourée (fond blanc fondu dans la scène) ; sinon l'illustration de l'aliment. */
export function ProductPhoto({
  item,
  className = "",
  eager = false,
}: {
  item: Pick<FlyerItem, "name" | "aisle" | "cutoutImageUrl">;
  className?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!item.cutoutImageUrl || failed === item.cutoutImageUrl) {
    return (
      <span className={`vt-photo-emoji ${className}`} aria-hidden="true">
        {getFoodEmoji(item.name, item.aisle)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={item.cutoutImageUrl}
      alt=""
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(item.cutoutImageUrl)}
      className={`vt-photo ${className}`}
    />
  );
}

export function Price({
  display,
  price,
  originalPrice,
  className = "",
}: {
  display: string;
  price?: number | null;
  originalPrice?: number | null;
  className?: string;
}) {
  const p = splitPriceDisplay(display);
  const showOld = originalPrice != null && price != null && originalPrice > price;
  return (
    <span className={`vt-price ${p.textOnly ? "vt-price-text" : ""} ${className}`}>
      {p.main}
      {p.unit && <small>{p.unit}</small>}
      {showOld && (
        <s>
          <span className="sr-only">au lieu de </span>
          {formatCAD(originalPrice)}
        </s>
      )}
    </span>
  );
}

/** Format, prix comparable et condition d'une offre, en mots simples. */
export function describeOffer(item: FlyerItem, weightUnit: WeightDisplayUnit) {
  const anatomy = analyzeProductAnatomy(item);
  const { note } = splitPriceDisplay(item.priceDisplay);
  const trap = plainLabel(item.trapWarnings?.[0]?.badge);
  const formatText = anatomy.formatSummary && !anatomy.formatSummary.startsWith("/") ? anatomy.formatSummary : null;
  return {
    name: displayProductName(item),
    format: formatText,
    unit: prettyUnitBadge(formatUnitBadge(item.unitInfo, weightUnit)),
    points: item.loyaltyInfo
      ? `${item.loyaltyInfo.points.toLocaleString("fr-CA")}\u00a0points ${item.loyaltyInfo.programLabel.replace(/^Programme /, "")}`
      : null,
    /** Condition à connaître avant d'aller en magasin : prix membre, achat multiple, limite… */
    condition: note ?? (trap && !/carte membre/i.test(trap) ? trap : trap ? "prix membre" : null),
  };
}

type ScoredItem = FlyerItem & {
  quickScore10?: number;
  isHistoricalLow?: boolean;
  isFrontPage?: boolean;
};

/** Une seule raison d'acheter par carte, la plus forte d'abord. */
function dealReason(item: ScoredItem): { text: string; low: boolean } | null {
  if (item.isHistoricalLow) return { text: "Au plus bas", low: true };
  if (item.discountPercent && item.discountPercent >= 10) {
    return { text: `${Math.round(item.discountPercent)} % de rabais`, low: false };
  }
  if (item.isFrontPage) return { text: "En première page", low: false };
  return null;
}

export function AddButton({
  name,
  inList,
  onToggle,
  className = "",
}: {
  name: string;
  inList: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`vt-add ${className}`}
      aria-pressed={inList}
      aria-label={inList ? `Retirer ${name} de ma liste` : `Ajouter ${name} à ma liste`}
      onClick={onToggle}
    >
      {inList ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
    </button>
  );
}

export function ProductCard({
  item,
  weightUnit,
  inList,
  onOpen,
  onToggleList,
  eager = false,
}: {
  item: ScoredItem;
  weightUnit: WeightDisplayUnit;
  inList: boolean;
  onOpen: () => void;
  onToggleList: () => void;
  eager?: boolean;
}) {
  const offer = describeOffer(item, weightUnit);
  const reason = dealReason(item);
  const validity = validityLabel(item);
  const urgent = validity && validity.tone !== "normal" ? validity : null;
  const halal = isHalalBadgedDeal(item);
  return (
    <article className="vt-card" style={sceneStyle(offer.name, item.aisle)}>
      <button
        type="button"
        className="vt-card-open"
        onClick={onOpen}
        aria-label={`${offer.name}, ${item.priceDisplay}, ${item.merchant}`}
      />
      <div className="vt-card-top">
        <h3>{offer.name}</h3>
        {item.quickScore10 != null && (
          <span className="vt-note" title={`Note ${formatNote(item.quickScore10)} sur 10`}>
            <span className="sr-only">Note </span>
            {formatNote(item.quickScore10)}
          </span>
        )}
      </div>
      {offer.format && <span className="vt-card-format">{offer.format}</span>}
      {(reason || urgent || halal) && (
        <span className="vt-card-reason">
          {reason && (
            <span className={reason.low ? "vt-low" : ""}>
              {reason.low && <TrendingDown aria-hidden="true" />}
              {reason.text}
            </span>
          )}
          {halal && <span>Halal</span>}
          {urgent && <span className="vt-urgent">{urgent.text}</span>}
        </span>
      )}
      <div className="vt-card-photo">
        <ProductPhoto item={item} eager={eager} />
      </div>
      <div className="vt-card-foot">
        <div>
          <Price display={item.priceDisplay} price={item.price} originalPrice={item.originalPrice} />
          <small>
            <b>{item.merchant}</b>
            {offer.condition && <span className="vt-cond">{offer.condition}</span>}
            {offer.unit && <span>{offer.unit}</span>}
            {offer.points && <span>{offer.points}</span>}
          </small>
        </div>
        <AddButton name={offer.name} inList={inList} onToggle={onToggleList} />
      </div>
    </article>
  );
}

/** La même offre en une ligne. */
export function ProductRow({
  item,
  weightUnit,
  inList,
  onOpen,
  onToggleList,
  hideMerchant = false,
}: {
  item: ScoredItem;
  weightUnit: WeightDisplayUnit;
  inList: boolean;
  onOpen: () => void;
  onToggleList: () => void;
  /** Quand la rangée est déjà sous le logo du magasin. */
  hideMerchant?: boolean;
}) {
  const offer = describeOffer(item, weightUnit);
  return (
    <div className="vt-row" style={sceneStyle(offer.name, item.aisle)}>
      <button type="button" className="vt-row-open" onClick={onOpen} aria-label={`${offer.name}, ${item.priceDisplay}, ${item.merchant}`}>
        <span className="vt-row-photo">
          <ProductPhoto item={item} />
        </span>
        <span className="vt-row-text">
          <b>{offer.name}</b>
          <small>
            {[hideMerchant ? null : item.merchant, offer.condition ?? offer.format, offer.unit].filter(Boolean).join(", ")}
          </small>
        </span>
        <Price display={item.priceDisplay} />
      </button>
      <AddButton name={offer.name} inList={inList} onToggle={onToggleList} />
    </div>
  );
}

/** Place réservée pendant le chargement : la page ne saute pas quand les offres arrivent. */
export function CardGhosts({ count, kind = "card" }: { count: number; kind?: "card" | "cover" }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={kind === "card" ? "vt-card vt-ghost" : "vt-cover vt-ghost"} aria-hidden="true" />
      ))}
    </>
  );
}

export function VtSection({
  title,
  sub,
  action,
  children,
  className = "",
}: {
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section className={`vt-sec ${className}`} aria-labelledby={id}>
      <div className="vt-sec-head">
        <h2 id={id}>
          {title} {sub && <em>{sub}</em>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Section dont le contenu défile de côté : au doigt, à la roulette, aux flèches ou au clavier. */
export function VtRail({
  title,
  sub,
  action,
  label,
  children,
  className = "",
  follow,
}: {
  title?: string;
  sub?: ReactNode;
  action?: ReactNode;
  /** Nom lu par les lecteurs d'écran quand il n'y a pas de titre. */
  label?: string;
  children: ReactNode;
  className?: string;
  /** Quand cette valeur change, la rangée glisse jusqu'à son élément choisi (`aria-pressed`). */
  follow?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const start = el.scrollLeft < 8;
    const end = el.scrollLeft + el.clientWidth > el.scrollWidth - 8;
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [measure, children]);
  useEffect(() => {
    const el = ref.current;
    const picked = follow === undefined ? null : el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !picked) return;
    const box = el.getBoundingClientRect();
    const at = picked.getBoundingClientRect();
    const gutter = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    if (at.left >= box.left + gutter - 1 && at.right <= box.right - gutter + 1) return;
    el.scrollTo({ left: el.scrollLeft + at.left - box.left - (box.width - at.width) / 2 });
  }, [follow]);
  const move = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.82 });

  const arrows = !(edges.start && edges.end) && (
    <div className="vt-arrows">
      <button type="button" aria-label="Précédent" disabled={edges.start} onClick={() => move(-1)}>
        <ChevronLeft aria-hidden="true" />
      </button>
      <button type="button" aria-label="Suivant" disabled={edges.end} onClick={() => move(1)}>
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
  const rail = (
    <div ref={ref} className={`vt-rail ${className}`} tabIndex={0} role="group" aria-label={title ?? label} onScroll={measure}>
      {children}
    </div>
  );
  if (!title) {
    return (
      <div className="vt-rail-free">
        {rail}
        {arrows}
      </div>
    );
  }
  return (
    <VtSection
      title={title}
      sub={sub}
      action={
        <div className="vt-sec-side">
          {action}
          {arrows}
        </div>
      }
    >
      {rail}
    </VtSection>
  );
}

export function VtChip({
  pressed,
  onClick,
  children,
  disabled,
  title,
}: {
  /** Absent quand la pastille fait quelque chose au lieu de rester choisie. */
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button type="button" className="vt-chip" aria-pressed={pressed} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  );
}

export function VtSegment<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string; count?: number }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="vt-segment" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
          {o.count !== undefined && <span className="vt-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function VtSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  /** `group` range les choix sous un titre (ex. « Épiceries »). */
  options: Array<{ id: T; label: string; group?: string }>;
  onChange: (next: T) => void;
}) {
  const groups = [...new Set(options.map((o) => o.group))];
  const list = (of: typeof options) =>
    of.map((o) => (
      <option key={o.id} value={o.id}>
        {o.label}
      </option>
    ));
  return (
    <span className="vt-select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {groups.length > 1
          ? groups.map((g) => (
              <optgroup key={g ?? ""} label={g ?? "Autres"}>
                {list(options.filter((o) => o.group === g))}
              </optgroup>
            ))
          : list(options)}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

/** Vrai dès que le repère approche de l'écran (une fois vrai, le reste). */
export function useNearScreen(margin = 700) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setNear(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: `${margin}px 0px` }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near] as const;
}

const FOCUSABLE = 'a[href], button:not(:disabled), input, select, summary, [tabindex="0"]';

/**
 * Fenêtre plein écran au clavier : elle prend le focus en s'ouvrant, Tab y reste, et le focus revient
 * d'où il vient à la fermeture. Rend la référence à poser et le gestionnaire de Tab.
 */
export function useModalFocus() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const from = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => {
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  const keepFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    const root = ref.current;
    if (e.key !== "Tab" || !root) return;
    const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
    const first = all[0];
    const last = all[all.length - 1];
    const at = document.activeElement;
    if (e.shiftKey ? at === first || at === root : at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  };
  return [ref, keepFocus] as const;
}

/** Page plein écran posée par-dessus le site (Cartes, Réglages, Scanner). Échap et le bouton Retour la ferment. */
export function VtLayer({
  label,
  className = "",
  onClose,
  children,
}: {
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [ref, keepFocus] = useModalFocus();
  useBackToClose(onClose);
  return createPortal(
    <div
      ref={ref}
      className={`vt-layer ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Une fenêtre ouverte par-dessus gère ses propres touches.
        if (e.defaultPrevented || (e.target as Element).closest('dialog, [aria-modal="true"]') !== e.currentTarget) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        } else keepFocus(e);
      }}
    >
      <div className="vt-layer-in">{children}</div>
    </div>,
    document.fullscreenElement ?? document.body
  );
}

export function VtSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" className="vt-switch" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}>
      <i />
    </button>
  );
}

/** Fenêtre qui monte du bas au téléphone, au centre sur ordinateur. Échap et clic à côté la ferment. */
export function VtSheet({
  title,
  onClose,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    const from = document.activeElement;
    if (el && !el.open) el.showModal();
    // La fenêtre met le focus sur « Fermer » ; un formulaire préfère son premier champ.
    el?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      el?.close();
      // Déjà retirée de la page, la fenêtre ne rend pas le focus elle-même.
      if (document.activeElement === document.body && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="vt-sheet"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="vt-sheet-body">
        <div className="vt-sheet-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
