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
