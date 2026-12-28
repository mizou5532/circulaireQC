"use client";

/**
 * Menus du style Vitrine : grand menu à gauche sur ordinateur, barre flottante et page « Plus »
 * au téléphone. Mêmes destinations que les autres styles, aucune en moins.
 */
import { useEffect, useRef } from "react";
import {
  BookOpen,
  ChevronRight,
  Ellipsis,
  Search,
  ShoppingBag,
  Tag,
  type LucideIcon,
} from "lucide-react";
import type { NavTab } from "@/lib/url-nav";
import { formatPostalCode } from "@/lib/vitrine-format";

const ISSUES_URL = "https://github.com/mizou5532/circulaireQC/issues";

const BIG_TABS: Array<{ id: NavTab; label: string }> = [
  { id: "circulaires", label: "Circulaires" },
  { id: "promos", label: "Aubaines" },
  { id: "favoris", label: "Favoris" },
  { id: "comparer", label: "Comparer" },
  { id: "planificateur", label: "Planificateur" },
  { id: "liste", label: "Ma liste" },
  { id: "budget", label: "Budget" },
];

const DOCK_TABS: Array<{ id: NavTab; label: string; icon: LucideIcon }> = [
  { id: "circulaires", label: "Circulaires", icon: BookOpen },
  { id: "promos", label: "Aubaines", icon: Tag },
  { id: "liste", label: "Ma liste", icon: ShoppingBag },
];

export interface VitrineNavProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  onHome: () => void;
  onSearch: () => void;
  /** Télécharge la page Recherche dès qu'on s'en approche. */
  searchPreloadProps: Record<string, () => void>;
  onOpenWallet: () => void;
  onOpenScanner: () => void;
  onOpenSettings: () => void;
  onOpenSector: () => void;
  onOpenHelp: () => void;
  /** Précharge la fenêtre des Réglages au survol, comme dans les autres styles. */
  settingsPreloadProps: Record<string, () => void>;
  postalCode: string;
  synced: boolean;
  listUnchecked: number;
  listTitle: string;
  favoritesCount: number;
  cardsCount: number;
  /** Liste affichée à droite de la page (grands écrans) ; absent quand la page ne s'y prête pas. */
  sidePanel: { open: boolean; onToggle: () => void } | null;
  moreOpen: boolean;
  onToggleMore: (open: boolean) => void;
}

export function VitrineSideNav(props: VitrineNavProps) {
  const { activeTab, onNavigate, listUnchecked, listTitle, sidePanel } = props;
  return (
    <nav className="vt-nav" aria-label="Navigation principale" data-testid="vitrine-sidebar">
      <button type="button" className="vt-brand" onClick={props.onHome}>
        CirculaireQC
      </button>
      {BIG_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="vt-big"
          onClick={() => onNavigate(tab.id)}
          aria-current={activeTab === tab.id ? "page" : undefined}
        >
          {tab.label}
          {tab.id === "liste" && listUnchecked > 0 && (
            <span className="vt-badge" title={listTitle} aria-label={listTitle}>
              {listUnchecked}
            </span>
          )}
        </button>
      ))}
      <div className="vt-small">
        {sidePanel && (
          <button
            type="button"
            className="vt-wide-only"
            aria-pressed={sidePanel.open}
            onClick={sidePanel.onToggle}
          >
            {sidePanel.open ? "Cacher la liste à droite" : "Garder ma liste à droite"}
          </button>
        )}
        <button
          type="button"
          {...props.searchPreloadProps}
          onClick={props.onSearch}
          aria-current={activeTab === "recherche" ? "page" : undefined}
          title="Recherche (touche /)"
        >
          Recherche
        </button>
        <button type="button" onClick={props.onOpenWallet}>
          Cartes fidélité
        </button>
        <button type="button" onClick={props.onOpenScanner}>
          Scanner
        </button>
        <button type="button" {...props.settingsPreloadProps} onClick={props.onOpenSettings}>
          Réglages
        </button>
        <button type="button" onClick={props.onOpenHelp}>
          Aide
        </button>
        <button
          type="button"
          {...props.settingsPreloadProps}
          onClick={props.onOpenSector}
          title={`Secteur et synchronisation${props.synced ? " (à jour)" : ""}`}
        >
          {formatPostalCode(props.postalCode)}
          {props.synced && <span className="vt-dot" aria-hidden="true" />}
        </button>
      </div>
    </nav>
  );
}

