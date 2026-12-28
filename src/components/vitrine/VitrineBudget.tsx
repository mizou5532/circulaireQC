"use client";

/** Budget, style Vitrine : ce qu'il reste cette semaine, les dernières semaines, les épiceries et l'objectif. */
import { useState, type CSSProperties } from "react";
import { ShoppingBasket, Trash2 } from "lucide-react";
import { budgetTotals, budgetWeeks, niceCeiling, type BudgetWeek } from "@/lib/budget-weeks";
import { parseMoney } from "@/lib/list-trip";
import { formatCAD } from "@/lib/pricing";
import { computeListMetrics } from "@/lib/shopping-helpers";
import type { BudgetEntry, ShoppingListCollection } from "@/lib/types";
import { shortDay } from "@/lib/vitrine-format";
import { VtSection, VtSegment } from "./parts";
import { plural } from "./stores";
import { FinishSheet } from "./VitrineListSheets";
import "../../app/vitrine-list.css";
import "../../app/vitrine-budget.css";

const MIN_TARGET = 20;
const FIRST_TRIPS = 6;

export interface VitrineBudgetProps {
  weeklyBudgetTarget: number;
  budgetHistory: BudgetEntry[];
  lists: ShoppingListCollection[];
  activeListId: string;
  onChangeBudgetTarget: (target: number) => void;
  /** Montant payé (`null` : garder l'estimation) et liste gardée ou non. */
  onFinishTrip: (paid: number | null, keepItems: boolean) => void;
  onDeleteEntry: (id: string) => void;
  onOpenList: () => void;
}

