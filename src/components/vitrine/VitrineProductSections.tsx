"use client";

/** Fiche produit Vitrine : la comparaison des magasins et le prix dans le temps. */
import { ShieldCheck } from "lucide-react";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { offerPeekFromComparable, offerPeekFromFlyerItem } from "@/lib/offer-navigation";
import { formatCAD, formatUnitBadge, isWeightUnitInfo } from "@/lib/pricing";
import type { AnalyticsViewStyle, ComparableOffer, WeightDisplayUnit } from "@/lib/types";
import { calmText, formatNote, prettyUnitBadge, shortDay } from "@/lib/vitrine-format";
import { RANGES, type StoreSortMode } from "../product/useProductSheet";
import { AddButton, MerchantLogo, Price, VtChip, VtSegment, VtSelect } from "./parts";
import { VitrineChart } from "./VitrineChart";
import type { ProductPageProps } from "./VitrineProduct";

export function StoreOffers(props: ProductPageProps) {
  const { item, sheet, weightUnit, onChangeWeightUnit } = props;
  const { analytics, loading, storeOffers, sameBrandOnly, setSameBrandOnly, detectedBrand, sameBrandOfferCount } = sheet;
  const waiting = loading && !analytics && !sheet.failed;
  const others = sheet.rawEnrichedOffers.length > storeOffers.length;
  const byWeight = isWeightUnitInfo(sheet.effectiveItemUnit) || storeOffers.some((o) => isWeightUnitInfo(o.unitInfo));
  const perUnit = { "$/u.": "à l’unité", "$/lb": "à la livre", "$/100ml": "au 100 ml" }[sheet.unitSortLabel] ?? "au 100 g";
  const sorts: Array<{ id: Exclude<StoreSortMode, "auto">; label: string }> = [
    { id: "cheapest", label: "Moins cher" },
    ...(sheet.hasUnitPrices ? [{ id: "unit" as const, label: `Prix ${perUnit}` }] : []),
    { id: "expensive", label: "Plus cher" },
  ];
  return (
    <section className="vt-detail-sec" aria-labelledby="vt-stores-title">
      <h2 id="vt-stores-title">
        Magasin par magasin. {storeOffers.length > 1 && <em>{storeOffers.length} l’offrent cette semaine.</em>}
      </h2>
      {(storeOffers.length > 1 || sameBrandOnly) && (
        <div className="vt-detail-tools">
          <VtSelect label="Classer les magasins" value={sheet.effectiveStoreSort} options={sorts} onChange={sheet.setStoreSort} />
          {byWeight && onChangeWeightUnit && (
            <VtSelect<WeightDisplayUnit>
              label="Comparer les prix au poids"
              value={weightUnit}
              options={[
                { id: "100g", label: "Au 100 g" },
                { id: "lb", label: "À la livre" },
              ]}
              onChange={onChangeWeightUnit}
            />
          )}
          {(detectedBrand || sameBrandOnly) && (
            <VtChip pressed={sameBrandOnly} onClick={() => setSameBrandOnly(!sameBrandOnly)}>
              {detectedBrand ? `${detectedBrand} seulement` : "Même marque"}
              {sameBrandOfferCount > 0 && <span className="vt-count">{sameBrandOfferCount}</span>}
            </VtChip>
          )}
        </div>
      )}
      {sheet.hasFormatDifferences && sheet.hasUnitPrices && storeOffers.length > 1 && (
        <p className="vt-detail-hint">Les formats varient d’un magasin à l’autre : regarde le prix {perUnit}.</p>
      )}
      {waiting ? (
        <div className="vt-offers" role="status">
          <span className="sr-only">Comparaison des magasins en cours</span>
          {[0, 1, 2].map((i) => (
            <span key={i} className="vt-offer vt-ghost" aria-hidden="true" />
          ))}
        </div>
      ) : storeOffers.length > 0 ? (
        <ul className="vt-offers">
          {storeOffers.map((o, i) => (
            <OfferRow key={`${o.merchant}-${o.id}-${i}`} offer={o} index={i} {...props} />
          ))}
        </ul>
      ) : sheet.failed ? (
        <p className="vt-detail-hint">La comparaison des magasins n’est pas disponible pour le moment. Réessaie plus tard.</p>
      ) : (
        <p className="vt-detail-hint">
          {sameBrandOnly
            ? `Aucun autre magasin n’annonce ${detectedBrand ?? "cette marque"} cette semaine.`
            : `Aucun autre magasin n’annonce un produit comparable cette semaine. Tu le trouves chez ${item.merchant}.`}
        </p>
      )}
      {sameBrandOnly && others && storeOffers.length <= 1 && (
        <button type="button" className="vt-btn" onClick={() => setSameBrandOnly(false)}>
          Voir toutes les marques
        </button>
      )}
    </section>
  );
}