export function VitrineDock(props: VitrineNavProps) {
  const { activeTab, moreOpen, listUnchecked, listTitle } = props;
  const inMore = activeTab !== "recherche" && !DOCK_TABS.some((t) => t.id === activeTab);
  return (
    <>
      <nav className="vt-dock" aria-label="Navigation mobile" data-testid="mobile-bottom-nav">
        <div className="vt-dock-tabs">
          {DOCK_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => props.onNavigate(id)}
              aria-current={activeTab === id && !moreOpen ? "page" : undefined}
            >
              <Icon aria-hidden="true" strokeWidth={activeTab === id && !moreOpen ? 2.3 : 1.9} />
              <span>{label}</span>
              {id === "liste" && listUnchecked > 0 && (
                <span className="vt-badge" aria-label={listTitle}>
                  {listUnchecked}
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-current={inMore && !moreOpen ? "page" : undefined}
            onClick={() => props.onToggleMore(!moreOpen)}
          >
            <Ellipsis aria-hidden="true" />
            <span>Plus</span>
          </button>
        </div>
        <button
          type="button"
          className="vt-dock-search"
          aria-label="Recherche"
          aria-current={activeTab === "recherche" && !moreOpen ? "page" : undefined}
          {...props.searchPreloadProps}
          onClick={props.onSearch}
        >
          <Search aria-hidden="true" />
        </button>
      </nav>
      {moreOpen && <VitrineMore {...props} />}
    </>
  );
}

function VitrineMore(props: VitrineNavProps) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const { onToggleMore } = props;

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onToggleMore(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onToggleMore]);

  /** Ouvre une fenêtre (cartes, scanneur…) : la page « Plus » se referme derrière. */
  const open = (action: () => void) => () => {
    onToggleMore(false);
    action();
  };

  return (
    <section className="vt-more" aria-labelledby="vt-more-title" data-testid="vitrine-more">
      <div className="vt-title">
        <h1 id="vt-more-title" ref={headingRef} tabIndex={-1} style={{ outline: "none" }}>
          Plus.
        </h1>
      </div>
      <div className="vt-more-list">
        <button type="button" onClick={() => props.onNavigate("favoris")}>
          Favoris
          {props.favoritesCount > 0 && <small>{props.favoritesCount}</small>}
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" onClick={() => props.onNavigate("comparer")}>
          Comparer
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" onClick={() => props.onNavigate("planificateur")}>
          Planificateur
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" onClick={() => props.onNavigate("budget")}>
          Budget
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" onClick={open(props.onOpenWallet)}>
          Cartes fidélité
          {props.cardsCount > 0 && <small>{props.cardsCount}</small>}
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" onClick={open(props.onOpenScanner)}>
          Scanner
          <ChevronRight aria-hidden="true" />
        </button>
        <button
          type="button"
          {...props.settingsPreloadProps}
          onClick={open(props.onOpenSettings)}
        >
          Réglages
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" {...props.settingsPreloadProps} onClick={open(props.onOpenSector)}>
          Mon secteur
          <small>{formatPostalCode(props.postalCode)}</small>
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" onClick={open(props.onOpenHelp)}>
          Aide
          <ChevronRight aria-hidden="true" />
        </button>
        <a href={ISSUES_URL} target="_blank" rel="noreferrer">
          Signaler un problème
          <ChevronRight aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
