"use client";

import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  Award,
  Bell,
  Calendar,
  Check,
  Info,
  Loader2,
  Plus,
  Scale,
  ShieldCheck,
  Store,
  TrendingDown,
  X,
} from "lucide-react";
import { formatCAD } from "@/lib/pricing";
import type {
  ComparableOffer,
  FlyerItem,
  ProductAnalyticsResponse,
  TimeRangeKey,
} from "@/lib/types";
import { PriceChart } from "./PriceChart";

interface ProductModalProps {
  item: FlyerItem | null;
  postalCode: string;
  priceMatchStore: string;
  isInList: (flyerItemId: number) => boolean;
  isWatched: (query: string) => boolean;
  onClose: () => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onAddComparableToList: (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => void;
  onToggleWatch: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenPriceMatch: (item: {
    name: string;
    merchant: string;
    price: number | null;
    priceDisplay: string;
    cutoutImageUrl: string | null;
    validFrom: string | null;
    validTo: string | null;
    saleStory: string | null;
    unitBadge: string | null;
  }) => void;
}

const RANGES: Array<{ key: TimeRangeKey; label: string }> = [
  { key: "30d", label: "30 jours" },
  { key: "90d", label: "3 mois" },
  { key: "180d", label: "6 mois" },
  { key: "365d", label: "1 an" },
];

function formatDateFr(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
}

export function ProductModal({
  item,
  postalCode,
  priceMatchStore,
  isInList,
  isWatched,
  onClose,
  onAddToList,
  onAddComparableToList,
  onToggleWatch,
  onOpenPriceMatch,
}: ProductModalProps) {
  const [range, setRange] = useState<TimeRangeKey>("90d");
  const [analyticsState, setAnalyticsState] = useState<{
    key: string;
    data: ProductAnalyticsResponse | null;
  }>({ key: "", data: null });
  const [detailState, setDetailState] = useState<{
    id: number;
    description: string | null;
    disclaimerText: string | null;
    brand: string | null;
    dollarsOff: number | null;
    percentOff: number | null;
    originalPrice: number | null;
    unitInfo: FlyerItem["unitInfo"];
    dietaryTags?: FlyerItem["dietaryTags"];
    loyaltyInfo?: FlyerItem["loyaltyInfo"];
    shrinkflation?: FlyerItem["shrinkflation"];
  } | null>(null);
  const [targetPriceInput, setTargetPriceInput] = useState<string>(
    item?.price ? (item.price * 0.9).toFixed(2) : ""
  );
  const [showWatchForm, setShowWatchForm] = useState(false);

  const requestKey = item ? `${item.id}:${postalCode}:${range}` : "";
  const analytics = analyticsState.key === requestKey ? analyticsState.data : null;
  const loading = Boolean(item && analyticsState.key !== requestKey);
  const enriched = item && detailState?.id === item.id ? detailState : null;

  useEffect(() => {
    if (!item || !item.id) return;
    let cancelled = false;
    fetch(`/api/item/${item.id}?postalCode=${encodeURIComponent(postalCode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          res: {
            item?: {
              id: number;
              description: string | null;
              disclaimerText: string | null;
              brand: string | null;
              dollarsOff: number | null;
              percentOff: number | null;
              originalPrice: number | null;
              unitInfo: FlyerItem["unitInfo"];
              dietaryTags?: FlyerItem["dietaryTags"];
              loyaltyInfo?: FlyerItem["loyaltyInfo"];
              shrinkflation?: FlyerItem["shrinkflation"];
            };
          } | null
        ) => {
          if (!cancelled && res?.item) {
            setDetailState(res.item);
          }
        }
      )
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [item, postalCode]);

  useEffect(() => {
    if (!item) return;
    let cancelled = false;

    const params = new URLSearchParams({
      name: item.name,
      merchant: item.merchant,
      postalCode,
      range,
    });
    if (item.price !== null) params.set("price", String(item.price));
    if (item.originalPrice !== null) params.set("originalPrice", String(item.originalPrice));
    if (item.description) params.set("description", item.description);

    fetch(`/api/analytics?${params.toString()}`)
      .then((r) => r.json())
      .then((data: ProductAnalyticsResponse) => {
        if (!cancelled) setAnalyticsState({ key: requestKey, data });
      })
      .catch(() => {
        if (!cancelled) setAnalyticsState({ key: requestKey, data: null });
      });

    return () => {
      cancelled = true;
    };
  }, [item, postalCode, range, requestKey]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item) return null;

  const added = isInList(item.id);
  const watched = isWatched(item.name);

  const verdictStyle =
    analytics?.dealScore && analytics.dealScore >= 82
      ? "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]"
      : analytics?.dealScore && analytics.dealScore >= 65
        ? "bg-[#EFF7E8] text-[#2F6A1E] border-[#C9E2B6]"
        : analytics?.dealScore && analytics.dealScore < 45
          ? "bg-[#FCECE7] text-[#B83B19] border-[#F2C3B5]"
          : "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] shadow-2xl border border-[#E5DFD3]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {item.merchantLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.merchantLogo}
                alt={item.merchant}
                className="h-7 w-7 rounded-md object-contain border border-[#EFEAE0] bg-white p-0.5"
              />
            ) : (
              <Store className="h-5 w-5 text-[#114B3C]" />
            )}
            <span className="font-bold text-[#181C1A] truncate">{item.merchant}</span>
            {item.validFrom && item.validTo && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[#F7F5F0] px-2.5 py-0.5 text-xs text-[#535C57]">
                <Calendar className="h-3 w-3" />
                {formatDateFr(item.validFrom)} – {formatDateFr(item.validTo)}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Fermer la fiche produit"
            className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Hero product summary */}
          <div className="qc-card p-4 sm:p-5 flex flex-col sm:flex-row gap-5">
            <div className="flex h-40 sm:h-44 sm:w-44 shrink-0 items-center justify-center rounded-xl bg-[#F7F5F0] border border-[#EFEAE0] p-3">
              {item.cutoutImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.cutoutImageUrl}
                  alt={item.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <div className="text-center text-xs text-[#7F8782]">Aperçu indisponible</div>
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="rounded-md bg-[#EFEAE0] px-2 py-0.5 text-xs font-medium text-[#535C57]">
                    {item.aisle}
                  </span>
                  {Array.from(
                    new Set([...(item.dietaryTags ?? []), ...(enriched?.dietaryTags ?? [])])
                  ).includes("halal") && (
                    <span className="rounded-md bg-[#114B3C] px-2 py-0.5 text-xs font-extrabold text-white">
                      Halal
                    </span>
                  )}
                  {Array.from(
                    new Set([...(item.dietaryTags ?? []), ...(enriched?.dietaryTags ?? [])])
                  ).includes("quebec") && (
                    <span className="rounded-md bg-[#E6F2EE] px-2 py-0.5 text-xs font-bold text-[#114B3C]">
                      Aliments du Québec
                    </span>
                  )}
                  {(enriched?.percentOff ?? item.discountPercent) &&
                    (enriched?.percentOff ?? item.discountPercent ?? 0) >= 10 && (
                      <span className="rounded-md bg-[#FCECE7] px-2 py-0.5 text-xs font-bold text-[#D94E28]">
                        -{enriched?.percentOff ?? item.discountPercent} %
                        {enriched?.dollarsOff ? ` (-${formatCAD(enriched.dollarsOff)})` : ""}
                      </span>
                    )}
                  {(enriched?.unitInfo ?? item.unitInfo)?.displayBadge && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 text-xs font-mono font-semibold text-[#114B3C]">
                      <Scale className="h-3 w-3" />
                      {(enriched?.unitInfo ?? item.unitInfo)?.displayBadge}
                      {(enriched?.unitInfo ?? item.unitInfo)?.secondaryBadge
                        ? ` · ${(enriched?.unitInfo ?? item.unitInfo)?.secondaryBadge}`
                        : ""}
                    </span>
                  )}
                </div>

                <h2 className="text-lg sm:text-xl font-extrabold text-[#181C1A] leading-snug">
                  {item.name}
                </h2>
                {(enriched?.description ||
                  item.description ||
                  item.saleStory ||
                  enriched?.disclaimerText) && (
                  <p className="mt-1 text-sm text-[#535C57]">
                    {[
                      enriched?.brand &&
                      !item.name.toLowerCase().includes(enriched.brand.toLowerCase())
                        ? enriched.brand
                        : null,
                      enriched?.description || item.description,
                      item.saleStory,
                      enriched?.disclaimerText,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}

                {(enriched?.loyaltyInfo ?? item.loyaltyInfo) && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#F3FAF7] border border-[#B6DDD0] px-2.5 py-1 text-xs font-bold text-[#114B3C]">
                    {(enriched?.loyaltyInfo ?? item.loyaltyInfo)?.programLabel} :{" "}
                    {(enriched?.loyaltyInfo ?? item.loyaltyInfo)?.points.toLocaleString("fr-CA")} pts
                    (-{formatCAD((enriched?.loyaltyInfo ?? item.loyaltyInfo)?.dollarValue)}) → Prix net{" "}
                    <span className="font-mono">
                      {formatCAD((enriched?.loyaltyInfo ?? item.loyaltyInfo)?.netPrice)}
                    </span>
                  </div>
                )}

                {(enriched?.shrinkflation ?? analytics?.shrinkflation ?? item.shrinkflation)
                  ?.detected && (
                  <div className="mt-2 rounded-xl bg-[#FDF4E3] border border-[#ECD5A6] px-3 py-2 text-xs text-[#7D4F07]">
                    <strong>Alerte Réduflation :</strong>{" "}
                    {(enriched?.shrinkflation ?? analytics?.shrinkflation ?? item.shrinkflation)
                      ?.message}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl font-extrabold font-mono text-[#D94E28] tabular-nums">
                    {item.priceDisplay}
                  </span>
                  {(enriched?.originalPrice ?? item.originalPrice) &&
                    item.price &&
                    (enriched?.originalPrice ?? item.originalPrice ?? 0) > item.price && (
                      <span className="text-sm font-mono text-[#7F8782] line-through tabular-nums">
                        {formatCAD(enriched?.originalPrice ?? item.originalPrice)}
                      </span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => onAddToList(item)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                      added
                        ? "bg-[#E6F2EE] text-[#114B3C] border border-[#114B3C]/25"
                        : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                    }`}
                  >
                    {added ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    {added ? "Dans ma liste" : "Ajouter à ma liste"}
                  </button>

                  <button
                    onClick={() =>
                      onOpenPriceMatch({
                        name: item.name,
                        merchant: item.merchant,
                        price: item.price,
                        priceDisplay: item.priceDisplay,
                        cutoutImageUrl: item.cutoutImageUrl,
                        validFrom: item.validFrom,
                        validTo: item.validTo,
                        saleStory: item.saleStory,
                        unitBadge: item.unitInfo?.displayBadge ?? null,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#181C1A] hover:bg-[#F7F5F0] cursor-pointer"
                    title={`Afficher la preuve plein écran pour Imbattable chez ${priceMatchStore}`}
                  >
                    <ShieldCheck className="h-4 w-4 text-[#114B3C]" />
                    Preuve Imbattable
                  </button>

                  <button
                    onClick={() => setShowWatchForm((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold cursor-pointer ${
                      watched
                        ? "border-[#D94E28]/40 bg-[#FCECE7] text-[#D94E28]"
                        : "border-[#E5DFD3] bg-white text-[#535C57] hover:bg-[#F7F5F0]"
                    }`}
                    title="Suivre ce produit et définir une alerte de prix"
                  >
                    <Bell className="h-4 w-4" />
                    {watched ? "Suivi" : "Alerte"}
                  </button>
                </div>
              </div>

              {showWatchForm && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3 text-sm">
                  <span className="font-medium text-[#181C1A]">M&apos;alerter sous :</span>
                  <div className="relative w-28">
                    <input
                      type="number"
                      step="0.10"
                      min="0"
                      value={targetPriceInput}
                      onChange={(e) => setTargetPriceInput(e.target.value)}
                      className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 pr-6 font-mono text-sm"
                      placeholder="4.99"
                    />
                    <span className="absolute right-2.5 top-1.5 text-[#7F8782]">$</span>
                  </div>
                  <button
                    onClick={() => {
                      const val = Number.parseFloat(targetPriceInput);
                      onToggleWatch(item, Number.isFinite(val) && val > 0 ? val : null);
                      setShowWatchForm(false);
                    }}
                    className="rounded-lg bg-[#D94E28] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#BE411E] cursor-pointer"
                  >
                    Enregistrer l&apos;alerte
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Analytics Section: Deal Score + Historical Price Range */}
          <div className="qc-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-[#114B3C]" />
                  Analyse & Historique du prix
                </h3>
                <p className="text-xs text-[#535C57] mt-0.5">
                  Vérifie si cette promotion est vraiment avantageuse sur la plage choisie.
                </p>
              </div>

              {/* Time range pills */}
              <div className="inline-flex rounded-xl bg-[#F7F5F0] p-1 border border-[#E5DFD3]">
                {RANGES.map((r) => (
                  <button
                    key={r.key}
                    onClick={() => setRange(r.key)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      range === r.key
                        ? "bg-white text-[#114B3C] shadow-xs"
                        : "text-[#535C57] hover:text-[#181C1A]"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {loading && !analytics ? (
              <div className="flex h-48 items-center justify-center gap-2 text-sm text-[#535C57]">
                <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
                Analyse des circulaires québécois en cours…
              </div>
            ) : analytics ? (
              <>
                {/* Verdict + Key Metrics */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div
                    className={`md:col-span-6 rounded-xl border p-3.5 flex items-center gap-3.5 ${verdictStyle}`}
                  >
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-white/80 font-mono font-extrabold text-lg tabular-nums">
                      {analytics.dealScore}
                      <span className="text-[9px] font-sans font-semibold uppercase tracking-wide opacity-70">
                        /100
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-extrabold text-sm">
                        <Award className="h-4 w-4 shrink-0" />
                        {analytics.verdict}
                      </div>
                      <p className="text-xs mt-0.5 leading-relaxed opacity-90">
                        {analytics.verdictSummary}
                      </p>
                    </div>
                  </div>

                  <div className="md:col-span-6 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3">
                      <div className="text-[11px] font-medium text-[#535C57]">Plus bas</div>
                      <div className="mt-0.5 font-mono text-base font-extrabold text-[#114B3C] tabular-nums">
                        {formatCAD(analytics.minPrice)}
                      </div>
                      <div className="text-[10px] text-[#7F8782]">sur la plage</div>
                    </div>
                    <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3">
                      <div className="text-[11px] font-medium text-[#535C57]">Médiane</div>
                      <div className="mt-0.5 font-mono text-base font-extrabold text-[#181C1A] tabular-nums">
                        {formatCAD(analytics.medianPrice)}
                      </div>
                      <div className="text-[10px] text-[#7F8782]">
                        cycle ~{analytics.estimatedPromoCycleWeeks} sem.
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3">
                      <div className="text-[11px] font-medium text-[#535C57]">Plus haut</div>
                      <div className="mt-0.5 font-mono text-base font-extrabold text-[#535C57] tabular-nums">
                        {formatCAD(analytics.maxPrice)}
                      </div>
                      <div className="text-[10px] text-[#7F8782]">prix observé</div>
                    </div>
                  </div>
                </div>

                {/* SVG Price Chart */}
                <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-3.5">
                  <PriceChart
                    history={analytics.history}
                    medianPrice={analytics.medianPrice}
                    currentPrice={analytics.currentPrice}
                  />
                </div>

                {/* Provenance note */}
                <div className="flex items-start gap-2 rounded-lg bg-[#F7F5F0] px-3 py-2 text-[11px] text-[#535C57]">
                  <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#114B3C]" />
                  <span>
                    {analytics.dataSourceMode === "verified" ? (
                      <>
                        <strong>Historique réel vérifié</strong> ({analytics.realSnapshotCount}{" "}
                        relevés enregistrés dans votre base SQLite locale).
                      </>
                    ) : (
                      <>
                        <strong>Mode hybride transparent</strong> : prix actuel et comparables en
                        direct des circulaires du Québec + courbe de référence saisonnière en
                        attendant 3+ semaines de relevés accumulés ({analytics.realSnapshotCount}{" "}
                        relevé{analytics.realSnapshotCount > 1 ? "s" : ""} enregistré
                        {analytics.realSnapshotCount > 1 ? "s" : ""}).
                      </>
                    )}
                  </span>
                </div>
              </>
            ) : null}
          </div>

          {/* Multi-store live comparison */}
          <div className="qc-card p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2">
                <Store className="h-4 w-4 text-[#114B3C]" />
                Dans les autres magasins cette semaine
              </h3>
              <span className="text-xs text-[#535C57]">
                Code postal <span className="font-mono font-semibold">{postalCode}</span>
              </span>
            </div>

            {loading && !analytics ? (
              <div className="py-6 text-center text-sm text-[#7F8782]">
                Recherche des offres concurrentes…
              </div>
            ) : analytics && analytics.comparables.length > 0 ? (
              <div className="divide-y divide-[#EFEAE0] border border-[#EFEAE0] rounded-xl overflow-hidden bg-white">
                {analytics.comparables.map((offer) => {
                  const offerInList = isInList(offer.id);
                  const isSameStore =
                    offer.merchant.toLowerCase() === item.merchant.toLowerCase();
                  return (
                    <div
                      key={`${offer.merchant}-${offer.id}`}
                      className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 ${
                        offer.isCheaper ? "bg-[#F3FAF7]" : ""
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {offer.cutoutImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={offer.cutoutImageUrl}
                            alt={offer.name}
                            className="h-11 w-11 rounded-lg object-contain bg-[#F7F5F0] p-1 border border-[#EFEAE0] shrink-0"
                          />
                        ) : (
                          <div className="h-11 w-11 rounded-lg bg-[#F7F5F0] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-sm text-[#181C1A]">
                              {offer.merchant}
                            </span>
                            {isSameStore && (
                              <span className="rounded bg-[#EFEAE0] px-1.5 py-0.5 text-[10px] font-semibold text-[#535C57]">
                                Sélectionné
                              </span>
                            )}
                            {offer.isCheaper && offer.savingsVsCurrent && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#114B3C] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                <ArrowDownRight className="h-3 w-3" />-
                                {formatCAD(offer.savingsVsCurrent)}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#535C57] truncate max-w-md">
                            {offer.name}
                          </div>
                          {offer.unitInfo?.displayBadge && (
                            <div className="text-[11px] font-mono text-[#114B3C] mt-0.5">
                              {offer.unitInfo.displayBadge}
                              {offer.unitInfo.secondaryBadge
                                ? ` · ${offer.unitInfo.secondaryBadge}`
                                : ""}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <div className="text-right">
                          <div className="font-mono font-extrabold text-base text-[#181C1A] tabular-nums">
                            {offer.priceDisplay}
                          </div>
                          {offer.validTo && (
                            <div className="text-[10px] text-[#7F8782]">
                              jusqu&apos;au {formatDateFr(offer.validTo)}
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() =>
                            onAddComparableToList(offer, {
                              isPriceMatch:
                                offer.merchant.toLowerCase() !== priceMatchStore.toLowerCase(),
                            })
                          }
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                            offerInList
                              ? "bg-[#E6F2EE] text-[#114B3C]"
                              : "bg-[#EFEAE0] text-[#181C1A] hover:bg-[#114B3C] hover:text-white"
                          }`}
                          title={`Ajouter à la liste (avec option Imbattable pour ${priceMatchStore})`}
                        >
                          {offerInList ? "Ajouté ✓" : "+ Liste"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl bg-[#F7F5F0] p-4 text-center text-sm text-[#7F8782]">
                Aucune autre bannière n&apos;affiche ce produit exact en circulaire cette semaine.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