function OfferRow({
  offer,
  index,
  item,
  sheet,
  weightUnit,
  priceMatchStore,
  isInList,
  onPeekOffers,
  onOpenPriceMatch,
  onAddComparableToList,
}: ProductPageProps & { offer: ComparableOffer; index: number }) {
  const { storeOffers, cheapestOffer, detectedBrand } = sheet;
  const here = offer.merchant.toLowerCase() === item.merchant.toLowerCase();
  const best = cheapestOffer !== null && offer.id === cheapestOffer.id && offer.merchant === cheapestOffer.merchant;
  const unit = prettyUnitBadge(formatUnitBadge(offer.unitInfo, weightUnit));
  const canMatch = isPriceMatchEligible(offer, priceMatchStore);
  const facts = [
    here ? "l’offre que tu regardes" : null,
    offer.brand && offer.brand !== detectedBrand ? offer.brand : null,
    offer.formatLabel ? `${offer.formatLabel}${offer.formatDiffers ? " (format différent)" : ""}` : null,
    unit && `${offer.unitInfo?.isEstimated ? "environ " : ""}${unit}`,
    // La date n'est écrite que si elle diffère de celle de l'offre regardée, en haut de la fiche.
    offer.validTo && shortDay(offer.validTo) !== shortDay(item.validTo) ? `jusqu’à ${shortDay(offer.validTo)}` : null,
  ].filter(Boolean);
  return (
    <li className={`vt-offer ${best && storeOffers.length > 1 ? "vt-best" : ""}`} data-testid="modal-store-offer">
      <button
        type="button"
        className="vt-offer-open"
        disabled={!onPeekOffers}
        aria-label={`Voir l’offre de ${offer.merchant}, ${offer.priceDisplay}`}
        onClick={() => onPeekOffers?.(storeOffers.map(offerPeekFromComparable), index, offerPeekFromFlyerItem(item))}
      >
        <span className="vt-offer-text">
          <MerchantLogo merchant={offer.merchant} />
          <small>
            {best && storeOffers.length > 1 && <b>{sheet.hasFormatDifferences && sheet.hasUnitPrices ? "Meilleur prix au format, " : "Meilleur prix, "}</b>}
            {facts.join(", ")}
          </small>
        </span>
        <Price display={offer.priceDisplay} price={offer.price} originalPrice={offer.originalPrice} />
      </button>
      {canMatch && (
        <button
          type="button"
          className="vt-round vt-offer-proof"
          title="Préparer la preuve Imbattable"
          aria-label={`Préparer la preuve Imbattable avec l’offre de ${offer.merchant}`}
          onClick={() =>
            onOpenPriceMatch({
              name: offer.name,
              merchant: offer.merchant,
              price: offer.price,
              priceDisplay: offer.priceDisplay,
              cutoutImageUrl: offer.cutoutImageUrl,
              validFrom: offer.validFrom,
              validTo: offer.validTo,
              saleStory: offer.saleStory,
              unitBadge: formatUnitBadge(offer.unitInfo, weightUnit),
            })
          }
        >
          <ShieldCheck aria-hidden="true" />
        </button>
      )}
      <AddButton
        name={`l’offre de ${offer.merchant}`}
        inList={isInList(offer.id)}
        onToggle={() => onAddComparableToList(offer, { isPriceMatch: canMatch })}
      />
    </li>
  );
}

