"use client";

/**
 * Planificateur, style Vitrine : « Où faire l'épicerie ? ». Trois façons de faire, leur total, puis où
 * prendre chaque article. Mêmes calculs que la vue classique (`/api/planner`, `planner-trips`).
 */
import { useState } from "react";
import { Check, Clock, Plus } from "lucide-react";
import { isSoldByWeight } from "@/lib/compare-sort";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { buildStarterStaples, detectStarterPack, LOYALTY_OPTIONS, type StarterPack } from "@/lib/planner-packs";
import { loyaltyDiscount, tripLines, type TripLine } from "@/lib/planner-trips";
import { adaptWeightTextInSentence, formatCAD } from "@/lib/pricing";
import type { FlyerItem, LoyaltyProgram, PlannerStapleResult, StapleItem, TripSimulationOption, WeightDisplayUnit } from "@/lib/types";
import { useResettableState } from "@/lib/use-resettable-state";
import { calmText } from "@/lib/vitrine-format";
import { useWeeklyPlan } from "../planner/useWeeklyPlan";
import { AddButton, describeOffer, MerchantLogo, Price, ProductPhoto, sceneStyle, VtChip, VtSection } from "./parts";
import "../../app/vitrine-compare.css";

export interface VitrinePlannerProps {
  postalCode: string;
  priceMatchStore: string;
  weightUnit: WeightDisplayUnit;
  staples: StapleItem[];
  loyaltyCards: LoyaltyProgram[];
  halalPreference: boolean;
  onUpdateStaples: (next: StapleItem[]) => void;
  onToggleLoyaltyCard: (card: LoyaltyProgram) => void;
  onToggleHalalPreference: () => void;
  /** Envoie tout le panier : les offres choisies, et le nom des articles sans offre. */
  onAddPlanToList: (picks: Array<{ item: FlyerItem; isPriceMatch: boolean }>, reminders: string[]) => void;
  isInList: (flyerItemId: number) => boolean;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onToggleList: (item: FlyerItem) => void;
  onSelectItem: (item: FlyerItem) => void;
  onOpenList: () => void;
}

const plural = (n: number, word: string) => `${n}\u00a0${word}${n > 1 ? "s" : ""}`;

/** Toujours dans le même ordre à l'écran ; le moins cher porte une étiquette. */
const WAYS: Array<{ mode: TripSimulationOption["mode"]; title: string }> = [
  { mode: "single_store", title: "Un seul arrêt" },
  { mode: "two_stores", title: "Deux arrêts" },
  { mode: "price_match_one_stop", title: "Imbattable" },
];
const PACKS: Array<{ id: StarterPack; label: string }> = [
  { id: "classic", label: "Panier classique" },
  { id: "halal", label: "Panier halal" },
];

function wayText(trip: TripSimulationOption): string {
  if (trip.mode === "two_stores") return "Chaque article là où il coûte le moins.";
  if (trip.mode === "single_store") return `Tout chez ${trip.stores[0]}, le moins cher pour ce panier.`;
  return `Tout chez ${trip.stores[0]}, qui égale les autres prix.`;
}

function wayNote(trip: TripSimulationOption, single: TripSimulationOption | undefined): string {
  if (trip.mode === "price_match_one_stop") {
    return trip.priceMatchCount > 0 ? `${plural(trip.priceMatchCount, "preuve")} à montrer à la caisse` : "Aucune preuve à montrer";
  }
  const missing = trip.totalItems - trip.coveredItems;
  if (missing > 0) return `${plural(missing, "article")} au prix estimé`;
  const saved = trip.mode === "two_stores" && single ? single.estimatedTotal - trip.estimatedTotal : 0;
  return saved >= 0.01 ? `${formatCAD(saved)} de moins qu’un seul arrêt` : "Tout est en circulaire";
}

/** Conseil « cette semaine ou la prochaine », seulement quand il change quelque chose. */
function timingNote(result: PlannerStapleResult, offer: FlyerItem | null, weightUnit: WeightDisplayUnit): string | null {
  const ownOffer = offer !== null && result.bestActive?.id === offer.id;
  if (result.timingAdvice === "neutral" || (result.timingAdvice === "buy_now" && !ownOffer)) return null;
  return calmText(adaptWeightTextInSentence(result.timingMessage, weightUnit)).replace(/^Attends jeudi : /, "Attends jeudi, ");
}

