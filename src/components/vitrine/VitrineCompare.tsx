"use client";

/**
 * Comparer, style Vitrine : le même produit côte à côte, un magasin par colonne, puis le classement
 * complet. Même recherche, mêmes filtres et mêmes calculs que la vue classique (`useCompareModel`).
 */
import { useMemo, useState } from "react";
import { Clock, Pencil, Plus, Search, Store, X } from "lucide-react";
import { barShares, describeGap, groupOffersByMerchant, offerKeyOf, pickColumnOffers, type MerchantOffers } from "@/lib/compare-columns";
import { sortCompareItems, type CompareSortKey } from "@/lib/compare-sort";
import { queryForcesHalal, REFINEMENT_LABELS } from "@/lib/compare-view";
import { priceVariantsLabel } from "@/lib/dedupe";
import { isPriceMatchEligible, isUnpricedItem } from "@/lib/item-actions";
import { useProgressiveList } from "@/lib/progressive-list";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import { getMonthlyQcHighlights } from "@/lib/seasonality-qc";
import type { CustomStoreFilter, FlyerItem, OfferTimingFilter, WeightDisplayUnit } from "@/lib/types";
import { calmText, displayProductName, plainLabel, validityLabel } from "@/lib/vitrine-format";
import { DIETARY_FILTERS, QUICK_CHIPS, useCompareModel, type CompareModelOptions } from "../compare/useCompareModel";
import {
  AddButton,
  describeOffer,
  MerchantLogo,
  Price,
  ProductCard,
  ProductPhoto,
  sceneStyle,
  VtChip,
  VtRail,
  VtSection,
  VtSegment,
  VtSelect,
  VtSheet,
} from "./parts";
import { useWideScreen } from "./useWideScreen";
import "../../app/vitrine-compare.css";

export interface VitrineCompareProps extends CompareModelOptions {
  weightUnit: WeightDisplayUnit;
  onChangeWeightUnit: (unit: WeightDisplayUnit) => void;
  priceMatchStore: string;
  customStoreFilters: CustomStoreFilter[];
  onSaveCustomStoreFilter: (filter: CustomStoreFilter) => void;
  onDeleteCustomStoreFilter: (id: string) => void;
  isInList: (flyerItemId: number) => boolean;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onToggleList: (item: FlyerItem) => void;
}

/** Offres du classement montrées d'un coup. */
const RANKING_CHUNK = 24;

const nf = (n: number) => n.toLocaleString("fr-CA");
const plural = (n: number, word: string) => `${nf(n)}\u00a0${word}${n > 1 ? "s" : ""}`;
const upperFirst = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

/** Une pastille ronde par aliment : l'illustration dans sa scène de couleur, le nom dessous. */
function FoodPick({ label, emoji, pressed, title, onClick }: { label: string; emoji: string; pressed: boolean; title?: string; onClick: () => void }) {
  return (
    <button type="button" className="vt-food" style={sceneStyle(label)} aria-pressed={pressed} title={title} onClick={onClick}>
      <span aria-hidden="true">{emoji}</span>
      {label}
    </button>
  );
}

