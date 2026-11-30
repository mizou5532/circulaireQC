export type NavTab =
  | "circulaires"
  | "promos"
  | "comparer"
  | "planificateur"
  | "liste"
  | "favoris"
  | "budget";

export const VALID_NAV_TABS = new Set<NavTab>([
  "circulaires",
  "promos",
  "comparer",
  "planificateur",
  "liste",
  "favoris",
  "budget",
]);

export interface ParsedNavState {
  hasExplicitNav: boolean;
  tab: NavTab;
  flyerId: number | null;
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

  if (parsedFlyer !== null || split) {
    return {
      hasExplicitNav: true,
      tab: "circulaires",
      flyerId: parsedFlyer,
      split,
      query,
    };
  }

  if (rawTab && VALID_NAV_TABS.has(rawTab)) {
    return {
      hasExplicitNav: true,
      tab: rawTab,
      flyerId: null,
      split: false,
      query,
    };
  }

  if (query) {
    return {
      hasExplicitNav: true,
      tab: "comparer",
      flyerId: null,
      split: false,
      query,
    };
  }

  return {
    hasExplicitNav: false,
    tab: "circulaires",
    flyerId: null,
    split: false,
    query: "",
  };
}

export function buildNavUrlSearch(params: {
  tab: NavTab;
  flyerId?: number | null;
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
    }
  }
  if (params.tab === "comparer" && params.query?.trim()) {
    sp.set("q", params.query.trim());
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}
