"use client";

/**
 * Recherche, style Vitrine : une seule case pour tout trouver. Les magasins, les aubaines et les
 * pages du site répondent pendant qu'on écrit, sans réseau ; « Comparer » va lire toutes les
 * circulaires quand on veut tous les prix.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpen, Clock, CornerDownRight, Scale, Search, X } from "lucide-react";
import { groupByBanner, scheduleFlyers, sortBannerGroups, type MerchantGroup } from "@/lib/flyer-groups";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { normalizeSearchText } from "@/lib/pricing";
import { useProgressiveList } from "@/lib/progressive-list";
import type { PromoDealItem } from "@/lib/promos-engine";
import { findDeals, findDestinations, findStores, pushRecentSearch, searchWords, suggestSpelling, type Destination, type DestinationId } from "@/lib/site-search";
import type { FavoriteMerchant, FavoriteProduct, FlyerItem, FlyerSummary, WeightDisplayUnit } from "@/lib/types";
import { QUICK_CHIPS } from "../compare/useCompareModel";
import { useWeeklyDeals } from "../search/useWeeklyDeals";
import { CardGhosts, ProductCard, VtChip, VtRail, VtSection } from "./parts";
import { FlyerPicker, LogoTile, plural } from "./stores";
import "../../app/vitrine-compare.css";

export interface VitrineSearchProps {
  postalCode: string;
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  weightUnit: WeightDisplayUnit;
  /** Change à chaque appui sur « Recherche » : le curseur va dans la case. */
  focusNonce: number;
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onToggleList: (item: FlyerItem) => void;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onCompare: (query: string) => void;
  onGo: (page: DestinationId) => void;
}

/** Gardées sur cet appareil seulement, jamais dans le profil synchronisé. */
const RECENT_KEY = "circulaireqc_recent_searches_v1";
const DRAFT_KEY = "circulaireqc_search_draft_v1";

const IDEAS = ["Bœuf haché", "Café", "Clémentines", "Beurre", "Pizza", "Saumon", "Couches", "Œufs"];
const MAX_IDEAS = 8;
/** Aubaines montrées d'un coup. */
const RESULTS_CHUNK = 24;