function CompareColumn({
  slot,
  item,
  best,
  groups,
  weightUnit,
  priceMatchStore,
  inList,
  onChoose,
  onOpen,
  onToggleList,
  onPriceMatch,
}: {
  slot: number;
  item: FlyerItem;
  best: FlyerItem | null;
  groups: MerchantOffers[];
  weightUnit: WeightDisplayUnit;
  priceMatchStore: string;
  inList: boolean;
  onChoose: (key: string) => void;
  onOpen: () => void;
  onToggleList: () => void;
  onPriceMatch: () => void;
}) {
  const offer = describeOffer(item, weightUnit);
  const validity = validityLabel(item);
  const isBest = best !== null && offerKeyOf(best) === offerKeyOf(item);
  const facts: Array<[string, string]> = [
    ["Prix comparable", offer.unit ?? "—"],
    ["Format", offer.format ?? "À vérifier en magasin"],
    ["Écart avec le meilleur", describeGap(item, best, weightUnit)],
    ["Validité", validity ? upperFirst(validity.text) : "—"],
    ["À savoir", upperFirst(offer.condition ?? priceVariantsLabel(item.priceVariants) ?? "Rien de particulier")],
  ];
  return (
    <article className="vt-col" aria-label={`${item.merchant}, ${offer.name}`}>
      <VtSelect
        label={`Magasin de la colonne ${slot + 1}`}
        value={offerKeyOf(item)}
        onChange={onChoose}
        options={groups.flatMap((g) =>
          g.offers.map((o, i) => ({
            id: offerKeyOf(o),
            // La première offre d'un magasin porte juste son nom ; les suivantes disent laquelle.
            label: i === 0 ? g.merchant : `${g.merchant}, ${displayProductName(o)}, ${o.priceDisplay}`,
          }))
        )}
      />
      <button type="button" className="vt-col-scene" style={sceneStyle(offer.name, item.aisle)} onClick={onOpen} aria-label={`Voir ${offer.name} chez ${item.merchant}`}>
        <ProductPhoto item={item} eager />
        {isBest && <span className="vt-col-best">Le moins cher</span>}
      </button>
      <MerchantLogo merchant={item.merchant} />
      <h3>{offer.name}</h3>
      <Price display={item.priceDisplay} price={item.price} originalPrice={item.originalPrice} />
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="vt-btn vt-primary" aria-pressed={inList} onClick={onToggleList}>
        {inList ? "Dans ma liste" : isUnpricedItem(item) ? "Ajouter comme rappel" : "Ajouter"}
      </button>
      {!inList && isPriceMatchEligible(item, priceMatchStore) && (
        <button type="button" className="vt-link" onClick={onPriceMatch}>
          Au même prix chez {priceMatchStore}
        </button>
      )}
    </article>
  );
}

function RankRow({
  item,
  share,
  isBest,
  weightUnit,
  inList,
  onOpen,
  onToggleList,
}: {
  item: FlyerItem;
  share: number | undefined;
  isBest: boolean;
  weightUnit: WeightDisplayUnit;
  inList: boolean;
  onOpen: () => void;
  onToggleList: () => void;
}) {
  const offer = describeOffer(item, weightUnit);
  const validity = validityLabel(item);
  const urgent = validity && validity.tone !== "normal" ? validity.text : null;
  return (
    <li className={`vt-rank ${isBest ? "vt-rank-best" : ""}`} style={sceneStyle(offer.name, item.aisle)}>
      <button
        type="button"
        className="vt-rank-open"
        onClick={onOpen}
        aria-label={`${item.merchant}, ${offer.name}, ${item.priceDisplay}${offer.unit ? `, ${offer.unit}` : ""}`}
      >
        <span className="vt-rank-logo">
          <MerchantLogo merchant={item.merchant} />
        </span>
        <span className="vt-row-photo">
          <ProductPhoto item={item} />
        </span>
        <span className="vt-rank-text">
          <b>{offer.name}</b>
          {share !== undefined && <i style={{ width: `${Math.max(3, share * 100)}%` }} aria-hidden="true" />}
          <small>
            <span className="vt-rank-store">{item.merchant}</span>
            {[offer.condition, offer.format].filter(Boolean).map((t) => (
              <span key={t}>{t}</span>
            ))}
            {urgent && <span className="vt-urgent">{urgent}</span>}
          </small>
        </span>
        <span className="vt-rank-price">
          <Price display={item.priceDisplay} />
          {offer.unit && <small>{offer.unit}</small>}
        </span>
      </button>
      <AddButton name={offer.name} inList={inList} onToggle={onToggleList} />
    </li>
  );
}

