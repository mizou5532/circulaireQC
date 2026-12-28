"use client";

/**
 * Réglages, style Vitrine : une seule page, une recherche, un aperçu en direct. Chaque choix s'applique
 * et se garde tout de suite. Seuls les réglages qui changent quelque chose dans ce style sont montrés ;
 * ceux des autres styles restent dans leur propre fenêtre.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import {
  DEFAULT_APPEARANCE,
  DESIGN_STYLE_OPTIONS,
  getAccentOptionsForDesign,
  getSurfaceOptionsForDesign,
  type UserAppearanceSettings,
} from "@/lib/appearance";
import type { FlyerDeviceNavPrefs } from "@/lib/flyer-gestures";
import { formatCAD } from "@/lib/pricing";
import { loadReaderLayout, saveReaderLayout, type ReaderLayout } from "@/lib/reader-layout";
import type { AiAccessConfig, FlyerItem, LoyaltyProgram, UserProfileState } from "@/lib/types";
import { findSettings, resetValues, surfaceForTheme, themeOf } from "@/lib/vitrine-settings";
import type { SettingsSectionId } from "../SettingsModal";
import { ProductCard, ProductRow, VtChip, VtLayer, VtSegment, VtSelect, VtSwitch } from "./parts";
import { aboutRows, aiRows, dataRows, regionRows, useSettingsTools } from "./VitrineSettingsTools";
import "../../app/vitrine-list.css";
import "../../app/vitrine-settings.css";

/** Réglages rangés dans le profil (et non dans l'apparence) que la page peut changer directement. */
export type ProfilePrefs = Pick<
  UserProfileState,
  "priceMatchStore" | "loyaltyCards" | "halalPreference" | "weeklyBudgetTarget" | "analyticsViewStyle" | "familySyncEnabled"
>;
const DEFAULT_PREFS: Omit<ProfilePrefs, "familySyncEnabled"> = {
  priceMatchStore: "Maxi",
  loyaltyCards: [],
  halalPreference: false,
  weeklyBudgetTarget: 150,
  analyticsViewStyle: "courbe",
};

export interface PriceMemoryStats {
  totalSnapshots: number;
  distinctMerchants: number;
  distinctWeeks: number;
  lastObservedAt: string | null;
}

export interface VitrineSettingsProps {
  initialSection: SettingsSectionId;
  profile: UserProfileState;
  appearance: UserAppearanceSettings;
  deviceNavPrefs: FlyerDeviceNavPrefs;
  dbStats: PriceMemoryStats;
  onUpdateAppearance: (patch: Partial<UserAppearanceSettings>) => void;
  onUpdatePrefs: (patch: Partial<ProfilePrefs>) => void;
  onChangeDeviceNavPrefs: (prefs: FlyerDeviceNavPrefs) => void;
  onChangePostalCode: (code: string) => void;
  onLinkSyncCode: (code: string) => Promise<{ ok: boolean; message: string }>;
  onImportProfileJson: (raw: Partial<UserProfileState>) => { ok: boolean; message: string };
  onUpdateAiAccess: (next: AiAccessConfig) => Promise<{ ok: boolean; message?: string }>;
  /** Message du bas de l'écran, avec « Annuler ». */
  onUndoable: (message: string, undo: () => void) => void;
  onOpenHelp: () => void;
  onClose: () => void;
}

export interface SettingRow {
  id: string;
  title: string;
  help?: ReactNode;
  /** Autres mots qui doivent mener ici dans la recherche. */
  words?: string;
  /** À droite du titre (dessous quand la place manque). */
  control?: ReactNode;
  /** Sous le titre, sur toute la largeur. */
  below?: ReactNode;
}
interface SettingSection {
  id: string;
  title: string;
  rows: SettingRow[];
  /** Présent quand un réglage de la section n'est plus à sa valeur de départ. */
  onReset?: (() => void) | null;
  /** L'aperçu du téléphone accompagne cette section seulement : ailleurs, il n'aurait rien à montrer. */
  preview?: boolean;
}

/** Section à montrer d'abord, selon le bouton touché ailleurs dans le site. */
const FIRST: Record<SettingsSectionId, string> = {
  theme: "apparence",
  layout: "accueil",
  grocery: "epicerie",
  sync: "region",
  ai: "assistant",
  data: "donnees",
};