export function VitrineBudget({
  weeklyBudgetTarget: target,
  budgetHistory,
  lists,
  activeListId,
  onChangeBudgetTarget,
  onFinishTrip,
  onDeleteEntry,
  onOpenList,
}: VitrineBudgetProps) {
  const [everyList, setEveryList] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [allTrips, setAllTrips] = useState(false);

  const weeks = budgetWeeks(budgetHistory);
  const totals = budgetTotals(budgetHistory);
  const spent = weeks[weeks.length - 1].total;
  const left = target - spent;

  const active = lists.find((l) => l.id === activeListId) ?? lists[0];
  const visible = lists.filter((l) => !l.hidden && l.items.length > 0);
  const several = visible.length > 1 || (visible.length === 1 && visible[0].id !== active?.id);
  const counted = everyList && several ? visible.flatMap((l) => l.items) : (active?.items ?? []);
  const basket = computeListMetrics(counted);
  const planned = basket.netTotal;
  const after = left - planned;

  const trips = [...budgetHistory].sort((a, b) => b.date.localeCompare(a.date));
  const shown = allTrips ? trips : trips.slice(0, FIRST_TRIPS);
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / Math.max(1, target)) * 100))}%`;

  return (
    <div className="vt-page vt-budget" data-testid="vitrine-budget">
      <div className="vt-title">
        <div>
          <h1>{left >= 0 ? `Il te reste ${formatCAD(left)} cette semaine.` : `Tu as dépassé de ${formatCAD(-left)} cette semaine.`}</h1>
          <p>
            {spent > 0 ? `Tu as dépensé ${formatCAD(spent)} sur ${formatCAD(target)}.` : `Ton objectif est de ${formatCAD(target)}. Rien de dépensé depuis lundi.`}
            {planned > 0 &&
              ` ${everyList && several ? "Tes listes en prévoient" : "Ta liste en prévoit"} ${formatCAD(planned)}${after >= 0 ? "." : `, donc ${formatCAD(-after)} de trop.`}`}
          </p>
        </div>
      </div>

      <div
        className={`vt-bud-bar ${left < 0 ? "vt-bud-over" : ""}`}
        role="img"
        aria-label={`${formatCAD(spent)} dépensés${planned > 0 ? ` et ${formatCAD(planned)} prévus` : ""} sur un objectif de ${formatCAD(target)}`}
      >
        {spent > 0 && <i style={{ width: pct(spent) }} />}
        {planned > 0 && left > 0 && <i className="vt-bud-planned" style={{ width: pct(Math.min(planned, left)) }} />}
      </div>
      {planned > 0 && left > 0 && (
        <p className="vt-bud-key">
          <span>
            <i /> Dépensé
          </span>
          <span>
            <i className="vt-bud-planned" /> Prévu
          </span>
        </p>
      )}

      <dl className="vt-bud-facts">
        <div>
          <dd>{totals.trips > 0 ? formatCAD(totals.saved) : "—"}</dd>
          <dt>{totals.trips > 0 ? `économisés en ${plural(totals.trips, "épicerie")}` : "économisés"}</dt>
        </div>
        <div>
          <dd>{totals.average !== null ? formatCAD(totals.average) : "—"}</dd>
          <dt>en moyenne par épicerie</dt>
        </div>
        <div>
          <dd>{totals.trips > 0 ? totals.matched : "—"}</dd>
          <dt>{totals.matched === 1 ? "prix égalé à la caisse" : "prix égalés à la caisse"}</dt>
        </div>
      </dl>

      {weeks.length > 1 && (
        <VtSection title="Semaine par semaine.">
          <WeekBars weeks={weeks} target={target} />
        </VtSection>
      )}

      {active && (
        <VtSection title={everyList && several ? "Tes listes." : "Ta liste."} sub={counted.length > 0 ? `${plural(counted.length, "article")}.` : undefined}>
          {several && (
            <VtSegment
              label="Listes à compter"
              value={everyList ? "all" : "one"}
              options={[
                { id: "one", label: active.name },
                { id: "all", label: "Toutes mes listes" },
              ]}
              onChange={(v) => setEveryList(v === "all")}
            />
          )}
          <div className="vt-bud-list">
            {counted.length > 0 ? (
              <dl>
                <div>
                  <dt>Total prévu</dt>
                  <dd>{formatCAD(planned)}</dd>
                </div>
                <div>
                  <dt>Rabais des circulaires</dt>
                  <dd>{formatCAD(basket.flyerSavings)}</dd>
                </div>
                {basket.couponSavings > 0 && (
                  <div>
                    <dt>Coupons</dt>
                    <dd>{formatCAD(basket.couponSavings)}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="vt-help">Elle est vide.</p>
            )}
            {active.items.length > 0 ? (
              <button type="button" className="vt-btn vt-primary" onClick={() => setFinishing(true)}>
                <ShoppingBasket aria-hidden="true" />
                Terminer l’épicerie
              </button>
            ) : (
              <button type="button" className="vt-btn vt-primary" onClick={onOpenList}>
                Ouvrir ma liste
              </button>
            )}
          </div>
        </VtSection>
      )}

      <VtSection title="Tes épiceries.">
        {trips.length === 0 ? (
          <p className="vt-help">Quand tu termines une épicerie dans Ma liste, elle s’ajoute ici avec ce que tu as payé.</p>
        ) : (
          <ul className="vt-trips">
            {shown.map((e) => (
              <li key={e.id}>
                <div>
                  <b>{e.label}</b>
                  <small>
                    {[shortDay(e.date), plural(e.itemCount, "article"), e.priceMatchCount > 0 ? `${e.priceMatchCount} prix égalé${e.priceMatchCount > 1 ? "s" : ""}` : null]
                      .filter(Boolean)
                      .join(", ")}
                    {e.totalSavings > 0 && <span className="vt-trips-saved">, {formatCAD(e.totalSavings)} économisés</span>}
                  </small>
                </div>
                <div className="vt-trips-sum">
                  <span className="vt-price">{formatCAD(e.totalSpent)}</span>
                  {e.totalSavings > 0 && <small className="vt-low">{formatCAD(e.totalSavings)} économisés</small>}
                </div>
                <button type="button" className="vt-round" onClick={() => onDeleteEntry(e.id)} aria-label={`Retirer « ${e.label} » du ${shortDay(e.date)}`}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {trips.length > FIRST_TRIPS && (
          <button type="button" className="vt-btn" aria-expanded={allTrips} onClick={() => setAllTrips(!allTrips)}>
            {allTrips ? "Montrer moins" : `Voir les ${trips.length - FIRST_TRIPS} autres`}
          </button>
        )}
      </VtSection>

      <VtSection title="Ton objectif." sub="Ce que tu veux dépenser par semaine.">
        <TargetSetting target={target} onChange={onChangeBudgetTarget} />
      </VtSection>

      {finishing && active && (
        <FinishSheet
          items={active.items}
          onFinish={(paid, keepItems) => {
            setFinishing(false);
            onFinishTrip(paid, keepItems);
          }}
          onClose={() => setFinishing(false)}
        />
      )}
    </div>
  );
}

/** Une barre par semaine ; la dernière est celle en cours. Le détail se lit au-dessus. */
function WeekBars({ weeks, target }: { weeks: BudgetWeek[]; target: number }) {
  const last = weeks.length - 1;
  const [picked, setPicked] = useState<number | null>(null);
  const at = picked ?? last;
  const week = weeks[at];
  const top = niceCeiling(Math.max(target, ...weeks.map((w) => w.total)));
  /** « lun. 21 déc. » donne le jour et le mois. */
  const dayOf = (w: BudgetWeek) => shortDay(w.start).split(/\s/).slice(1);
  const name = (w: BudgetWeek, i: number) => (i === last ? "Cette semaine" : `Semaine du ${dayOf(w).join("\u00a0")}`);
  const detail = (w: BudgetWeek) =>
    w.trips === 0
      ? "aucune épicerie"
      : [plural(w.trips, "épicerie"), w.total > target ? `${formatCAD(w.total - target)} de trop` : null, w.savings > 0 ? `${formatCAD(w.savings)} économisés` : null].filter(Boolean).join(", ");
  return (
    <figure className="vt-weeks">
      <figcaption className="vt-chart-read" aria-live="polite">
        <b>{formatCAD(week.total)}</b>
        <span>
          {name(week, at)}, {detail(week)}
        </span>
      </figcaption>
      <p className="vt-weeks-target">Objectif de {formatCAD(target)}</p>
      <div className="vt-weeks-plot" style={{ "--vt-target": target / top } as CSSProperties} onPointerLeave={() => setPicked(null)}>
        {weeks.map((w, i) => (
          <button
            key={w.start}
            type="button"
            className={i === at ? "vt-on" : ""}
            aria-label={`${name(w, i)} : ${formatCAD(w.total)}, ${detail(w)}`}
            onPointerEnter={() => setPicked(i)}
            onFocus={() => setPicked(i)}
            onBlur={() => setPicked(null)}
            onClick={() => setPicked(i)}
          >
            <span>
              {w.total > 0 && <em>{Math.round(w.total)}&nbsp;$</em>}
              <i style={{ height: `${(w.total / top) * 100}%` }} />
            </span>
            <small>
              {dayOf(w)[0]} <span>{dayOf(w)[1]}</span>
            </small>
          </button>
        ))}
      </div>
    </figure>
  );
}

function TargetSetting({ target, onChange }: { target: number; onChange: (target: number) => void }) {
  // Ce qu'on est en train d'écrire ou de glisser ; `null` : l'objectif enregistré.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(target);
  const typed = parseMoney(text);
  const max = Math.max(500, Math.ceil(target / 100) * 100);
  const value = Math.min(max, Math.max(MIN_TARGET, typed ?? target));
  const commit = () => {
    const next = typed === null ? target : Math.max(MIN_TARGET, Math.round(typed));
    setDraft(null);
    if (next !== target) onChange(next);
  };
  return (
    <form
      className="vt-target"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <label className="vt-paid">
        <span className="sr-only">Budget par semaine</span>
        <span>
          <input type="text" inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />$
        </span>
      </label>
      <input
        type="range"
        className="vt-range"
        aria-label="Budget par semaine"
        aria-valuetext={formatCAD(value)}
        min={MIN_TARGET}
        max={max}
        step={5}
        value={value}
        style={{ "--vt-at": `${((value - MIN_TARGET) / (max - MIN_TARGET)) * 100}%` } as CSSProperties}
        onChange={(e) => setDraft(e.target.value)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </form>
  );
}