function readRecent(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((q): q is string => typeof q === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
function readDraft(): string {
  try {
    return sessionStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}
function keep(store: "localStorage" | "sessionStorage", key: string, value: string | null) {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, value);
  } catch {
    // Navigation privée ou stockage plein : la recherche marche quand même.
  }
}

type SearchAction =
  | { kind: "store"; group: MerchantGroup }
  | { kind: "page"; page: Destination }
  | { kind: "spelling"; text: string }
  | { kind: "compare"; text: string };

/** Tout ce que l'appareil trouve, et les gestes à proposer : la touche Entrée fait toujours le premier. */
function resolveSearch(query: string, pool: PromoDealItem[], groups: MerchantGroup[], partial: boolean) {
  const typed = normalizeSearchText(query);
  const deals = findDeals(query, pool);
  const stores = findStores(query, groups);
  const pages = findDestinations(query);
  const words = searchWords(query);
  const ideas =
    typed.length < 2
      ? []
      : QUICK_CHIPS.map((c) => c.query).filter((q) => {
          const own = normalizeSearchText(q);
          return own !== typed && words.every((t) => own.split(" ").some((w) => w.startsWith(t)));
        });
  // « maxi » mène à sa circulaire, « mode sombre » aux réglages ; tout le reste se compare.
  const store = stores.find((g) => normalizeSearchText(g.merchant) === typed) ?? (stores.length === 1 ? stores[0] : null);
  const page = !store && deals.length === 0 ? (pages[0] ?? null) : null;
  const nothing = deals.length + stores.length + pages.length === 0;
  const spelling =
    nothing && !partial ? suggestSpelling(query, [...pool.map((d) => `${d.name} ${d.brand ?? ""}`), ...groups.map((g) => g.merchant), ...IDEAS]) : null;
  const actions: SearchAction[] = store
    ? [{ kind: "store", group: store }]
    : page
      ? [{ kind: "page", page }]
      : [...(spelling ? [{ kind: "spelling" as const, text: spelling }] : []), { kind: "compare", text: query }];
  return { deals, stores, ideas, actions, otherPages: pages.filter((p) => p !== page), nothing, hasSpelling: spelling !== null };
}

/** Des espaces insécables gardent les guillemets collés aux mots. */
const quoted = (text: string) => `«\u00a0${text}\u00a0»`;

const ACTION_ICON = { store: BookOpen, page: CornerDownRight, spelling: Search, compare: Scale } as const;
function actionText(action: SearchAction): { title: string; help: string } {
  if (action.kind === "store") {
    const n = action.group.scheduledFlyers.length;
    return { title: `Ouvrir la circulaire ${action.group.merchant}`, help: n > 1 ? `${n} cahiers à feuilleter` : "Toutes les pages, en grand" };
  }
  if (action.kind === "page") return { title: `Ouvrir ${quoted(action.page.label)}`, help: "Une page du site" };
  if (action.kind === "spelling") return { title: `Chercher ${quoted(action.text)}`, help: "Le mot le plus proche cette semaine" };
  return { title: `Comparer ${quoted(action.text)} partout`, help: "Tous les prix des circulaires, même sans grand rabais" };
}

export function VitrineSearch({
  postalCode,
  flyers,
  favoriteMerchants,
  favoriteProducts,
  weightUnit,
  focusNonce,
  isInList,
  onSelectItem,
  onToggleList,
  onToggleFavoriteMerchant,
  onOpenFlyer,
  onCompare,
  onGo,
}: VitrineSearchProps) {
  const [input, setInputState] = useState(readDraft);
  const [recent, setRecentState] = useState(readRecent);
  const [picking, setPicking] = useState<MerchantGroup | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const focusedFor = useRef(0);

  // Revenir ici par « Précédent » ne rouvre pas le clavier du téléphone ; toucher « Recherche », oui.
  useEffect(() => {
    if (focusNonce === focusedFor.current) return;
    focusedFor.current = focusNonce;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, [focusNonce]);

  const setInput = (value: string) => {
    setInputState(value);
    keep("sessionStorage", DRAFT_KEY, value || null);
  };
  const setRecent = (list: string[]) => {
    setRecentState(list);
    keep("localStorage", RECENT_KEY, list.length > 0 ? JSON.stringify(list) : null);
  };

  const query = useDeferredValue(input).trim();
  const { deals: pool, loading, failed, retry } = useWeeklyDeals(postalCode);

  const favKeys = useMemo(() => new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName))), [favoriteMerchants]);
  const groups = useMemo(() => sortBannerGroups(groupByBanner(scheduleFlyers(flyers), "all"), "pertinence", favKeys), [flyers, favKeys]);
  /** Sans les aubaines, on ne peut pas dire qu'un mot est mal écrit. */
  const partial = loading || failed;
  const found = useMemo(() => resolveSearch(query, pool, groups, partial), [query, pool, groups, partial]);
  const { deals, stores, ideas, actions, otherPages } = found;
  const { visible, remaining, showMore, sentinelRef } = useProgressiveList(deals, query, RESULTS_CHUNK);

  const remember = () => setRecent(pushRecentSearch(recent, input));
  const write = (value: string) => {
    setInput(value);
    window.scrollTo({ top: 0 });
  };
  const openStore = (group: MerchantGroup) => {
    remember();
    if (group.scheduledFlyers.length === 1) onOpenFlyer(group.primary.flyer);
    else setPicking(group);
  };
  const run = (action: SearchAction) => {
    if (action.kind === "store") openStore(action.group);
    else if (action.kind === "page") onGo(action.page.id);
    else if (action.kind === "spelling") write(action.text);
    else {
      remember();
      onCompare(action.text);
    }
  };

  const starters = useMemo(() => {
    const seen = new Set<string>();
    return [...favoriteProducts.map((f) => f.label), ...IDEAS]
      .filter((label) => {
        const key = normalizeSearchText(label);
        if (!key || seen.has(key) || label.length > 28) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_IDEAS);
  }, [favoriteProducts]);

  const tile = (group: MerchantGroup) => (
    <LogoTile
      key={group.key}
      group={group}
      favorite={favKeys.has(merchantCanonicalKey(group.merchant))}
      onOpen={() => openStore(group)}
      onToggleFavorite={() => onToggleFavoriteMerchant(group.primary.flyer)}
    />
  );

  return (
    <div className="vt-page" data-testid="vitrine-search">
      <header className="vt-title vt-find-title">
        <h1>Recherche.</h1>
        <form
          role="search"
          className="vt-search"
          onSubmit={(e) => {
            e.preventDefault();
            // Le résultat affiché peut avoir une lettre de retard : on relit ce qui est vraiment écrit.
            const typed = input.trim();
            if (typed) run(resolveSearch(typed, pool, groups, partial).actions[0]);
          }}
        >
          <label className="vt-field">
            <Search aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && input) {
                  e.preventDefault();
                  setInput("");
                }
              }}
              aria-label="Produit, marque ou magasin"
              placeholder="Produit, marque ou magasin"
            />
            {input && (
              <button
                type="button"
                className="vt-find-clear"
                aria-label="Effacer la recherche"
                onClick={() => {
                  setInput("");
                  inputRef.current?.focus();
                }}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </label>
        </form>
      </header>

      <p className="sr-only" role="status">
        {query === ""
          ? ""
          : loading
            ? "On lit les aubaines de la semaine."
            : [deals.length > 0 ? plural(deals.length, "aubaine") : "Aucune aubaine", stores.length > 0 ? plural(stores.length, "magasin") : null].filter(Boolean).join(", ")}
      </p>

      {query === "" ? (
        <>
          {recent.length > 0 && (
            <VtSection
              title="Récentes."
              action={
                <button type="button" className="vt-link" onClick={() => setRecent([])}>
                  Effacer
                </button>
              }
            >
              <div className="vt-chips">
                {recent.map((q) => (
                  <VtChip key={q} onClick={() => write(q)}>
                    {q}
                  </VtChip>
                ))}
              </div>
            </VtSection>
          )}
          <VtSection title="Essaie.">
            <div className="vt-chips">
              {starters.map((q) => (
                <VtChip key={q} onClick={() => write(q)}>
                  {q}
                </VtChip>
              ))}
            </div>
          </VtSection>
          {groups.length > 0 && (
            <VtRail title="Magasins." sub="Touche un logo pour ouvrir sa circulaire." className="vt-find-stores">
              {groups.slice(0, 18).map(tile)}
            </VtRail>
          )}
        </>
      ) : (
        <>
          <div className="vt-find-go">
            {actions.map((action) => {
              const Icon = ACTION_ICON[action.kind];
              const { title, help } = actionText(action);
              return (
                <button key={action.kind} type="button" onClick={() => run(action)}>
                  <Icon aria-hidden="true" />
                  <span>
                    <b>{title}</b>
                    <small>{help}</small>
                  </span>
                  <ArrowRight aria-hidden="true" />
                </button>
              );
            })}
          </div>

          {(ideas.length > 0 || otherPages.length > 0) && (
            <div className="vt-chips" role="group" aria-label="Suggestions">
              {ideas.map((q) => (
                <VtChip key={q} onClick={() => write(q)}>
                  {q}
                </VtChip>
              ))}
              {otherPages.map((p) => (
                <VtChip key={p.id} onClick={() => onGo(p.id)}>
                  Ouvrir {quoted(p.label)}
                </VtChip>
              ))}
            </div>
          )}

          {stores.length > (actions[0]?.kind === "store" ? 1 : 0) && (
            <VtSection title={`${plural(stores.length, "magasin")}.`}>
              <div className="vt-tiles">{stores.slice(0, 12).map(tile)}</div>
            </VtSection>
          )}

          {loading ? (
            <VtSection title="Aubaines." sub="On lit la semaine…">
              <div className="vt-grid">
                <CardGhosts count={4} />
              </div>
            </VtSection>
          ) : failed ? (
            <div className="vt-note-box" role="alert">
              <Clock aria-hidden="true" />
              <div>
                <b>Les aubaines n’ont pas pu être lues.</b>
                <span>« Comparer » marche quand même.</span>
              </div>
              <button type="button" className="vt-btn" onClick={retry}>
                Réessayer
              </button>
            </div>
          ) : deals.length > 0 ? (
            <VtSection title={`${plural(deals.length, "aubaine")}.`} sub="Les plus proches de ta recherche d’abord.">
              <div className="vt-grid">
                {visible.map((d) => (
                  <ProductCard
                    key={`${d.merchant}-${d.id}`}
                    item={d}
                    weightUnit={weightUnit}
                    inList={isInList(d.id)}
                    onOpen={() => {
                      remember();
                      onSelectItem(d);
                    }}
                    onToggleList={() => onToggleList(d)}
                  />
                ))}
              </div>
              {remaining > 0 && (
                <div ref={sentinelRef} className="vt-more-row">
                  <button type="button" className="vt-btn" onClick={showMore}>
                    Afficher plus
                  </button>
                </div>
              )}
            </VtSection>
          ) : (
            found.nothing && (
              <p className="vt-empty">
                Aucune aubaine pour {quoted(query)} cette semaine.
                {found.hasSpelling ? "" : " Essaie un mot plus court, sans marque ni format."}
              </p>
            )
          )}
        </>
      )}

      {picking && <FlyerPicker group={picking} onClose={() => setPicking(null)} onOpenFlyer={onOpenFlyer} />}
    </div>
  );
}