function PlanRow({
  line,
  weightUnit,
  loyalty,
  inList,
  onOpen,
  onToggleList,
}: {
  line: TripLine;
  weightUnit: WeightDisplayUnit;
  loyalty: Set<LoyaltyProgram>;
  inList: boolean;
  onOpen: () => void;
  onToggleList: () => void;
}) {
  const { result, offer, store, cost, isPriceMatch } = line;
  const { staple } = result;
  const info = offer ? describeOffer(offer, weightUnit) : null;
  const points = offer ? loyaltyDiscount(offer, loyalty) : 0;
  const advice = timingNote(result, offer, weightUnit);
  const facts = offer
    ? [
        isPriceMatch ? `Prix de ${offer.merchant}, à faire égaler` : null,
        isSoldByWeight(offer.unitInfo) ? `compté pour ${staple.quantity}\u00a0lb` : info?.format,
        info?.condition,
        points > 0 ? `${formatCAD(points)} de points déduits` : null,
      ].filter((t): t is string => Boolean(t))
    : [`Pas dans la circulaire de ${store} : prix estimé`];
  const body = (
    <>
      <span className="vt-row-photo">
        <ProductPhoto item={offer ?? { name: staple.label, aisle: "Garde-manger", cutoutImageUrl: null }} />
      </span>
      <span className="vt-rank-text">
        <b>{staple.label}</b>
        {info && <span className="vt-plan-offer">{info.name}</span>}
        <small>
          {!isPriceMatch && <span className="vt-rank-store">{store}</span>}
          {facts.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </small>
        {advice && <small className="vt-urgent">{advice}</small>}
      </span>
      <span className="vt-rank-logo">
        <MerchantLogo merchant={offer?.merchant ?? store} />
      </span>
      <span className="vt-rank-price">
        <Price display={formatCAD(cost)} />
        <small>{offer ? info?.unit : "estimé"}</small>
      </span>
    </>
  );
  return (
    <li className="vt-rank vt-plan-row" style={sceneStyle(offer?.name ?? staple.label, offer?.aisle)}>
      {offer ? (
        <button type="button" className="vt-rank-open" onClick={onOpen} aria-label={`${staple.label} : ${info?.name}, ${offer.merchant}, ${formatCAD(cost)}`}>
          {body}
        </button>
      ) : (
        <div className="vt-rank-open">{body}</div>
      )}
      {offer ? <AddButton name={info?.name ?? staple.label} inList={inList} onToggle={onToggleList} /> : <span className="vt-plan-noadd" />}
    </li>
  );
}

export function VitrinePlanner({
  postalCode,
  priceMatchStore,
  weightUnit,
  staples,
  loyaltyCards,
  halalPreference,
  onUpdateStaples,
  onToggleLoyaltyCard,
  onToggleHalalPreference,
  onAddPlanToList,
  isInList,
  onAddToList,
  onToggleList,
  onSelectItem,
  onOpenList,
}: VitrinePlannerProps) {
  /** Articles mis de côté cette fois-ci : ils restent dans le panier. */
  const [off, setOff] = useState<string[]>([]);
  const [picked, setPicked] = useState<TripSimulationOption["mode"] | null>(null);
  /** Le panier personnel, gardé quand on essaie un panier de départ. */
  const [mine, setMine] = useState<StapleItem[] | null>(null);
  /** Le dernier envoi : les rappels sans offre ne se reconnaissent pas dans la liste. */
  const [sent, setSent] = useState("");
  const [draft, setDraft] = useState("");
  const [draftHalal, setDraftHalal] = useResettableState(halalPreference);

  const active = staples.filter((s) => !off.includes(s.id));
  const plan = useWeeklyPlan({ postalCode, staples: active, loyaltyCards, priceMatchStore, halalPreference });
  const loyalty = new Set(loyaltyCards);
  const pack = detectStarterPack(staples);
  const custom = pack === null && staples.length > 0;
  const setAside = staples.filter((s) => off.includes(s.id));

  const cheapest = plan.simulations[0];
  const trip = plan.simulations.find((s) => s.mode === picked) ?? cheapest;
  const single = plan.simulations.find((s) => s.mode === "single_store");
  const lines = trip ? tripLines(plan.results, trip, loyalty) : [];
  const noOffer = plan.results.filter((r) => r.alternativeOffers.length === 0);
  const picks = lines.flatMap((l) => (l.offer ? [{ item: l.offer, isPriceMatch: l.isPriceMatch && isPriceMatchEligible(l.offer, priceMatchStore) }] : []));
  const reminders = [...lines.filter((l) => !l.offer).map((l) => l.result.staple.label), ...noOffer.map((r) => r.staple.label)];
  const matched = picks.filter((p) => p.isPriceMatch).length;
  const sendKey = [...picks.map((p) => p.item.id), ...reminders].join("|");
  const allSent = picks.every((p) => isInList(p.item.id)) && (reminders.length === 0 || sent === sendKey);
  const nextWeekKnown = plan.results.some((r) => r.bestPreview);

  const choosePack = (kind: StarterPack) => {
    if (pack === kind) return;
    if (custom) setMine(staples);
    onUpdateStaples(buildStarterStaples(kind));
  };
  const addStaple = () => {
    const name = draft.trim();
    if (!name) return;
    onUpdateStaples([...staples, { id: `st-${Date.now()}`, query: name, label: name, halalOnly: draftHalal, quantity: 1 }]);
    setDraft("");
  };

  return (
    <div className="vt-page" data-testid="vitrine-planner">
      <header className="vt-title">
        <div>
          <h1>Où faire l’épicerie ?</h1>
          <p>
            {active.length > 0
              ? `${plural(active.length, "article")} pour la semaine. On calcule le total partout.`
              : "Choisis un panier de départ, ou écris tes produits de chaque semaine."}
          </p>
        </div>
      </header>

      <div className="vt-chips vt-packs" role="group" aria-label="Panier">
        {(custom || mine) && (
          <VtChip pressed={custom} onClick={() => !custom && mine && onUpdateStaples(mine)}>
            Mon panier
          </VtChip>
        )}
        {PACKS.map((p) => (
          <VtChip key={p.id} pressed={pack === p.id} onClick={() => choosePack(p.id)}>
            {p.label}
          </VtChip>
        ))}
      </div>

      {plan.failed && (
        <div className="vt-note-box vt-plan-note" role="alert">
          <Clock aria-hidden="true" />
          <div>
            <b>Le calcul n’a pas pu se terminer.</b>
            <span>Les circulaires n’ont pas répondu.</span>
          </div>
          <button type="button" className="vt-btn" onClick={plan.retry}>
            Réessayer
          </button>
        </div>
      )}

      {active.length > 0 && (plan.loading || plan.simulations.length > 0) && (
        <div className="vt-ways" role="group" aria-label="Façon de faire l’épicerie" aria-busy={plan.loading}>
          {plan.simulations.length === 0
            ? WAYS.map((w) => <div key={w.mode} className="vt-way vt-ghost" aria-hidden="true" />)
            : WAYS.map(({ mode, title }) => {
                const t = plan.simulations.find((s) => s.mode === mode);
                if (!t) return null;
                return (
                  <button key={mode} type="button" className="vt-way" aria-pressed={trip === t} onClick={() => setPicked(mode)}>
                    <span className="vt-way-head">
                      <b>{title}</b>
                      {t === cheapest && <span className="vt-way-best">Le moins cher</span>}
                    </span>
                    <span className="vt-way-text">{wayText(t)}</span>
                    <span className="vt-way-logos">
                      {t.stores.map((s) => (
                        <MerchantLogo key={s} merchant={s} />
                      ))}
                    </span>
                    <Price display={formatCAD(t.estimatedTotal)} />
                    <small>{wayNote(t, single)}</small>
                  </button>
                );
              })}
        </div>
      )}
      {active.length > 0 && (
        <p className="vt-compare-note vt-plan-foot" role="status">
          {plan.loading
            ? `On cherche ${plural(active.length, "article")} dans les circulaires…`
            : plan.simulations.length > 0
              ? `Viandes et vrac : comptés pour 1\u00a0lb.${plan.loyaltySavings > 0 ? ` Points déduits : ${formatCAD(plan.loyaltySavings)}.` : ""}`
              : plan.failed
                ? ""
                : "Aucun de ces articles n’est en circulaire cette semaine."}
        </p>
      )}

      <VtSection title="Ton panier." sub={staples.length > 0 ? "Touche un article pour l’enlever ou le remettre." : undefined}>
        {staples.length > 0 && (
          <div className="vt-chips vt-chips-wrap" role="group" aria-label="Articles du panier">
            {staples.map((s) => {
              const on = !off.includes(s.id);
              return (
                <VtChip key={s.id} pressed={on} onClick={() => setOff((cur) => (on ? [...cur, s.id] : cur.filter((x) => x !== s.id)))}>
                  {on ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
                  {s.label}
                  {s.halalOnly && !/halal/i.test(s.label) && <span className="vt-count">halal</span>}
                </VtChip>
              );
            })}
          </div>
        )}
        {setAside.length > 0 && (
          <button
            type="button"
            className="vt-link"
            onClick={() => {
              onUpdateStaples(active);
              setOff([]);
            }}
          >
            {setAside.length > 1 ? `Effacer pour de bon les ${setAside.length} articles enlevés` : `Effacer « ${setAside[0].label} » pour de bon`}
          </button>
        )}
        <form
          className="vt-plan-add"
          onSubmit={(e) => {
            e.preventDefault();
            addStaple();
          }}
        >
          <label className="vt-field">
            <Plus aria-hidden="true" />
            <input type="text" enterKeyHint="done" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Article à ajouter au panier" placeholder="Yogourt grec, bananes, riz…" />
          </label>
          {!halalPreference && (
            <VtChip pressed={draftHalal} onClick={() => setDraftHalal((v) => !v)} title="Chercher seulement des offres halal pour cet article">
              Halal
            </VtChip>
          )}
          <button type="submit" className="vt-btn vt-primary" disabled={!draft.trim()}>
            Ajouter au panier
          </button>
        </form>
        <div className="vt-refine vt-plan-options">
          <div role="group" aria-label="Tes cartes de points">
            <p>Tes cartes de points</p>
            <div className="vt-chips">
              {LOYALTY_OPTIONS.map((o) => (
                <VtChip key={o.id} pressed={loyaltyCards.includes(o.id)} onClick={() => onToggleLoyaltyCard(o.id)} title={calmText(o.stores)}>
                  {o.label}
                </VtChip>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Halal">
            <p>Tout le panier</p>
            <div className="vt-chips">
              <VtChip pressed={halalPreference} onClick={onToggleHalalPreference} title="Viandes certifiées halal seulement ; le reste sans porc, alcool ni gélatine">
                Halal seulement
              </VtChip>
            </div>
          </div>
        </div>
      </VtSection>

      {(lines.length > 0 || noOffer.length > 0) && (
        <VtSection title="Le détail." sub={trip ? `${WAYS.find((w) => w.mode === trip.mode)?.title}, chez ${trip.stores.join(" et ")}.` : undefined}>
          <ul className="vt-ranking">
            {lines.map((line) => {
              const { offer } = line;
              const inList = offer !== null && isInList(offer.id);
              return (
                <PlanRow
                  key={line.result.staple.id}
                  line={line}
                  weightUnit={weightUnit}
                  loyalty={loyalty}
                  inList={inList}
                  onOpen={() => offer && onSelectItem(offer)}
                  onToggleList={() => {
                    if (!offer) return;
                    if (inList) onToggleList(offer);
                    else onAddToList(offer, { isPriceMatch: line.isPriceMatch && isPriceMatchEligible(offer, priceMatchStore) });
                  }}
                />
              );
            })}
            {noOffer.map((r) => (
              <li key={r.staple.id} className="vt-rank vt-plan-row vt-plan-none" style={sceneStyle(r.staple.label)}>
                <div className="vt-rank-open">
                  <span className="vt-row-photo">
                    <ProductPhoto item={{ name: r.staple.label, aisle: "Garde-manger", cutoutImageUrl: null }} />
                  </span>
                  <span className="vt-rank-text">
                    <b>{r.staple.label}</b>
                    <small>{calmText(adaptWeightTextInSentence(r.timingMessage, weightUnit))}</small>
                  </span>
                </div>
                <span className="vt-plan-noadd" />
              </li>
            ))}
          </ul>
          <div className="vt-plan-send">
            <div>
              {trip && (
                <p className="vt-plan-total">
                  Total <Price display={formatCAD(trip.estimatedTotal)} />
                </p>
              )}
              <p className="vt-compare-note">
                {[
                  matched > 0 ? `${plural(matched, "article")} à faire égaler chez ${priceMatchStore}, ${matched > 1 ? "marqués" : "marqué"} Imbattable.` : null,
                  reminders.length > 0 ? `${plural(reminders.length, "article")} sans offre, ${reminders.length > 1 ? "ajoutés" : "ajouté"} comme rappel${reminders.length > 1 ? "s" : ""}.` : null,
                  !nextWeekKnown && !plan.loading ? "Les circulaires de la semaine prochaine ne sont pas encore sorties pour ces articles." : null,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </p>
            </div>
            {allSent ? (
              <button type="button" className="vt-btn" onClick={onOpenList}>
                Voir ma liste
              </button>
            ) : (
              <button
                type="button"
                className="vt-btn vt-primary"
                disabled={plan.loading}
                onClick={() => {
                  onAddPlanToList(picks, reminders);
                  setSent(sendKey);
                }}
              >
                Mettre ce panier dans ma liste
              </button>
            )}
          </div>
        </VtSection>
      )}
    </div>
  );
}
