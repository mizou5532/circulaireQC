/**
 * Semaine d'observation d'un prix (« 2026-W49 »), calculée à partir de la date de début de l'offre.
 * Une seule définition partagée : la base (SQLite ou Supabase) et le moteur des Aubaines doivent
 * comparer exactement les mêmes clés (audit déc. 2026 §3.1 : l'historique d'un produit ne compte
 * que les semaines ANTÉRIEURES à son offre, pour que la navigation de la semaine ne change rien).
 */
export function getIsoWeekKey(dateStr?: string | null): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getUTCFullYear();
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const days = Math.floor((safe.getTime() - startOfYear.getTime()) / 86400000);
  const week = Math.ceil((days + startOfYear.getUTCDay() + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/**
 * Minuit (heure de Montréal) du jour de `now`, en ISO. Sert de date limite à l'historique des
 * Aubaines : un prix enregistré aujourd'hui (par la navigation des visiteurs) ne compte qu'à partir
 * de demain. Toute la journée, le même circulaire donne donc exactement les mêmes « records ».
 */
export function startOfMontrealDayIso(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const wallClock = (instant: number) => {
    const parts = fmt.formatToParts(new Date(instant));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
    return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
  };
  // Décalage de Montréal par rapport à l'UTC à un instant donné (ex. -5 h l'hiver, -4 h l'été).
  const offsetAt = (instant: number) => {
    const w = wallClock(instant);
    return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(instant / 1000) * 1000;
  };
  const today = wallClock(now.getTime());
  const midnightAsUtc = Date.UTC(today.y, today.m - 1, today.d);
  // Le décalage est mesuré à minuit même (et non maintenant) : juste les jours de changement d'heure.
  const guess = midnightAsUtc - offsetAt(now.getTime());
  return new Date(midnightAsUtc - offsetAt(guess)).toISOString();
}
