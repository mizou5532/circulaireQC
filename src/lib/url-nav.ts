export type NavTab =
  | "circulaires"
  | "promos"
  | "comparer"
  | "planificateur"
  | "liste"
  | "favoris"
  | "budget"
  /** Page « Recherche » du style Vitrine ; les autres styles cherchent dans Comparer. */
  | "recherche";

export const VALID_NAV_TABS = new Set<NavTab>([
  "circulaires",
  "promos",
  "comparer",
  "planificateur",
  "liste",
  "favoris",
  "budget",
  "recherche",
]);

export interface ParsedNavState {
  hasExplicitNav: boolean;
  tab: NavTab;
  flyerId: number | null;
  /** V4.3 : article ciblé dans le circulaire (lien profond `?flyer=…&item=…`) */
  itemId: number | null;
  split: boolean;
  query: string;
}

export function parseNavUrlParams(search: string): ParsedNavState {
  const sp = new URLSearchParams(search);
  const rawTab = sp.get("tab")?.trim().toLowerCase() as NavTab | undefined;
  const rawFlyer = sp.get("flyer");
  const parsedFlyer = rawFlyer && /^\d+$/.test(rawFlyer) ? Number(rawFlyer) : null;
  const split = sp.get("split") === "1";
  const query = (sp.get("q") ?? "").trim();
  const rawItem = sp.get("item");
  const parsedItem =
    !split && parsedFlyer !== null && rawItem && /^\d+$/.test(rawItem) ? Number(rawItem) : null;

  if (parsedFlyer !== null || split) {
    return {
      hasExplicitNav: true,
      tab: "circulaires",
      flyerId: parsedFlyer,
      itemId: parsedItem,
      split,
      query,
    };
  }

  if (rawTab && VALID_NAV_TABS.has(rawTab)) {
    return {
      hasExplicitNav: true,
      tab: rawTab,
      flyerId: null,
      itemId: null,
      split: false,
      query,
    };
  }

  if (query) {
    return {
      hasExplicitNav: true,
      tab: "comparer",
      flyerId: null,
      itemId: null,
      split: false,
      query,
    };
  }

  return {
    hasExplicitNav: false,
    tab: "circulaires",
    flyerId: null,
    itemId: null,
    split: false,
    query: "",
  };
}

export function buildNavUrlSearch(params: {
  tab: NavTab;
  flyerId?: number | null;
  itemId?: number | null;
  split?: boolean;
  query?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.tab !== "circulaires") {
    sp.set("tab", params.tab);
  }
  if (params.tab === "circulaires") {
    if (params.split) {
      sp.set("split", "1");
      if (params.flyerId) sp.set("flyer", String(params.flyerId));
    } else if (params.flyerId) {
      sp.set("flyer", String(params.flyerId));
      if (params.itemId) sp.set("item", String(params.itemId));
    }
  }
  if (params.tab === "comparer" && params.query?.trim()) {
    sp.set("q", params.query.trim());
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

/** Onglets qui ont le panneau « Mes Listes » à droite (ordinateur). */
export function tabHasListDrawer(tab: NavTab): boolean {
  return tab === "circulaires" || tab === "promos" || tab === "comparer" || tab === "planificateur";
}

/**
 * Audit 11 déc. 2026 (M8) : le bouton « Liste x/y » de l'en-tête restait absent sur Favoris,
 * Ma liste et Budget. Il est maintenant partout : il ouvre le panneau là où il existe, sinon
 * il mène à l'onglet Ma liste.
 */
export function headerListButtonAction(tab: NavTab): "toggle-drawer" | "go-to-list" {
  return tabHasListDrawer(tab) ? "toggle-drawer" : "go-to-list";
}
