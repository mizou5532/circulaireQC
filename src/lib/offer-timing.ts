import { normalizeSearchText } from "./pricing";
import type {
  FlyerSummary,
  OfferTemporalStatus,
  OfferTimingFilter,
} from "./types";

const QC_TIMEZONE = "America/Toronto";

export interface QuebecCalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 = Sun, 1 = Mon ... 6 = Sat
  dayNum: number; // UTC days since epoch for exact integer day math
  key: string; // YYYY-MM-DD
}

const WEEKDAY_SHORT_FR = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const WEEKDAY_FULL_FR = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
];
const MONTH_SHORT_FR = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juill.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
];

const MONTH_TOKEN_MAP: Record<string, number> = {
  jan: 1,
  janv: 1,
  janvier: 1,
  january: 1,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  feb: 2,
  february: 2,
  mar: 3,
  mars: 3,
  march: 3,
  avr: 4,
  avril: 4,
  apr: 4,
  april: 4,
  mai: 5,
  may: 5,
  juin: 6,
  jun: 6,
  june: 6,
  juil: 7,
  juill: 7,
  juillet: 7,
  jul: 7,
  july: 7,
  aou: 8,
  aout: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  septembre: 9,
  september: 9,
  oct: 10,
  octobre: 10,
  october: 10,
  nov: 11,
  novembre: 11,
  november: 11,
  dec: 12,
  decembre: 12,
  december: 12,
};

const WEEKDAY_TOKEN_MAP: Record<string, number> = {
  dim: 0,
  dimanche: 0,
  sun: 0,
  sunday: 0,
  lun: 1,
  lundi: 1,
  mon: 1,
  monday: 1,
  mar: 2,
  mardi: 2,
  tue: 2,
  tues: 2,
  tuesday: 2,
  mer: 3,
  mercredi: 3,
  wed: 3,
  wednesday: 3,
  jeu: 4,
  jeudi: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  ven: 5,
  vendredi: 5,
  fri: 5,
  friday: 5,
  sam: 6,
  samedi: 6,
  sat: 6,
  saturday: 6,
};

function makeDayNum(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

function fromDayNum(dayNum: number): QuebecCalendarDate {
  const d = new Date(dayNum * 86400000);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const dayOfWeek = d.getUTCDay();
  const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dayOfWeek, dayNum, key };
}

/**
 * Converts a Date or ISO timestamp into an exact Quebec (`America/Toronto`) calendar date.
 * Handles date-only ISO strings (`2026-12-03`) directly without UTC off-by-one drift.
 */