const THEMES = [
  { id: "light", label: "Clair" },
  { id: "dark", label: "Sombre" },
  { id: "auto", label: "Automatique" },
] as const;
const CARDS: Array<{ id: LoyaltyProgram; label: string }> = [
  { id: "pc_optimum", label: "PC Optimum" },
  { id: "scene_plus", label: "Scène+" },
  { id: "moi", label: "Moi" },
];
const PAGES = [
  { id: "auto", label: "Automatique" },
  { id: "row", label: "Côte à côte" },
  { id: "stack", label: "Vers le bas" },
] as const;

export function VitrineSettings(props: VitrineSettingsProps) {
  const { initialSection, profile, appearance: a, deviceNavPrefs: nav, onUpdateAppearance: set, onUpdatePrefs: setPref, onUndoable, onClose } = props;
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<ReaderLayout | null>(loadReaderLayout);
  const tools = useSettingsTools(props);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const jump = (id: string) => bodyRef.current?.querySelector(`#vt-set-${id}`)?.scrollIntoView();
  useEffect(() => {
    if (FIRST[initialSection] !== "apparence") bodyRef.current?.querySelector(`#vt-set-${FIRST[initialSection]}`)?.scrollIntoView({ behavior: "instant" });
  }, [initialSection]);

  /** « Remettre » d'une section de l'apparence, avec de quoi l'annuler. */
  const resetAppearance = (title: string, keys: ReadonlyArray<keyof UserAppearanceSettings>) => {
    const r = resetValues(a, DEFAULT_APPEARANCE, keys);
    return (
      r &&
      (() => {
        set(r.patch);
        onUndoable(`${title} : remis au départ`, () => set(r.undo));
      })
    );
  };

  const theme = themeOf(a.surface);
  const surfaces = getSurfaceOptionsForDesign("vitrine").filter((o) => themeOf(o.id) === theme);
  const accents = getAccentOptionsForDesign("vitrine");
  const unitLabel = a.weightUnit === "lb" ? "Prix à la livre" : "Prix au 100 g";

  const looks: SettingRow[] = [
    {
      id: "theme",
      title: "Thème",
      help: theme === "auto" ? "Clair le jour, sombre la nuit, comme ton appareil." : undefined,
      words: "sombre nuit jour noir clair mode",
      control: <VtSegment label="Thème" value={theme} options={[...THEMES]} onChange={(t) => set({ surface: surfaceForTheme(t, a.surface) })} />,
    },
    ...(theme === "auto"
      ? []
      : [
          {
            id: "fond",
            title: "Fond",
            words: "couleur papier perle sable oled",
            control: (
              <div className="vt-set-grounds" role="group" aria-label="Fond">
                {surfaces.map((o) => (
                  <button key={o.id} type="button" aria-pressed={a.surface === o.id} onClick={() => set({ surface: o.id })}>
                    <i style={{ background: o.previewBg, borderColor: o.previewBorder }} />
                    {o.label}
                  </button>
                ))}
              </div>
            ),
          },
        ]),
    {
      id: "couleur",
      title: "Couleur",
      help: accents.find((o) => o.id === a.accent)?.label,
      words: "accent bleu corail indigo prune vert encre palette",
      control: (
        <div className="vt-set-colors" role="group" aria-label="Couleur">
          {accents.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={a.accent === o.id}
              aria-label={o.label}
              title={o.label}
              style={{ "--vt-swatch": o.primary, "--vt-swatch-night": o.primaryDarkMode } as CSSProperties}
              onClick={() => set({ accent: o.id })}
            />
          ))}
        </div>
      ),
    },
    {
      id: "coins",
      title: "Coins",
      words: "arrondis ronds bords",
      control: (
        <VtSegment
          label="Coins"
          value={a.cornerStyle}
          options={[
            { id: "sharp", label: "Discrets" },
            { id: "rounded", label: "Doux" },
            { id: "pill", label: "Très ronds" },
          ]}
          onChange={(cornerStyle) => set({ cornerStyle })}
        />
      ),
    },
    {
      id: "texte",
      title: "Taille du texte",
      words: "police gros lettres agrandir lire",
      control: (
        <VtSegment
          label="Taille du texte"
          value={a.fontScale}
          options={[
            { id: "sm", label: "Petit" },
            { id: "md", label: "Normal" },
            { id: "lg", label: "Grand" },
          ]}
          onChange={(fontScale) => set({ fontScale })}
        />
      ),
    },
    {
      id: "espace",
      title: "Espace entre les cartes",
      words: "densité serré aéré espacement",
      control: (
        <VtSegment
          label="Espace entre les cartes"
          value={a.density}
          options={[
            { id: "compact", label: "Serré" },
            { id: "standard", label: "Normal" },
            { id: "comfortable", label: "Aéré" },
          ]}
          onChange={(density) => set({ density })}
        />
      ),
    },
    {
      id: "mouvement",
      title: "Réduire les animations",
      words: "mouvement transitions",
      control: <VtSwitch label="Réduire les animations" checked={a.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />,
    },
    {
      id: "style",
      title: "Style du site",
      help: "Tes listes, tes favoris et tes prix restent les mêmes. Tu peux revenir à Vitrine quand tu veux.",
      words: "design habillage éditorial verre liquide marché frais ancien",
      below: (
        <div className="vt-chips" role="group" aria-label="Style du site" data-testid="design-style-picker">
          {DESIGN_STYLE_OPTIONS.map((o) => (
            <VtChip key={o.id} pressed={a.designStyle === o.id} title={o.desc} onClick={() => set({ designStyle: o.id })}>
              {o.label}
            </VtChip>
          ))}
        </div>
      ),
    },
  ];

  const home: SettingRow[] = [
    {
      id: "depart",
      title: "Page de départ",
      help: "Sur ordinateur, à l’ouverture du site.",
      words: "onglet démarrage ouvrir",
      control: (
        <VtSelect
          label="Page de départ"
          value={a.defaultStartTab}
          options={[
            { id: "circulaires", label: "Circulaires" },
            { id: "promos", label: "Aubaines" },
            { id: "favoris", label: "Favoris" },
            { id: "comparer", label: "Comparer" },
            { id: "planificateur", label: "Planificateur" },
            { id: "liste", label: "Ma liste" },
          ]}
          onChange={(defaultStartTab) => set({ defaultStartTab })}
        />
      ),
    },
    {
      id: "magasins",
      title: "Magasins de l’accueil",
      words: "circulaires cartes grille lignes disposition",
      control: (
        <VtSegment
          label="Magasins de l’accueil"
          value={a.flyerGridStyle}
          options={[
            { id: "cards", label: "Couvertures" },
            { id: "compact", label: "Logos" },
            { id: "list", label: "Lignes" },
          ]}
          onChange={(flyerGridStyle) => set({ flyerGridStyle })}
        />
      ),
    },
    {
      id: "aubaines",
      title: "Meilleures aubaines à l’accueil",
      control: (
        <VtSwitch label="Meilleures aubaines à l’accueil" checked={a.showTopDealsStrip} onChange={(showTopDealsStrip) => set({ showTopDealsStrip })} />
      ),
    },
    {
      id: "records",
      title: "Plus bas prix observés à l’accueil",
      words: "records raretés",
      control: (
        <VtSwitch label="Plus bas prix observés à l’accueil" checked={a.showRecordsStrip} onChange={(showRecordsStrip) => set({ showRecordsStrip })} />
      ),
    },
  ];

  const maxBudget = Math.max(500, Math.ceil(profile.weeklyBudgetTarget / 50) * 50);
  const grocery: SettingRow[] = [
    {
      id: "imbattable",
      title: "Magasin Imbattable",
      help: "Celui où tu fais égaler les prix des autres.",
      words: "price match maxi walmart super c",
      control: (
        <VtSegment
          label="Magasin Imbattable"
          value={profile.priceMatchStore}
          options={["Maxi", "Walmart", "Super C"].map((s) => ({ id: s, label: s }))}
          onChange={(priceMatchStore) => setPref({ priceMatchStore })}
        />
      ),
    },
    {
      id: "budget",
      title: "Budget par semaine",
      words: "argent dépense objectif",
      control: (
        <div className="vt-set-budget">
          <input
            type="range"
            className="vt-range"
            aria-label="Budget par semaine"
            aria-valuetext={formatCAD(profile.weeklyBudgetTarget)}
            min={50}
            max={maxBudget}
            step={10}
            value={Math.max(50, profile.weeklyBudgetTarget)}
            style={{ "--vt-at": `${((Math.max(50, profile.weeklyBudgetTarget) - 50) / (maxBudget - 50)) * 100}%` } as CSSProperties}
            onChange={(e) => setPref({ weeklyBudgetTarget: Number(e.target.value) })}
          />
          <strong>{formatCAD(profile.weeklyBudgetTarget)}</strong>
        </div>
      ),
    },
    {
      id: "unite",
      title: "Comparer les prix au poids",
      words: "livre lb kilo 100 g gramme unité",
      control: (
        <VtSegment
          label="Comparer les prix au poids"
          value={a.weightUnit}
          options={[
            { id: "100g", label: "Au 100 g" },
            { id: "lb", label: "À la livre" },
          ]}
          onChange={(weightUnit) => set({ weightUnit })}
        />
      ),
    },
    {
      id: "cartes",
      title: "Mes programmes de points",
      help: "Pour calculer les prix une fois les points déduits.",
      words: "fidélité optimum scène moi carte",
      control: (
        <div className="vt-chips" role="group" aria-label="Mes programmes de points">
          {CARDS.map((c) => {
            const on = profile.loyaltyCards.includes(c.id);
            return (
              <VtChip
                key={c.id}
                pressed={on}
                onClick={() => setPref({ loyaltyCards: on ? profile.loyaltyCards.filter((x) => x !== c.id) : [...profile.loyaltyCards, c.id] })}
              >
                {c.label}
              </VtChip>
            );
          })}
        </div>
      ),
    },
    {
      id: "halal",
      title: "Halal seulement",
      help: "Dans les aubaines et le planificateur.",
      words: "régime viande",
      control: <VtSwitch label="Halal seulement" checked={profile.halalPreference} onChange={(halalPreference) => setPref({ halalPreference })} />,
    },
    {
      id: "historique",
      title: "Historique des prix",
      help: "Ce que montre la fiche d’un produit.",
      words: "graphique courbe statistiques relevés",
      control: (
        <VtSegment
          label="Historique des prix"
          value={profile.analyticsViewStyle ?? "courbe"}
          options={[
            { id: "essentiel", label: "Essentiel" },
            { id: "courbe", label: "Courbe" },
            { id: "expert", label: "Relevés" },
          ]}
          onChange={(analyticsViewStyle) => setPref({ analyticsViewStyle })}
        />
      ),
    },
  ];
  const groceryReset = resetValues(profile as ProfilePrefs, DEFAULT_PREFS, [
    "priceMatchStore",
    "loyaltyCards",
    "halalPreference",
    "weeklyBudgetTarget",
    "analyticsViewStyle",
  ]);
  const unitReset = resetValues(a, DEFAULT_APPEARANCE, ["weightUnit"]);

  const sorting: SettingRow[] = [
    {
      id: "periode",
      title: "Offres montrées d’abord",
      words: "semaine prochaine à venir période filtre",
      control: (
        <VtSegment
          label="Offres montrées d’abord"
          value={a.defaultTimingFilter}
          options={[
            { id: "active", label: "Cette semaine" },
            { id: "upcoming", label: "À venir" },
            { id: "all", label: "Les deux" },
          ]}
          onChange={(defaultTimingFilter) => set({ defaultTimingFilter })}
        />
      ),
    },
    {
      id: "tri-aubaines",
      title: "Classer Aubaines par",
      words: "tri ordre",
      control: (
        <VtSelect
          label="Classer Aubaines par"
          value={a.defaultPromosSort}
          options={[
            { id: "score", label: "Meilleure note" },
            { id: "discount", label: "Plus gros rabais" },
            { id: "price", label: "Prix le plus bas" },
            { id: "unit", label: unitLabel },
          ]}
          onChange={(defaultPromosSort) => set({ defaultPromosSort })}
        />
      ),
    },
    {
      id: "tri-comparer",
      title: "Classer Comparer par",
      words: "tri ordre",
      control: (
        <VtSelect
          label="Classer Comparer par"
          value={a.defaultCompareSort}
          options={[
            { id: "price", label: "Meilleur prix" },
            { id: "unit", label: unitLabel },
            { id: "score", label: "Meilleure note" },
            { id: "discount", label: "Plus gros rabais" },
          ]}
          onChange={(defaultCompareSort) => set({ defaultCompareSort })}
        />
      ),
    },
    {
      id: "tri-favoris",
      title: "Choisir l’offre d’un favori par",
      words: "tri ordre meilleure",
      control: (
        <VtSelect
          label="Choisir l’offre d’un favori par"
          value={a.defaultFavOfferSort}
          options={[
            { id: "unit", label: unitLabel },
            { id: "per_container", label: "Prix à l’unité" },
            { id: "price", label: "Prix affiché" },
            { id: "score", label: "Meilleure note" },
            { id: "discount", label: "Plus gros rabais" },
          ]}
          onChange={(defaultFavOfferSort) => set({ defaultFavOfferSort })}
        />
      ),
    },
  ];

  const reading: SettingRow[] = [
    {
      id: "ouvrir",
      title: "Ouvrir une circulaire sur",
      words: "lecteur grille visuel",
      control: (
        <VtSegment
          label="Ouvrir une circulaire sur"
          value={a.defaultFlyerView}
          options={[
            { id: "visual", label: "Ses pages" },
            { id: "grid", label: "Ses prix" },
          ]}
          onChange={(defaultFlyerView) => set({ defaultFlyerView })}
        />
      ),
    },
    {
      id: "pages",
      title: "Pages",
      help: "Sur cet appareil seulement.",
      words: "défiler côte à côte disposition",
      control: (
        <VtSegment
          label="Pages"
          value={pages ?? "auto"}
          options={[...PAGES]}
          onChange={(v) => {
            const next = v === "auto" ? null : v;
            setPages(next);
            saveReaderLayout(next);
          }}
        />
      ),
    },
    {
      id: "toucher",
      title: "Toucher un produit ouvre",
      words: "clic inspecteur fiche aperçu",
      control: (
        <VtSegment
          label="Toucher un produit ouvre"
          value={a.autoOpenInspector ? "side" : "page"}
          options={[
            { id: "side", label: "Un aperçu" },
            { id: "page", label: "Sa fiche" },
          ]}
          onChange={(v) => set({ autoOpenInspector: v === "side" })}
        />
      ),
    },
    {
      id: "encercler",
      title: "Encercler dès l’ouverture",
      help: "Chaque produit touché est encerclé et ajouté à ta liste.",
      words: "crayon rapide ajouter",
      control: <VtSwitch label="Encercler dès l’ouverture" checked={a.defaultQuickCircle} onChange={(defaultQuickCircle) => set({ defaultQuickCircle })} />,
    },
    {
      id: "produits",
      title: "Produits à toucher",
      help: "Désactivé, la circulaire est une simple image.",
      words: "zones cadres cliquables",
      control: <VtSwitch label="Produits à toucher" checked={a.defaultShowHotspots} onChange={(defaultShowHotspots) => set({ defaultShowHotspots })} />,
    },
    {
      id: "terminees",
      title: "Griser les offres terminées",
      help: "Désactivé, ces produits ne se touchent plus.",
      words: "expirées passées",
      control: <VtSwitch label="Griser les offres terminées" checked={a.showExpiredOnFlyer} onChange={(showExpiredOnFlyer) => set({ showExpiredOnFlyer })} />,
    },
    {
      id: "autour",
      title: "Fond autour des pages",
      words: "plein écran noir blanc",
      control: (
        <VtSegment
          label="Fond autour des pages"
          value={a.defaultFullscreenBackdrop}
          options={[
            { id: "matched", label: "Automatique" },
            { id: "white", label: "Clair" },
            { id: "black", label: "Noir" },
          ]}
          onChange={(defaultFullscreenBackdrop) => set({ defaultFullscreenBackdrop })}
        />
      ),
    },
    {
      id: "molette",
      title: "Molette de la souris",
      help: "Sur cet appareil seulement. Avec Ctrl, elle agrandit toujours.",
      words: "zoom trackpad pavé tactile défiler",
      control: (
        <VtSegment
          label="Molette de la souris"
          value={nav.inputMode === "mouse" ? "zoom" : "scroll"}
          options={[
            { id: "scroll", label: "Défiler" },
            { id: "zoom", label: "Agrandir" },
          ]}
          onChange={(v) => props.onChangeDeviceNavPrefs({ ...nav, inputMode: v === "zoom" ? "mouse" : "auto" })}
        />
      ),
    },
  ];

  const sections: SettingSection[] = [
    {
      id: "apparence",
      title: "Apparence",
      rows: looks,
      preview: true,
      onReset: resetAppearance("Apparence", ["surface", "accent", "cornerStyle", "fontScale", "density", "reduceMotion"]),
    },
    {
      id: "accueil",
      title: "Accueil",
      rows: home,
      onReset: resetAppearance("Accueil", ["defaultStartTab", "flyerGridStyle", "showTopDealsStrip", "showRecordsStrip"]),
    },
    {
      id: "epicerie",
      title: "Épicerie",
      rows: grocery,
      onReset:
        groceryReset || unitReset
          ? () => {
              if (groceryReset) setPref(groceryReset.patch);
              if (unitReset) set(unitReset.patch);
              onUndoable("Épicerie : remis au départ", () => {
                if (groceryReset) setPref(groceryReset.undo);
                if (unitReset) set(unitReset.undo);
              });
            }
          : null,
    },
    {
      id: "tri",
      title: "Tri de départ",
      rows: sorting,
      onReset: resetAppearance("Tri de départ", ["defaultTimingFilter", "defaultPromosSort", "defaultCompareSort", "defaultFavOfferSort"]),
    },
    {
      id: "lecture",
      title: "Lecture des circulaires",
      rows: reading,
      onReset: resetAppearance("Lecture des circulaires", [
        "defaultFlyerView",
        "autoOpenInspector",
        "defaultQuickCircle",
        "defaultShowHotspots",
        "showExpiredOnFlyer",
        "defaultFullscreenBackdrop",
      ]),
    },
    { id: "region", title: "Région et appareils", rows: regionRows(props, tools) },
    { id: "assistant", title: "Assistant IA", rows: aiRows(props, tools) },
    { id: "donnees", title: "Mes données", rows: dataRows(props, tools) },
    { id: "a-propos", title: "À propos", rows: aboutRows(props, tools) },
  ];
  const found = findSettings(
    sections.map((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r, help: typeof r.help === "string" ? r.help : undefined, shown: r })) })),
    query
  );

  return (
    <VtLayer label="Réglages" className="vt-settings" onClose={onClose}>
      <header className="vt-layer-top vt-set-top">
        <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer les réglages">
          <X aria-hidden="true" />
        </button>
        <label className="vt-field">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Chercher un réglage"
            placeholder="Chercher un réglage"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Échap vide d'abord la recherche ; un deuxième ferme la page.
              if (e.key !== "Escape" || !query) return;
              e.preventDefault();
              setQuery("");
            }}
          />
        </label>
      </header>
      <h1>Réglages.</h1>
      <p className="vt-help">Tout s’applique tout de suite.</p>
      {!query.trim() && (
        <nav className="vt-chips vt-set-jump" aria-label="Sections des réglages">
          {sections.map((s) => (
            <VtChip key={s.id} onClick={() => jump(s.id)}>
              {s.title}
            </VtChip>
          ))}
        </nav>
      )}
      <div className="vt-set-cols">
        <div ref={bodyRef}>
          {found.map((s) => (
            <section key={s.id} id={`vt-set-${s.id}`} className="vt-set-sec" aria-labelledby={`vt-set-${s.id}-t`}>
              <div className="vt-set-head">
                <h2 id={`vt-set-${s.id}-t`}>{s.title}</h2>
                {s.onReset && (
                  <button type="button" className="vt-link" onClick={s.onReset} aria-label={`Remettre ${s.title} au départ`}>
                    Remettre
                  </button>
                )}
              </div>
              {s.preview && !query.trim() && <Preview small weightUnit={a.weightUnit} />}
              {s.rows.map(({ shown: r }) => (
                <div key={r.id} className="vt-set-row" data-id={r.id}>
                  <div className="vt-set-name">
                    <b>{r.title}</b>
                    {r.help && <p>{r.help}</p>}
                  </div>
                  {r.control}
                  {r.below && <div className="vt-set-below">{r.below}</div>}
                </div>
              ))}
            </section>
          ))}
          {found.length === 0 && (
            <p className="vt-set-none" role="status">
              Aucun réglage avec « {query.trim()} ».
            </p>
          )}
        </div>
        <Preview weightUnit={a.weightUnit} />
      </div>
    </VtLayer>
  );
}

