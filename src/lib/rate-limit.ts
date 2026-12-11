/**
 * Audit 11 déc. (B2) : petit frein contre les essais de codes au hasard.
 * Compte les échecs par adresse dans la mémoire du serveur (par instance), sur une fenêtre de 15 min.
 * Ce n'est pas un mur parfait, mais ça rend un essai massif beaucoup plus lent.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 30;
const MAX_KEYS = 5000;

const buckets = new Map<string, number[]>();

function prune(list: number[], now: number): number[] {
  return list.filter((t) => now - t < WINDOW_MS);
}

export function clientKeyFromRequest(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for") ?? "";
  const first = fwd.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "inconnu";
}

export function recordFailure(scope: string, who: string, now = Date.now()): void {
  const key = `${scope}:${who}`;
  const list = prune(buckets.get(key) ?? [], now);
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > MAX_KEYS) {
    const oldest = buckets.keys().next().value;
    if (oldest) buckets.delete(oldest);
  }
}

export function isRateLimited(scope: string, who: string, now = Date.now()): boolean {
  const key = `${scope}:${who}`;
  const list = buckets.get(key);
  if (!list) return false;
  const fresh = prune(list, now);
  if (fresh.length === 0) {
    buckets.delete(key);
    return false;
  }
  buckets.set(key, fresh);
  return fresh.length >= MAX_FAILURES;
}

/** Pour les tests. */
export function resetRateLimits(): void {
  buckets.clear();
}