export function toQuebecCalendarDate(input: Date | string | number | null | undefined): QuebecCalendarDate | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return null;
    // Date-only ISO string (e.g. "2026-12-03") -> keep exact local calendar date
    const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      const y = Number.parseInt(dateOnly[1], 10);
      const m = Number.parseInt(dateOnly[2], 10);
      const d = Number.parseInt(dateOnly[3], 10);
      return fromDayNum(makeDayNum(y, m, d));
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return toQuebecCalendarDate(parsed);
  }

  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;

  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: QC_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y = Number.parseInt(parts.find((p) => p.type === "year")?.value ?? "", 10);
    const m = Number.parseInt(parts.find((p) => p.type === "month")?.value ?? "", 10);
    const day = Number.parseInt(parts.find((p) => p.type === "day")?.value ?? "", 10);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(day)) {
      return fromDayNum(makeDayNum(y, m, day));
    }
  } catch {
    // Fallback if Intl timezone data unavailable
  }

  return fromDayNum(makeDayNum(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
}

export function formatShortFrCalendarDate(d: QuebecCalendarDate): string {
  return `${d.day} ${MONTH_SHORT_FR[d.month - 1] ?? ""}`.trim();
}

export function formatShortFrDateRange(
  validFrom: string | null | undefined,
  validTo: string | null | undefined
): string {
  const vf = toQuebecCalendarDate(validFrom);
  const vt = toQuebecCalendarDate(validTo);
  if (!vf && !vt) return "";
  if (vf && vt) {
    if (vf.dayNum === vt.dayNum) return formatShortFrCalendarDate(vf);
    return `${formatShortFrCalendarDate(vf)} – ${formatShortFrCalendarDate(vt)}`;
  }
  return formatShortFrCalendarDate((vf ?? vt)!);
}

export interface OfferTimingInput {
  validFrom?: string | null;
  validTo?: string | null;
  name?: string | null;
  saleStory?: string | null;
  description?: string | null;
  prePriceText?: string | null;
  postPriceText?: string | null;
  merchant?: string | null;
}

export interface OfferTimingInfo {
  status: OfferTemporalStatus;
  /** True when the offer is active today (status === "active" || status === "ending_soon") */
  isActiveNow: boolean;
  /** True when the offer starts in the future (next week or upcoming specific weekday) */
  isUpcoming: boolean;
  /** True when the offer (or its limited-day sub-window) has already ended */
  isExpired: boolean;
  /** True for weekend-only / 1-day / 2-3 day specials */
  isLimitedDays: boolean;
  /** Human-readable restriction, e.g. "Sam.–dim. seulement", "Samedi seulement", "3 jours seulement" */
  limitedDaysLabel: string | null;
  /** Compact UI badge, e.g. "🟢 En cours · 4 j", "🟠 Dernier jour !", "⚡ Sam.–dim. seulement", "🟣 Dès jeu.", "⛔ Terminé (sam.–dim.)" */
  shortBadge: string;
  /** Detailed tooltip / sublabel explaining validity dates */
  detailLabel: string;
  tone: "emerald" | "amber" | "purple" | "red" | "slate";
  daysRemaining: number | null;
  daysUntilStart: number | null;
  effectiveValidFrom: string | null;
  effectiveValidTo: string | null;
}

interface ParsedSubWindow {
  startDayNum: number;
  endDayNum: number;
  label: string;
}

/**
 * Finds all matching weekday dayNums inside `[windowStart, windowEnd]`.
 */
function findWeekdaysInWindow(
  allowedWeekdays: number[],
  windowStart: number,
  windowEnd: number
): number[] {
  const allowed = new Set(allowedWeekdays);
  const hits: number[] = [];
  const safeEnd = Math.min(windowEnd, windowStart + 35);
  for (let dn = windowStart; dn <= safeEnd; dn++) {
    const dow = fromDayNum(dn).dayOfWeek;
    if (allowed.has(dow)) hits.push(dn);
  }
  return hits;
}

function expandWeekdayRange(startDow: number, endDow: number): number[] {
  const out: number[] = [startDow];
  let cur = startDow;
  for (let step = 0; step < 6 && cur !== endDow; step++) {
    cur = (cur + 1) % 7;
    out.push(cur);
  }
  return out;
}

/**
 * Detects limited-day promotion windows hidden inside item text (e.g. Pharmaprix "Samedi et dimanche
 * seulement" / "2 jours seulement", Super C "Jeudi seulement", IGA "Vendredi au dimanche",
 * "Du 5 au 7 déc. seulement") and resolves exact start/end dayNums inside the circular's week.
 */
function detectLimitedDaySubWindow(
  input: OfferTimingInput,
  baseFrom: QuebecCalendarDate | null,
  baseTo: QuebecCalendarDate | null,
  today: QuebecCalendarDate
): ParsedSubWindow | null {
  const rawText = [
    input.saleStory,
    input.description,
    input.prePriceText,
    input.postPriceText,
    input.name,
  ]
    .filter(Boolean)
    .join(" ");

  if (!rawText.trim()) return null;
  const norm = normalizeSearchText(rawText);

  // Anchor search range: circular's [baseFrom, baseTo] when available, else a 7-day window around today
  const winStart = baseFrom?.dayNum ?? today.dayNum - 3;
  const winEnd = baseTo?.dayNum ?? winStart + 6;
  const refYear = (baseFrom ?? today).year;
  const refMonth = (baseFrom ?? today).month;

  // 1. Explicit date range in text: "du 5 au 7 dec" / "5 au 7 decembre" / "5 et 6 dec"
  const monthRegexPart = Object.keys(MONTH_TOKEN_MAP).join("|");
  const explicitRange = norm.match(
    new RegExp(
      `\\b(?:du|valide du|valid|from)?\\s*(\\d{1,2})\\s*(?:au|a|-|–|et|&|to)\\s*(\\d{1,2})\\s*(${monthRegexPart})\\.?\\b`
    )
  );
  if (explicitRange) {
    const d1 = Number.parseInt(explicitRange[1], 10);
    const d2 = Number.parseInt(explicitRange[2], 10);
    const m = MONTH_TOKEN_MAP[explicitRange[3]];
    if (m && d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 31) {
      let y1 = refYear;
      if (refMonth === 12 && m === 1) y1 = refYear + 1;
      if (refMonth === 1 && m === 12) y1 = refYear - 1;
      const start = makeDayNum(y1, m, d1);
      const end = makeDayNum(y1, m, d2);
      if (end >= start && end - start <= 4) {
        const sCal = fromDayNum(start);
        const eCal = fromDayNum(end);
        return {
          startDayNum: start,
          endDayNum: end,
          label:
            start === end
              ? `${formatShortFrCalendarDate(sCal)} seulement`
              : `${sCal.day}–${formatShortFrCalendarDate(eCal)} seulement`,
        };
      }
    }
  }

  // 2. Explicit single date in text: "le 6 decembre seulement" / "valide le 5 dec."
  const explicitSingle = norm.match(
    new RegExp(
      `\\b(?:valide\\s+)?(?:le\\s+)?(\\d{1,2})\\s*(${monthRegexPart})\\.?\\s*(?:seulement|uniquement|only)\\b`
    )
  );
  if (explicitSingle) {
    const d1 = Number.parseInt(explicitSingle[1], 10);
    const m = MONTH_TOKEN_MAP[explicitSingle[2]];
    if (m && d1 >= 1 && d1 <= 31) {
      let y1 = refYear;
      if (refMonth === 12 && m === 1) y1 = refYear + 1;
      if (refMonth === 1 && m === 12) y1 = refYear - 1;
      const dn = makeDayNum(y1, m, d1);
      return {
        startDayNum: dn,
        endDayNum: dn,
        label: `${formatShortFrCalendarDate(fromDayNum(dn))} seulement`,
      };
    }
  }

  // 3. Weekend only: "samedi et dimanche", "sam. et dim.", "fin de semaine seulement", "weekend only", "sat & sun"
  if (
    /\b(?:samedi\s*(?:et|&|\/|-|au)\s*dimanche|sam\.?\s*(?:et|&|\/|-|au)\s*dim\.?|fin de semaine\s*(?:seulement|uniquement)|special\s+fin\s+de\s+semaine|week[\s-]?end\s*(?:seulement|only|special)|sat(?:urday)?\.?\s*(?:and|&|\/|-)\s*sun(?:day)?\.?)\b/.test(
      norm
    )
  ) {
    const hits = findWeekdaysInWindow([6, 0], winStart, winEnd);
    if (hits.length > 0) {
      return {
        startDayNum: hits[0],
        endDayNum: hits[hits.length - 1],
        label: "Sam.–dim. seulement",
      };
    }
  }

  // 4. Weekday range: "vendredi au dimanche", "ven. au dim.", "jeudi au samedi", "jeudi et vendredi"
  const wdKeys = Object.keys(WEEKDAY_TOKEN_MAP).join("|");
  const wdRange = norm.match(
    new RegExp(
      `\\b(${wdKeys})\\.?\\s*(?:au|a|et|&|-|–|to)\\s*(${wdKeys})\\.?(?:\\s*(?:seulement|uniquement|only))?\\b`
    )
  );
  if (wdRange) {
    const dStart = WEEKDAY_TOKEN_MAP[wdRange[1]];
    const dEnd = WEEKDAY_TOKEN_MAP[wdRange[2]];
    if (dStart !== undefined && dEnd !== undefined && dStart !== dEnd) {
      const span = expandWeekdayRange(dStart, dEnd);
      if (span.length >= 2 && span.length <= 4) {
        const hits = findWeekdaysInWindow(span, winStart, winEnd);
        if (hits.length > 0) {
          const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
          return {
            startDayNum: hits[0],
            endDayNum: hits[hits.length - 1],
            label: `${cap(WEEKDAY_SHORT_FR[dStart])}–${WEEKDAY_SHORT_FR[dEnd]} seulement`,
          };
        }
      }
    }
  }

  // 5. Single specific weekday: "jeudi seulement", "vendredi seulement", "samedi seulement", "saturday only"
  const singleWd = norm.match(
    new RegExp(`\\b(${wdKeys})\\.?\\s+(?:seulement|uniquement|only)\\b`)
  );
  if (singleWd) {
    const dow = WEEKDAY_TOKEN_MAP[singleWd[1]];
    if (dow !== undefined) {
      const hits = findWeekdaysInWindow([dow], winStart, winEnd);
      if (hits.length > 0) {
        const full = WEEKDAY_FULL_FR[dow];
        const cap = full.charAt(0).toUpperCase() + full.slice(1);
        return {
          startDayNum: hits[0],
          endDayNum: hits[0],
          label: `${cap} seulement`,
        };
      }
    }
  }

  // 6. Explicit "N jours seulement" / "N-day sale" (1..3 days) starting at baseFrom (classic Pharmaprix 2-day Sat-Sun!)
  const nDaysMatch = norm.match(
    /\b([1-3])\s*(?:jours?\s*(?:seulement|uniquement)|days?\s*(?:only|sale))\b/
  );
  if (nDaysMatch && baseFrom) {
    const count = Number.parseInt(nDaysMatch[1], 10);
    const start = baseFrom.dayNum;
    const end = Math.min(winEnd, start + count - 1);
    const sDow = fromDayNum(start).dayOfWeek;
    const eDow = fromDayNum(end).dayOfWeek;
    const label =
      count === 2 && sDow === 6 && eDow === 0
        ? "Sam.–dim. seulement"
        : count === 1
          ? `${WEEKDAY_FULL_FR[sDow].charAt(0).toUpperCase() + WEEKDAY_FULL_FR[sDow].slice(1)} seulement`
          : `${count} jours seulement`;
    return {
      startDayNum: start,
      endDayNum: end,
      label,
    };
  }

  return null;
}

/**
 * Resolves the exact Quebec validity state of a flyer item or shopping list item,
 * taking into account both its `validFrom`/`validTo` dates AND limited-day specials
 * (weekend-only, single-day, 2-3 day sales at Pharmaprix, Super C, Maxi, IGA, etc.).
 */
export function resolveOfferTiming(
  input: OfferTimingInput,
  nowInput: Date | string | number = new Date()
): OfferTimingInfo {
  const today = toQuebecCalendarDate(nowInput) ?? toQuebecCalendarDate(new Date())!;
  const baseFrom = toQuebecCalendarDate(input.validFrom);
  const baseTo = toQuebecCalendarDate(input.validTo);

  const subWindow = detectLimitedDaySubWindow(input, baseFrom, baseTo, today);

  let effStart = baseFrom?.dayNum ?? null;
  let effEnd = baseTo?.dayNum ?? null;
  let limitedDaysLabel: string | null = null;
  let isLimitedDays = false;

  if (subWindow) {
    effStart = subWindow.startDayNum;
    effEnd = subWindow.endDayNum;
    limitedDaysLabel = subWindow.label;
    isLimitedDays = true;
  } else if (effStart !== null && effEnd !== null && effEnd >= effStart) {
    const durationDays = effEnd - effStart + 1;
    if (durationDays <= 3) {
      isLimitedDays = true;
      const sCal = fromDayNum(effStart);
      const eCal = fromDayNum(effEnd);
      if (durationDays === 1) {
        const wd = WEEKDAY_FULL_FR[sCal.dayOfWeek];
        limitedDaysLabel = `${wd.charAt(0).toUpperCase() + wd.slice(1)} seulement`;
      } else if (durationDays === 2 && sCal.dayOfWeek === 6 && eCal.dayOfWeek === 0) {
        limitedDaysLabel = "Sam.–dim. seulement";
      } else {
        const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
        limitedDaysLabel = `${cap(WEEKDAY_SHORT_FR[sCal.dayOfWeek])}–${WEEKDAY_SHORT_FR[eCal.dayOfWeek]} (${durationDays} j)`;
      }
    }
  }

  // No dates at all -> assume active
  if (effStart === null && effEnd === null) {
    return {
      status: "active",
      isActiveNow: true,
      isUpcoming: false,
      isExpired: false,
      isLimitedDays: false,
      limitedDaysLabel: null,
      shortBadge: "En cours",
      detailLabel: "Dates non précisées — vérifier le circulaire",
      tone: "slate",
      daysRemaining: null,
      daysUntilStart: null,
      effectiveValidFrom: null,
      effectiveValidTo: null,
    };
  }

  const effFromCal = effStart !== null ? fromDayNum(effStart) : null;
  const effToCal = effEnd !== null ? fromDayNum(effEnd) : null;
  const rangeStr =
    effFromCal && effToCal
      ? effFromCal.dayNum === effToCal.dayNum
        ? formatShortFrCalendarDate(effFromCal)
        : `${formatShortFrCalendarDate(effFromCal)} – ${formatShortFrCalendarDate(effToCal)}`
      : effToCal
        ? `jusqu'au ${formatShortFrCalendarDate(effToCal)}`
        : effFromCal
          ? `dès le ${formatShortFrCalendarDate(effFromCal)}`
          : "";

  // 1. EXPIRED (today is strictly after effEnd)
  if (effEnd !== null && today.dayNum > effEnd) {
    const shortEnded = limitedDaysLabel
      ? `⛔ Terminé (${limitedDaysLabel.replace(/\s*seulement$/i, "").toLowerCase()})`
      : "⛔ Offre expirée";
    return {
      status: "expired",
      isActiveNow: false,
      isUpcoming: false,
      isExpired: true,
      isLimitedDays,
      limitedDaysLabel,
      shortBadge: shortEnded,
      detailLabel: limitedDaysLabel
        ? `${limitedDaysLabel} (${rangeStr}) — cette offre est terminée`
        : `Offre terminée (${rangeStr})`,
      tone: "red",
      daysRemaining: effEnd - today.dayNum,
      daysUntilStart: null,
      effectiveValidFrom: effFromCal?.key ?? null,
      effectiveValidTo: effToCal?.key ?? null,
    };
  }

  // 2. UPCOMING (today is strictly before effStart)
  if (effStart !== null && today.dayNum < effStart) {
    const daysUntil = effStart - today.dayNum;
    const startCal = fromDayNum(effStart);
    const wdShort = WEEKDAY_SHORT_FR[startCal.dayOfWeek];
    let shortBadge: string;
    if (isLimitedDays && limitedDaysLabel) {
      shortBadge =
        daysUntil === 1
          ? `⚡ Demain (${limitedDaysLabel.replace(/\s*seulement$/i, "")})`
          : `📅 ${limitedDaysLabel}`;
    } else if (daysUntil === 1) {
      shortBadge = `🟣 Dès demain (${wdShort})`;
    } else {
      shortBadge = `🟣 Dès ${wdShort} (${daysUntil} j)`;
    }

    return {
      status: "upcoming",
      isActiveNow: false,
      isUpcoming: true,
      isExpired: false,
      isLimitedDays,
      limitedDaysLabel,
      shortBadge,
      detailLabel: isLimitedDays
        ? `Offre courte : ${limitedDaysLabel} (${rangeStr}) · débute dans ${daysUntil} j`
        : `Semaine prochaine : valide ${rangeStr} (débute dans ${daysUntil} j)`,
      tone: "purple",
      daysRemaining: null,
      daysUntilStart: daysUntil,
      effectiveValidFrom: effFromCal?.key ?? null,
      effectiveValidTo: effToCal?.key ?? null,
    };
  }

  // 3. ACTIVE NOW (ending today / tomorrow -> ending_soon, else active)
  const daysRem = effEnd !== null ? effEnd - today.dayNum : null;
  const endWdShort = effToCal ? WEEKDAY_SHORT_FR[effToCal.dayOfWeek] : "";

  if (daysRem !== null && daysRem <= 1) {
    const shortBadge =
      daysRem === 0
        ? isLimitedDays
          ? "⚡ Aujourd'hui seulement !"
          : "🟠 Dernier jour !"
        : isLimitedDays && limitedDaysLabel
          ? `⚡ ${limitedDaysLabel}`
          : `🟠 Finit demain (${endWdShort})`;

    return {
      status: "ending_soon",
      isActiveNow: true,
      isUpcoming: false,
      isExpired: false,
      isLimitedDays,
      limitedDaysLabel,
      shortBadge,
      detailLabel:
        daysRem === 0
          ? `Valide aujourd'hui seulement — se termine ce soir (${rangeStr})`
          : `Se termine demain (${endWdShort} ${effToCal ? formatShortFrCalendarDate(effToCal) : ""})`,
      tone: "amber",
      daysRemaining: daysRem,
      daysUntilStart: 0,
      effectiveValidFrom: effFromCal?.key ?? null,
      effectiveValidTo: effToCal?.key ?? null,
    };
  }

  const shortBadge =
    isLimitedDays && limitedDaysLabel
      ? `⚡ ${limitedDaysLabel}`
      : daysRem !== null
        ? `🟢 En cours · ${daysRem + 1} j`
        : "🟢 En cours";

  return {
    status: "active",
    isActiveNow: true,
    isUpcoming: false,
    isExpired: false,
    isLimitedDays,
    limitedDaysLabel,
    shortBadge,
    detailLabel: isLimitedDays
      ? `${limitedDaysLabel} (${rangeStr})`
      : `En cours · valide ${rangeStr} (finit ${endWdShort})`,
    tone: isLimitedDays ? "amber" : "emerald",
    daysRemaining: daysRem,
    daysUntilStart: 0,
    effectiveValidFrom: effFromCal?.key ?? null,
    effectiveValidTo: effToCal?.key ?? null,
  };
}

/**
 * Checks if an offer matches a global timing filter:
 * - `"active"` : active now (active + ending_soon), NEVER expired, NEVER upcoming!
 * - `"upcoming"` : upcoming next week or upcoming limited-day specials, NEVER expired!
 * - `"all"` : active + upcoming (still hides expired unless `includeExpired` is true).
 */
export function matchesOfferTimingFilter(
  timing: OfferTimingInfo,
  filter: OfferTimingFilter,
  includeExpired = false
): boolean {
  if (timing.isExpired) return includeExpired;
  if (filter === "active") return timing.isActiveNow;
  if (filter === "upcoming") return timing.isUpcoming;
  return true;
}

export type FlyerScheduleKind =
  | "regular_weekly"
  | "next_week_weekly"
  | "flash_short"
  | "seasonal_catalog";

export interface FlyerScheduleInfo {
  kind: FlyerScheduleKind;
  kindLabel: string;
  kindExplanation: string;
  temporalStatus: OfferTemporalStatus;
  timingBadge: string;
  dateRangeFr: string;
  durationDays: number;
  sortRank: number;
  isActiveNow: boolean;
  isUpcoming: boolean;
  isExpired: boolean;
}

/**
 * Classifies a circular so users immediately see whether it is:
 * 1. The regular active weekly flyer (`⭐ Circulaire régulier`)
 * 2. Next week's preview flyer (`🔮 Semaine prochaine`)
 * 3. A short flash/weekend flyer (`⚡ Offre éclair`)
 * 4. A longer thematic / seasonal catalog (`📖 Cahier spécial`)
 */
export function classifyFlyerSchedule(
  flyer: Pick<FlyerSummary, "name" | "validFrom" | "validTo" | "status">,
  nowInput: Date | string | number = new Date()
): FlyerScheduleInfo {
  const timing = resolveOfferTiming(
    { validFrom: flyer.validFrom, validTo: flyer.validTo },
    nowInput
  );
  const vf = toQuebecCalendarDate(flyer.validFrom);
  const vt = toQuebecCalendarDate(flyer.validTo);
  const durationDays =
    vf && vt && vt.dayNum >= vf.dayNum ? vt.dayNum - vf.dayNum + 1 : 7;
  const lowName = normalizeSearchText(flyer.name);
  const isThematic =
    durationDays >= 11 ||
    /\b(dessert|fete|fetes|recevoir|noel|holiday|insider|saison|catalogue|beaute|jardin|bbq|rentree|halloween|paques|guide|magazine|cahier|aubaines entrepot)\b/.test(
      lowName
    );

  let kind: FlyerScheduleKind;
  let kindLabel: string;
  let kindExplanation: string;
  let sortRank: number;

  if (timing.isUpcoming || flyer.status === "preview") {
    if (isThematic) {
      kind = "seasonal_catalog";
      kindLabel = `📖 Cahier à venir (${durationDays} j)`;
      kindExplanation = "Catalogue spécial / thématique qui débute bientôt.";
      sortRank = 4;
    } else if (durationDays <= 4) {
      kind = "flash_short";
      kindLabel = `⚡ Offre éclair à venir (${durationDays} j)`;
      kindExplanation = "Spécial court ou fin de semaine à venir.";
      sortRank = 3;
    } else {
      kind = "next_week_weekly";
      kindLabel = "🔮 Circulaire semaine prochaine";
      kindExplanation = `Avant-première hebdomadaire (${durationDays} j) — prépare ta liste d'avance !`;
      sortRank = 2;
    }
  } else if (durationDays <= 4) {
    kind = "flash_short";
    kindLabel = `⚡ Offre éclair (${durationDays} j)`;
    kindExplanation = "Spécial court ou fin de semaine à durée limitée.";
    sortRank = 1;
  } else if (isThematic) {
    kind = "seasonal_catalog";
    kindLabel = `📖 Cahier spécial (${durationDays} j)`;
    kindExplanation = "Catalogue thématique ou saisonnier valide plus longtemps que la circulaire hebdo.";
    sortRank = 3;
  } else {
    kind = "regular_weekly";
    kindLabel = "⭐ Circulaire régulière";
    kindExplanation = `Circulaire hebdomadaire principale en vigueur cette semaine (${durationDays} j).`;
    sortRank = 0;
  }

  // Expired flyers always sink to the bottom
  if (timing.isExpired) sortRank = 9;

  return {
    kind,
    kindLabel,
    kindExplanation,
    temporalStatus: timing.status,
    timingBadge: timing.shortBadge,
    dateRangeFr: formatShortFrDateRange(flyer.validFrom, flyer.validTo),
    durationDays,
    sortRank,
    isActiveNow: timing.isActiveNow,
    isUpcoming: timing.isUpcoming,
    isExpired: timing.isExpired,
  };
}

/**
 * Audit 11 déc. 2026 (C2) : version courte du badge posé sur la photo du circulaire
 * (« ⚡ Sam.–dim. seulement » → « ⚡ Sam.–dim. ») pour cacher moins l'image.
 * Le texte complet reste dans la fiche du produit.
 */
export function compactTimingBadge(badge: string | null | undefined): string | null {
  if (!badge) return null;
  const short = badge.replace(/\s*seulement\s*!?$/i, "").trim();
  return short || badge;
}