/** Une fraise dessinée, plutôt qu'une photo à télécharger. */
const STRAWBERRY = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><radialGradient id="r" cx=".36" cy=".26" r=".85"><stop offset="0" stop-color="#ff7468"/><stop offset=".5" stop-color="#e5303c"/><stop offset="1" stop-color="#a90f2c"/></radialGradient></defs><path fill="url(#r)" d="M100 54c21-15 60-7 63 28 3 37-33 95-63 104-30-9-66-67-63-104 3-35 42-43 63-28z"/><g fill="#ffd98a"><ellipse cx="70" cy="92" rx="3.4" ry="5"/><ellipse cx="100" cy="84" rx="3.4" ry="5"/><ellipse cx="131" cy="92" rx="3.4" ry="5"/><ellipse cx="84" cy="117" rx="3.4" ry="5"/><ellipse cx="116" cy="117" rx="3.4" ry="5"/><ellipse cx="100" cy="146" rx="3.4" ry="5"/><ellipse cx="66" cy="124" rx="3" ry="4.4"/><ellipse cx="134" cy="124" rx="3" ry="4.4"/></g><ellipse cx="66" cy="76" rx="15" ry="8" fill="#fff" opacity=".32" transform="rotate(-28 66 76)"/><path fill="#2f8f4a" d="M100 60c-14 12-36 14-52 4 10-4 16-10 22-18-10 0-18-4-23-9 17-4 33-2 45 7-1-11 1-20 7-28 6 7 10 17 9 28 12-9 28-11 45-7-5 5-13 9-23 9 6 8 12 14 22 18-16 10-38 8-52-4z"/><path fill="none" stroke="#7ccf8a" stroke-width="2.4" stroke-linecap="round" d="M96 54c-10 4-20 6-30 6M104 54c10 4 20 6 30 6M99 48c0-8 0-14 1-20"/></svg>'
)}`;

/** Article d'exemple : il sert seulement à voir l'effet des réglages. */
const SAMPLE: FlyerItem & { isHistoricalLow: boolean; quickScore10: number } = {
  id: -1,
  flyerId: -1,
  merchant: "Exemple",
  name: "Fraises",
  brand: null,
  description: null,
  saleStory: null,
  price: 2.99,
  originalPrice: 4.99,
  priceDisplay: "2,99\u00a0$",
  prePriceText: null,
  postPriceText: null,
  cutoutImageUrl: STRAWBERRY,
  validFrom: null,
  validTo: null,
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
  aisle: "Fruits & légumes",
  normalizedKey: "fraises",
  unitInfo: {
    quantity: 454,
    rawUnit: "g",
    per100g: 0.66,
    perLb: 2.99,
    per100ml: null,
    perUnit: null,
    displayBadge: "0,66\u00a0$/100g",
    secondaryBadge: null,
    formatSummary: "454\u00a0g",
  },
  discountPercent: 40,
  isHistoricalLow: true,
  quickScore10: 9.2,
};
const nothing = () => undefined;

/** Une vraie carte du site, qui change au moment où on touche un réglage. Rien n'y est cliquable. */
function Preview({ weightUnit, small = false }: { weightUnit: UserAppearanceSettings["weightUnit"]; small?: boolean }) {
  const card = { item: SAMPLE, weightUnit, inList: false, onOpen: nothing, onToggleList: nothing };
  return (
    <aside className={small ? "vt-set-try vt-set-try-small" : "vt-set-try"} aria-label="Aperçu en direct" inert>
      {!small && <b>Aperçu en direct</b>}
      {small ? <ProductRow {...card} /> : <ProductCard {...card} />}
      {!small && <span className="vt-btn vt-primary">Ajouter à ma liste</span>}
    </aside>
  );
}