const VIEWS: Array<{ id: AnalyticsViewStyle; label: string }> = [
  { id: "essentiel", label: "Essentiel" },
  { id: "courbe", label: "Courbe" },
  { id: "expert", label: "Relevés" },
];

export function ProductHistory({ item, sheet, analyticsViewStyle, onChangeAnalyticsViewStyle }: ProductPageProps) {
  const {
    analytics,
    loading,
    range,
    setRange,
    chartScope,
    setChartScope,
    projectedHistory,
    chartUnitSuffix,
    isRebateOnly,
    scoreText,
    scoreTier,
    verdictLabel,
    gaugeRange,
    activeMinPrice,
    activeMedianPrice,
    activeMaxPrice,
    activeCurrentMetric,
    activeRegularPrice,
  } = sheet;
  const suffix = prettyUnitBadge(chartUnitSuffix) ?? "";
  const money = (v: number | null) => (v === null ? "—" : `${formatCAD(v)}${suffix}`);
  const stats: Array<[string, number | null]> = [
    ["Plus bas", activeMinPrice],
    ["Habituel", activeMedianPrice],
    ...(activeRegularPrice ? ([["Prix régulier", activeRegularPrice]] as Array<[string, number]>) : []),
    ...(!activeRegularPrice || analyticsViewStyle === "expert" ? ([["Plus haut", activeMaxPrice]] as Array<[string, number | null]>) : []),
  ];
  return (
    <section className="vt-detail-sec" aria-labelledby="vt-history-title">
      <h2 id="vt-history-title">
        Le prix dans le temps. {scoreText !== "—" && <em>{verdictLabel}.</em>}
      </h2>
      {loading && !analytics && !sheet.failed ? (
        <div role="status">
          <span className="sr-only">Calcul de l’historique en cours</span>
          <span className="vt-offer vt-ghost vt-ghost-tall" aria-hidden="true" />
        </div>
      ) : !analytics ? (
        <p className="vt-detail-hint">L’historique n’est pas disponible pour le moment. Réessaie plus tard.</p>
      ) : (
        <>
          <div className="vt-verdict">
            {scoreText !== "—" && (
              <strong className={`vt-score vt-tier-${scoreTier}`}>
                {formatNote(sheet.score10)}
                <small>sur 10</small>
              </strong>
            )}
            <div>
              <p>{calmText(sheet.shownVerdictSummary)}</p>
              {!isRebateOnly && sheet.modalHistoryDetail && <p data-testid="modal-history-verdict">{calmText(sheet.modalHistoryDetail)}</p>}
            </div>
          </div>

          <div className="vt-detail-tools">
            <VtSelect label="Façon de montrer l’historique" value={analyticsViewStyle} options={VIEWS} onChange={onChangeAnalyticsViewStyle} />
            <VtSelect
              label="Magasins de l’historique"
              value={chartScope}
              options={[
                { id: "market", label: "Au Québec" },
                { id: "store", label: `Chez ${item.merchant}` },
              ]}
              onChange={setChartScope}
            />
            {analyticsViewStyle !== "essentiel" && (
              <VtSegment
                label="Période"
                value={range}
                options={RANGES.map((r) => ({ id: r.key, label: r.label.replace("jours", "j") }))}
                onChange={setRange}
              />
            )}
          </div>

          {analyticsViewStyle === "essentiel"
            ? gaugeRange && (
                <div
                  className="vt-gauge"
                  role="img"
                  aria-label={`Prix actuel ${money(activeCurrentMetric)}, plus bas ${money(activeMinPrice)}, plus haut ${money(gaugeRange.high)}`}
                >
                  <i style={{ left: `${gaugeRange.currentPct}%` }} />
                </div>
              )
            : (
                <VitrineChart
                  key={`${range}-${chartScope}`}
                  history={projectedHistory.points}
                  median={activeMedianPrice}
                  regular={activeRegularPrice}
                  current={activeCurrentMetric}
                  unitSuffix={suffix}
                  stepLine={analyticsViewStyle === "expert"}
                />
              )}

          {!isRebateOnly && (
            <dl className="vt-stats">
              {stats.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{money(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {analyticsViewStyle === "expert" && <Readings sheet={sheet} money={money} />}
          <p className="vt-source">{sourceSentence(item.merchant, sheet)}</p>
        </>
      )}
    </section>
  );
}

/** Tous les relevés, du plus récent au plus ancien. */
function Readings({ sheet, money }: { sheet: ProductPageProps["sheet"]; money: (v: number | null) => string }) {
  const now = sheet.activeCurrentMetric;
  return (
    <div className="vt-table" tabIndex={0} role="group" aria-label="Relevés de prix">
      <table>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Où</th>
            <th scope="col">Prix</th>
            <th scope="col">Écart</th>
          </tr>
        </thead>
        <tbody>
          {[...sheet.projectedHistory.points].reverse().map((p, i) => {
            const diff = now === null ? null : Math.round((p.displayPrice - now) * 100) / 100;
            return (
              <tr key={`${p.date}-${i}`}>
                <td>{p.label}</td>
                <td>
                  {p.merchant}
                  {p.sourceType === "shelf_regular" && " (en rayon)"}
                </td>
                <td>
                  {money(p.displayPrice)}
                  {sheet.isUnitHistoryMode && Math.abs(p.rawPrice - p.displayPrice) > 0.02 && <small> {formatCAD(p.rawPrice)}</small>}
                </td>
                <td>{diff === null ? "—" : Math.abs(diff) < 0.01 ? "égal" : `${diff > 0 ? "+" : "−"}${formatCAD(Math.abs(diff))}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** D'où viennent les chiffres, en une ou deux phrases. */
function sourceSentence(merchant: string, { analytics, chartScope }: ProductPageProps["sheet"]): string {
  if (!analytics) return "";
  const out: string[] = [];
  const n = analytics.realSnapshotCount;
  const statcan = analytics.statcanBenchmark;
  if (chartScope === "store") {
    out.push(`${plural(analytics.storeStats?.realSnapshotCount ?? 0, "relevé")} chez ${merchant}. Un nouveau s’ajoute chaque semaine.`);
  } else if (analytics.dataSourceMode === "verified") {
    out.push(`D’après ${plural(n, "relevé vérifié", "relevés vérifiés")} dans les circulaires.`);
  } else if (analytics.dataSourceMode === "statcan_augmented" && statcan) {
    out.push(
      `Repère de Statistique Canada (tableau ${statcan.tableId}, « ${statcan.productLabelFr} », ${statcan.unitLabel}), avec ${plural(n, "relevé")} dans les circulaires.`
    );
  } else if (analytics.dataSourceMode === "market_snapshot") {
    out.push(`D’après les circulaires de la semaine et ${plural(n, "relevé")}. La courbe se complète chaque semaine.`);
  } else {
    out.push("Le suivi commence : seul le prix de cette semaine est connu.");
  }
  const shelf = analytics.shelfRegularSnapshotCount ?? 0;
  if (shelf > 0) out.push(`${plural(shelf, "prix régulier vérifié", "prix réguliers vérifiés")} en rayon.`);
  const rejected = analytics.rejectedOutlierCount;
  if (rejected > 0) out.push(`${plural(rejected, "offre non comparable écartée", "offres non comparables écartées")}.`);
  return out.join(" ");
}
