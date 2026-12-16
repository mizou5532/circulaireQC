/**
 * Audit 11 déc. (B2) : petit frein contre les essais de codes au hasard.
 * Compte les échecs par adresse dans la mémoire du serveur (par instance), sur une fenêtre de 15 min.
 * Ce n'est pas un mur parfait, mais ça rend un essai massif beaucoup plus lent.
 *
 * Audit 16 déc. (4.A4) :
 *  - La clé client ne prend PLUS le premier élément de `x-forwarded-for` (falsifiable par le
 *    client : il peut prétendre être n'importe quelle IP). On utilise le DERNIER élément de la
 *    chaîne — celui ajouté par le dernier proxy de confiance (la plateforme) — ou l'en-tête
 *    plateforme `x-vercel-forwarded-for` quand il est présent.
 *  - Ajout d'un compteur de TENTATIVES (pas seulement d'échecs) réutilisable par les routes
 *    coûteuses (5.A3 : sync-flyers, barcode, product-image, image-proxy) et d'un blocage par
 *    code ciblé pour /api/profile (le « who » peut être le code de synchro attaqué).
 * Limite honnête : compteurs en mémoire d'instance — sur un hébergement serverless
 * multi-instances, le plafond réel est multiplié par le nombre d'instances. Un stockage
 * partagé (Redis/Upstash) reste la solution complète ; ce mécanisme reste un frein utile.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 30;
const MAX_KEYS = 5000;

const buckets = new Map<string, number[]>();
const attemptBuckets = new Map<string, number[]>();

function prune(list: number[], now: number, windowMs: number = WINDOW_MS): number[] {
  return list.filter((t) => now - t < windowMs);
}

function pushBounded(map: Map<string, number[]>, key: string, list: number[]): void {
  map.set(key, list);
  if (map.size > MAX_KEYS) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
}

export function clientKeyFromRequest(request: Request): string {
  // En-tête plateforme (Vercel) : défini par l'infrastructure, non falsifiable par le client.
  const platform = request.headers.get("x-vercel-forwarded-for");
  const chain = (platform ?? request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  // Dernier élément = adresse vue par le proxy de confiance le plus proche du serveur.
  const last = chain[chain.length - 1];
  return last || request.headers.get("x-real-ip") || "inconnu";
}

export function recordFailure(scope: string, who: string, now = Date.now()): void {
  const key = `${scope}:${who}`;
  const list = prune(buckets.get(key) ?? [], now);
  list.push(now);
  pushBounded(buckets, key, list);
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

/**
 * Audit 16 déc. (5.A3 / 4.A4) : limite de tentatives par clé (IP ou code ciblé).
 * Enregistre la tentative et renvoie `true` si elle est autorisée, `false` si le plafond
 * `max` dans la fenêtre `windowMs` est atteint.
 */
export function consumeRateLimit(
  scope: string,
  who: string,
  max: number,
  windowMs: number,
  now = Date.now()
): boolean {
  const key = `${scope}:${who}`;
  const fresh = prune(attemptBuckets.get(key) ?? [], now, windowMs);
  if (fresh.length >= max) {
    pushBounded(attemptBuckets, key, fresh);
    return false;
  }
  fresh.push(now);
  pushBounded(attemptBuckets, key, fresh);
  return true;
}

/** Vrai si la clé a déjà épuisé son quota de tentatives (sans enregistrer de tentative). */
export function isAttemptRateLimited(
  scope: string,
  who: string,
  max: number,
  windowMs: number,
  now = Date.now()
): boolean {
  const key = `${scope}:${who}`;
  const list = attemptBuckets.get(key);
  if (!list) return false;
  return prune(list, now, windowMs).length >= max;
}

/** Pour les tests. */
export function resetRateLimits(): void {
  buckets.clear();
  attemptBuckets.clear();
}