export function VitrineCompare({
  onChangeWeightUnit,
  priceMatchStore,
  onDeleteCustomStoreFilter,
  isInList,
  onAddToList,
  onToggleList,
  ...options
}: VitrineCompareProps) {
  const { searchInputRef, sortedItems, ...model } = useCompareModel(options);
  const { weightUnit, customStoreFilters, favoriteMerchants = [] } = options;
  const { activeQuery, rawItems, loading, timingCounts, dietaryFilter, storeFilter } = model;
  const wide = useWideScreen("(min-width: 1180px)");
  const medium = useWideScreen("(min-width: 760px)");
  const [chosen, setChosen] = useState<{ query: string; keys: Array<string | null> }>({ query: "", keys: [] });
  const [view, setView] = useState<"rang" | "photos">("rang");
  const [groupsOpen, setGroupsOpen] = useState(false);

  // Les colonnes partent toujours du meilleur prix, même quand le classement suit un autre ordre.
  const byBestPrice = useMemo(() => sortCompareItems(sortedItems, "price"), [sortedItems]);
  const merchants = useMemo(() => groupOffersByMerchant(byBestPrice), [byBestPrice]);
  const best = model.cheapest?.item ?? null;
  const chosenKeys = chosen.query === activeQuery ? chosen.keys : [];
  const columns = pickColumnOffers(merchants, wide ? 4 : medium ? 3 : 2, chosenKeys);
  const choose = (slot: number, key: string) => {
    // Les autres colonnes restent comme elles sont à l'écran.
    const keys: Array<string | null> = columns.map(offerKeyOf);
    keys[slot] = key;
    setChosen({ query: activeQuery, keys });
  };

  const shares = useMemo(() => barShares(sortedItems), [sortedItems]);
  const { visible, remaining, showMore } = useProgressiveList(
    sortedItems,
    [activeQuery, model.sortBy, storeFilter, dietaryFilter, model.timingFilter, model.showExpired, view].join("|"),
    RANKING_CHUNK
  );
  /** Le classement, coupé à chaque changement d'unité (« Au poids », « À l'unité »…). */
  const sections: Array<{ label: string | null; items: FlyerItem[] }> = [];
  visible.forEach((item, i) => {
    const label = model.sectionLabelAt(i);
    if (label || sections.length === 0) sections.push({ label, items: [] });
    sections[sections.length - 1].items.push(item);
  });

  const openItem = (item: FlyerItem) => model.openItemPeek(sortedItems.indexOf(item));
  const seasonal = getMonthlyQcHighlights();
  const same = (q: string) => q.toLowerCase() === activeQuery.trim().toLowerCase();
  const picks = QUICK_CHIPS.some((c) => same(c.query))
    ? QUICK_CHIPS
    : [{ query: activeQuery.trim(), emoji: getFoodEmoji(activeQuery) }, ...QUICK_CHIPS];

  const storeOptions = [
    { id: "Tous", label: "Tous les magasins", group: "Mes choix" },
    ...(favoriteMerchants.length > 0 || storeFilter === "__FAVORITES__"
      ? [{ id: "__FAVORITES__", label: `Mes magasins (${favoriteMerchants.length})`, group: "Mes choix" }]
      : []),
    ...customStoreFilters.map((f) => ({ id: `preset:${f.id}`, label: `${f.name} (${f.merchants.length})`, group: "Mes groupes" })),
    ...model.stores.map((s) => ({ id: s, label: s, group: "Un seul magasin" })),
  ];
  const sortOptions: Array<{ id: CompareSortKey; label: string }> = [
    { id: "price", label: "Meilleur prix" },
    { id: "unit", label: weightUnit === "lb" ? "Prix à la livre" : "Prix au 100 g" },
    { id: "score", label: "Meilleure note" },
    { id: "discount", label: "Plus gros rabais" },
  ];
  const dietLabel = DIETARY_FILTERS.find((d) => d.id === dietaryFilter)?.label.toLowerCase();
  const truncated = model.searchResult?.truncated;
  /** Des offres existent, mais les filtres les cachent toutes. */
  const narrowed = rawItems.length > 0 && model.hasNarrowingFilters;
  const nothing = !loading && !(model.searchErrorMsg && !model.searchResult) && sortedItems.length === 0;

  return (
    <div className="vt-page" data-testid="vitrine-compare">
      <header className="vt-title">
        <div>
          <h1>Comparer.</h1>
          <p>Le même produit, magasin par magasin.</p>
        </div>
        <form
          role="search"
          className="vt-search"
          onSubmit={(e) => {
            e.preventDefault();
            model.handleRunQuery(model.input);
          }}
        >
          <label className="vt-field">
            <Search aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              enterKeyHint="search"
              value={model.input}
              onChange={(e) => {
                model.setInput(e.target.value);
                if (e.target.value.trim()) model.setEmptySearchNotice(false);
              }}
              aria-label="Produit à comparer"
              aria-invalid={model.emptySearchNotice || undefined}
              placeholder="Beurre, saumon, café…"
            />
          </label>
          <button type="submit" className="vt-btn vt-primary">
            Comparer
          </button>
        </form>
      </header>
      {model.emptySearchNotice && (
        <p role="alert" className="vt-search-help">
          Écris un produit à chercher. Les prix affichés sont encore ceux de « {activeQuery} ».
        </p>
      )}

      <VtRail label="Produits à comparer" className="vt-foods" follow={activeQuery}>
        {picks.map((c) => (
          <FoodPick key={c.query} label={c.query} emoji={c.emoji} pressed={same(c.query)} onClick={() => model.handleRunQuery(c.query)} />
        ))}
      </VtRail>

      <VtSection
        className="vt-compare"
        title={`${upperFirst(activeQuery.trim())}.`}
        sub={
          loading
            ? "On lit les circulaires…"
            : sortedItems.length > 0
              ? `${plural(sortedItems.length, "offre")} dans ${plural(merchants.length, "magasin")}.`
              : undefined
        }
        action={
          <button type="button" className="vt-link" onClick={() => setGroupsOpen(true)}>
            <Store aria-hidden="true" />
            Mes groupes de magasins
          </button>
        }
      >
        <div className="vt-tools">
          <div className="vt-tools-side">
            <VtSelect label="Magasins à comparer" value={storeFilter} options={storeOptions} onChange={model.setStoreFilter} />
            <VtSelect<OfferTimingFilter>
              label="Semaine"
              value={model.timingFilter}
              onChange={model.setTimingFilter}
              options={[
                { id: "active", label: rawItems.length ? `Cette semaine (${timingCounts.active})` : "Cette semaine" },
                { id: "upcoming", label: rawItems.length ? `À venir (${timingCounts.upcoming})` : "À venir" },
                { id: "all", label: rawItems.length ? `Les deux (${timingCounts.all})` : "Les deux" },
              ]}
            />
            <VtSelect<WeightDisplayUnit>
              label="Comparer les prix au poids"
              value={weightUnit}
              options={[
                { id: "100g", label: "Au 100 g" },
                { id: "lb", label: "À la livre" },
              ]}
              onChange={onChangeWeightUnit}
            />
          </div>
          <div className="vt-chips" role="group" aria-label="Filtres">
            {DIETARY_FILTERS.filter((d) => d.id !== "all").map((d) => (
              <VtChip key={d.id} pressed={dietaryFilter === d.id} onClick={() => model.setDietaryFilter((cur) => (cur === d.id ? "all" : d.id))}>
                {d.id === "quebec" ? "Du Québec" : d.label}
              </VtChip>
            ))}
            <VtChip
              pressed={model.strictRelevance}
              onClick={model.toggleStrictRelevance}
              title="Cache les articles hors sujet, comme la nourriture pour animaux ou les bouillons. Ce choix reste sur cet appareil."
            >
              Sans hors-sujet
              {model.strictRelevance && model.excludedByRelevance > 0 && <span className="vt-count">{model.excludedByRelevance} de moins</span>}
            </VtChip>
          </div>
        </div>

        {!loading && (model.refinementSteps.length > 0 || model.activeRefinementEntries.length > 0) && (
          <div className="vt-refine">
            {model.activeRefinementEntries.length > 0 && (
              <div className="vt-chips" role="group" aria-label="Précisions choisies">
                {model.activeRefinementEntries.map(([key, value]) => (
                  <VtChip key={key} pressed onClick={() => model.removeRefinement(key)} title="Retirer cette précision">
                    {plainLabel(REFINEMENT_LABELS[value] ?? value)}
                    <X aria-hidden="true" />
                  </VtChip>
                ))}
              </div>
            )}
            {model.refinementSteps.slice(0, 2).map((step) => (
              <div key={step.key} role="group" aria-label={step.question}>
                <p>{step.question}</p>
                <div className="vt-chips">
                  {step.options.map((o) => (
                    <VtChip key={o.value} pressed={false} onClick={() => model.setRefinements((prev) => ({ ...prev, [step.key]: o.value }))}>
                      {plainLabel(o.label)} <span className="vt-count">{o.count}</span>
                    </VtChip>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && rawItems.length > 0 && (dietaryFilter !== "all" || queryForcesHalal(activeQuery)) && (
          <p className="vt-compare-note" role="status">
            {dietaryFilter !== "all"
              ? `Seulement ${dietLabel} : ${plural(sortedItems.length, "offre")}${
                  model.visibleWithoutDietary !== null ? ` sur ${nf(model.visibleWithoutDietary)}` : ""
                }.`
              : "Ta recherche contient « halal » : seules les offres halal sont montrées. Retire ce mot pour tout voir."}
          </p>
        )}

        {!loading && model.searchIncomplete && (
          <div className="vt-note-box" role="status">
            <Clock aria-hidden="true" />
            <div>
              <b>Une partie des circulaires n’a pas encore répondu.</b>
              <span>Les chiffres peuvent encore changer.{model.autoRetriesLeft ? " On réessaie dans quelques secondes." : ""}</span>
            </div>
            <button type="button" className="vt-btn" onClick={model.retrySearch}>
              Réessayer
            </button>
          </div>
        )}
        {!loading && model.searchErrorMsg && (
          <div className="vt-note-box" role="alert">
            <Clock aria-hidden="true" />
            <div>
              <b>La recherche n’a pas pu se terminer.</b>
              <span>
                {model.searchResult ? "Les résultats d’avant restent affichés." : "Les circulaires n’ont pas répondu. Ça ne veut pas dire qu’il n’y a rien."}
              </span>
            </div>
            <button type="button" className="vt-btn" onClick={model.retrySearch}>
              Réessayer
            </button>
          </div>
        )}

        {loading && (
          <div className="vt-cols" aria-hidden="true">
            {Array.from({ length: wide ? 4 : medium ? 3 : 2 }, (_, i) => (
              <div key={i} className="vt-col vt-ghost" />
            ))}
          </div>
        )}
        {nothing && (
          <div className="vt-empty">
            <p>
              Rien trouvé pour « {activeQuery} »{narrowed ? " avec ces choix" : " cette semaine"}.
              {!narrowed && " Essaie un mot plus court, sans marque ni format."}
            </p>
            {narrowed && (
              <button type="button" className="vt-btn" onClick={model.clearFilters}>
                Voir toutes les offres
              </button>
            )}
          </div>
        )}
        {columns.length > 0 && (
          <div className="vt-cols">
            {columns.map((item, i) => (
              <CompareColumn
                key={i}
                slot={i}
                item={item}
                best={best}
                groups={merchants}
                weightUnit={weightUnit}
                priceMatchStore={priceMatchStore}
                inList={isInList(item.id)}
                onChoose={(key) => choose(i, key)}
                onOpen={() => openItem(item)}
                onToggleList={() => onToggleList(item)}
                onPriceMatch={() => onAddToList(item, { isPriceMatch: true })}
              />
            ))}
          </div>
        )}
      </VtSection>

      {sortedItems.length > 0 && (
        <VtSection
          title="Le classement complet."
          sub={`${plural(sortedItems.length, "offre")}.`}
          action={
            <div className="vt-sec-side vt-rank-tools">
              <VtSelect label="Ordre du classement" value={model.sortBy} options={sortOptions} onChange={model.setSortBy} />
              <VtSegment
                label="Affichage"
                value={view}
                onChange={setView}
                options={[
                  { id: "rang", label: "Rangées" },
                  { id: "photos", label: "Photos" },
                ]}
              />
            </div>
          }
        >
          {sections.map((section, i) => (
            <div key={section.label ?? i} className="vt-rank-group">
              {section.label && <h3>{calmText(section.label)}</h3>}
              {view === "rang" ? (
                <ol className="vt-ranking">
                  {section.items.map((item) => (
                    <RankRow
                      key={offerKeyOf(item)}
                      item={item}
                      share={shares.get(offerKeyOf(item))}
                      isBest={best !== null && offerKeyOf(best) === offerKeyOf(item)}
                      weightUnit={weightUnit}
                      inList={isInList(item.id)}
                      onOpen={() => openItem(item)}
                      onToggleList={() => onToggleList(item)}
                    />
                  ))}
                </ol>
              ) : (
                <div className="vt-grid">
                  {section.items.map((item) => (
                    <ProductCard
                      key={offerKeyOf(item)}
                      item={item}
                      weightUnit={weightUnit}
                      inList={isInList(item.id)}
                      onOpen={() => openItem(item)}
                      onToggleList={() => onToggleList(item)}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
          <div className="vt-more-row">
            {remaining > 0 && (
              <button type="button" className="vt-btn" onClick={showMore}>
                Voir {plural(Math.min(remaining, RANKING_CHUNK), "offre")} de plus
              </button>
            )}
            {timingCounts.expired > 0 && (
              <button type="button" className="vt-link" onClick={() => model.setShowExpired((v) => !v)}>
                {model.showExpired
                  ? "Cacher les offres terminées"
                  : timingCounts.expired > 1
                    ? `Montrer aussi les ${timingCounts.expired} offres terminées`
                    : "Montrer aussi l’offre terminée"}
              </button>
            )}
          </div>
          {truncated && (
            <p className="vt-compare-note">
              {truncated.possible
                ? `On a reçu ${nf(truncated.shown)} offres et il y en a peut-être d’autres.`
                : `On montre les ${nf(truncated.shown)} offres les plus proches de ta recherche, sur ${nf(truncated.total)}.`}{" "}
              Précise la coupe, le format ou la marque pour tout voir.
            </p>
          )}
        </VtSection>
      )}

      <VtRail title="De saison au Québec." sub={`${seasonal.monthName}.`} className="vt-foods">
        {seasonal.highlights.map((h) => (
          <FoodPick
            key={h.query}
            label={h.label}
            emoji={h.emoji}
            pressed={same(h.query)}
            title={calmText(h.reason)}
            onClick={() => {
              model.handleRunQuery(h.query);
              window.scrollTo({ top: 0 });
            }}
          />
        ))}
      </VtRail>

      {groupsOpen && (
        <StoreGroupsSheet
          model={model}
          groups={customStoreFilters}
          onDelete={onDeleteCustomStoreFilter}
          onClose={() => {
            model.setBuilderOpen(false);
            setGroupsOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** « Mes groupes de magasins » : les choisir, en créer, les modifier. */
function StoreGroupsSheet({
  model,
  groups,
  onDelete,
  onClose,
}: {
  model: Omit<ReturnType<typeof useCompareModel>, "searchInputRef" | "sortedItems">;
  groups: CustomStoreFilter[];
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const { builderOpen, editingPresetId, presetMerchants, storeFilter } = model;
  if (builderOpen) {
    return (
      <VtSheet key="form" title={editingPresetId ? "Modifier le groupe" : "Nouveau groupe"} onClose={onClose}>
        <form
          className="vt-group-form"
          onSubmit={(e) => {
            model.handleSavePreset(e);
            onClose();
          }}
        >
          <label>
            Nom du groupe
            <span className="vt-field">
              <input type="text" required value={model.presetName} onChange={(e) => model.setPresetName(e.target.value)} placeholder="Proche de chez moi" />
            </span>
          </label>
          <fieldset>
            <legend>Magasins à inclure{presetMerchants.length > 0 ? ` (${presetMerchants.length})` : ""}</legend>
            <div className="vt-group-stores">
              {model.allSelectableBanners.map((b) => (
                <VtChip key={b.name} pressed={presetMerchants.includes(b.name)} onClick={() => model.toggleMerchantInPreset(b.name)}>
                  {b.name}
                </VtChip>
              ))}
            </div>
          </fieldset>
          <div className="vt-group-buttons">
            <button type="submit" className="vt-btn vt-primary" disabled={!model.presetName.trim() || presetMerchants.length === 0}>
              {editingPresetId ? "Enregistrer" : "Créer et utiliser"}
            </button>
            <button type="button" className="vt-btn" onClick={() => model.setBuilderOpen(false)}>
              Annuler
            </button>
            {editingPresetId && (
              <button
                type="button"
                className="vt-link"
                onClick={() => {
                  if (storeFilter === `preset:${editingPresetId}`) model.setStoreFilter("Tous");
                  onDelete(editingPresetId);
                  model.setBuilderOpen(false);
                }}
              >
                Supprimer ce groupe
              </button>
            )}
          </div>
        </form>
      </VtSheet>
    );
  }
  return (
    <VtSheet key="list" title="Mes groupes de magasins" onClose={onClose}>
      <p className="vt-compare-note">Garde ensemble les magasins où tu vas vraiment, et compare seulement ceux-là.</p>
      <ul className="vt-groups">
        {groups.map((g) => (
          <li key={g.id}>
            <button
              type="button"
              aria-pressed={storeFilter === `preset:${g.id}`}
              onClick={() => {
                model.setStoreFilter(storeFilter === `preset:${g.id}` ? "Tous" : `preset:${g.id}`);
                onClose();
              }}
            >
              <b>{g.name}</b>
              <small>{g.merchants.join(", ")}</small>
            </button>
            <button type="button" className="vt-round" onClick={() => model.openEditPresetBuilder(g)} aria-label={`Modifier « ${g.name} »`}>
              <Pencil aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="vt-btn vt-primary" onClick={model.openNewPresetBuilder}>
        <Plus aria-hidden="true" />
        Créer un groupe
      </button>
    </VtSheet>
  );
}
