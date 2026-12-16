import { lookup } from "node:dns/promises";
import { NextRequest, NextResponse } from "next/server";
import { clientKeyFromRequest, consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_REDIRECT_HOPS = 5;

/**
 * Audit 16 déc. (4.A1) : validation d'une adresse IP LITTÉRALE (IPv4 ou IPv6).
 * N'accepte que les adresses publiques globales : loopback, privées (RFC 1918 / ULA),
 * lien-local (dont 169.254.169.254, métadonnées cloud), CGNAT, réservées, documentation,
 * multicast et IPv4-mapped IPv6 non publiques sont refusées.
 */
export function isPublicIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");

  // IPv4
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if ([v4[1], v4[2], v4[3], v4[4]].some((part) => Number(part) > 255)) return false;
    if (a === 0 || a === 10 || a === 127) return false; // « ce réseau », privé, loopback
    if (a === 172 && b >= 16 && b <= 31) return false; // privé 172.16/12
    if (a === 192 && b === 168) return false; // privé
    if (a === 169 && b === 254) return false; // lien-local / métadonnées
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64/10
    if (a === 192 && b === 0) return false; // 192.0.0/24 + 192.0.2/24 (doc)
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking 198.18/15
    if (a === 198 && b === 51) return false; // documentation
    if (a === 203 && b === 0) return false; // documentation 203.0.113/24
    if (a >= 240) return false; // réservé + broadcast
    if (a >= 224) return false; // multicast
    return true;
  }

  // IPv6
  if (ip.includes(":")) {
    if (ip === "::" || ip === "::1") return false; // non spécifiée / loopback
    // IPv4-mapped / compatible : valider l'IPv4 embarquée.
    const mapped = /::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(ip);
    if (mapped) return isPublicIpAddress(mapped[1]);
    if (ip.startsWith("::ffff:")) return false;
    const firstGroup = ip.split(":")[0];
    const first = parseInt(firstGroup || "0", 16);
    if (Number.isNaN(first)) return false;
    if (first >= 0xfe80 && first <= 0xfebf) return false; // lien-local fe80::/10
    if (first >= 0xfc00 && first <= 0xfdff) return false; // ULA fc00::/7
    if (first === 0xff00 || (first >= 0xff00 && first <= 0xffff)) return false; // multicast
    if (first === 0x2001 && /^2001:0?db8:/.test(ip)) return false; // documentation 2001:db8::/32
    // Seul l'espace global unicast 2000::/3 est public.
    return first >= 0x2000 && first <= 0x3fff;
  }

  return false;
}

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

/**
 * Blocks private/internal/loopback hosts to prevent SSRF when proxying user-pasted image URLs.
 * Audit 16 déc. (4.A1) : couvre aussi les IPv6 privées/lien-local et les IP littérales
 * réservées (voir isPublicIpAddress), pas seulement les préfixes IPv4 courants.
 */
export function isSafePublicHttpsImageUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".lan") ||
      host.endsWith(".home")
    ) {
      return null;
    }
    if (isIpLiteral(host) && !isPublicIpAddress(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Résolveurs injectables pour la validation DNS (ronde 2, 4.A1) : les tests fournissent
 * leurs propres résolveurs ; en production, `dns.lookup` puis le repli DNS-over-HTTPS.
 * Un résolveur retourne la liste des IP résolues, ou lève/retourne une liste vide quand
 * la résolution échoue ou ne donne aucune adresse exploitable.
 */
export interface HostResolvers {
  lookupAll?: (host: string) => Promise<string[]>;
  doh?: (host: string) => Promise<string[]>;
}

async function defaultLookupAll(host: string): Promise<string[]> {
  const records = await lookup(host, { all: true, verbatim: true });
  return (records ?? []).map((r) => r.address);
}

const DOH_TIMEOUT_MS = 2000;

/**
 * Repli DNS-over-HTTPS (Cloudflare) : interroge les types A et AAAA et ne garde que les
 * réponses qui sont des IP littérales. Lève si le service est injoignable, répond une
 * erreur, ou ne renvoie aucune adresse — l'appelant traite cela comme un échec.
 */
async function defaultDohResolve(host: string): Promise<string[]> {
  const addresses: string[] = [];
  for (const type of ["A", "AAAA"]) {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`;
    const res = await fetch(url, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(DOH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`DoH HTTP ${res.status}`);
    const data = (await res.json()) as {
      Answer?: Array<{ type?: number; data?: string }>;
    };
    for (const answer of data.Answer ?? []) {
      // Types 1 (A) et 28 (AAAA) seulement : les CNAME (5) sont suivis par la résolution
      // finale de fetch, mais une cible CNAME vers un nom privé reste couverte par la
      // revalidation de chaque saut et la limite TOCTOU documentée plus bas.
      if ((answer.type === 1 || answer.type === 28) && typeof answer.data === "string") {
        addresses.push(answer.data);
      }
    }
  }
  if (addresses.length === 0) throw new Error("DoH : aucune adresse résolue");
  return addresses;
}

/**
 * Audit 16 déc. (4.A1), fermé en ronde 2 : résolution DNS STRICTE, fail-closed.
 * Chaîne : (a) `dns.lookup` (all:true) — si elle réussit, TOUTES les IP doivent être
 * publiques ; (b) si elle échoue ou ne donne rien, repli DNS-over-HTTPS (délai borné) —
 * même exigence ; (c) si les deux échouent, REFUS (avant : fail-open, un échec de
 * résolution laissait passer l'hôte). Les hôtes en IP littérale sont jugés directement,
 * sans résolution.
 *
 * LIMITE RESTANTE (documentée, inhérente à `fetch` par URL) : TOCTOU de rebinding DNS —
 * entre cette vérification et la connexion réelle de `fetch`, un attaquant contrôlant le
 * DNS de l'hôte pourrait changer la réponse (rebinding) et faire connecter `fetch` à une
 * autre IP que celle vérifiée. `fetch` ne permet pas d'épingler l'IP vérifiée ; la
 * mitigation en place est la revalidation de chaque saut de redirection par cette même
 * chaîne, qui réduit la fenêtre sans la fermer complètement.
 */
export async function hostResolvesOnlyToPublicIps(
  host: string,
  resolvers: HostResolvers = {}
): Promise<boolean> {
  if (isIpLiteral(host)) return isPublicIpAddress(host);
  const lookupAll = resolvers.lookupAll ?? defaultLookupAll;
  const doh = resolvers.doh ?? defaultDohResolve;

  try {
    const addresses = await lookupAll(host);
    if (addresses && addresses.length > 0) {
      return addresses.every((ip) => isPublicIpAddress(ip));
    }
  } catch {
    // Résolution système en échec : on tente le repli DoH avant de refuser.
  }

  try {
    const addresses = await doh(host);
    if (addresses && addresses.length > 0) {
      return addresses.every((ip) => isPublicIpAddress(ip));
    }
  } catch {
    // Double échec : fail-closed ci-dessous.
  }

  return false;
}

async function validateHop(url: URL): Promise<boolean> {
  const safe = isSafePublicHttpsImageUrl(url.toString());
  if (!safe) return false;
  return hostResolvesOnlyToPublicIps(safe.hostname.toLowerCase());
}

/**
 * Audit 16 déc. (4.A1/5.A2) : téléchargement avec redirections MANUELLES — chaque saut est
 * revalidé (schéma + hôte + IP) avant d'être suivi, nombre de sauts plafonné ; la taille est
 * vérifiée via Content-Length puis par lecture en flux avec arrêt dès 5 Mo dépassés.
 */
async function fetchValidatedImage(
  initial: URL
): Promise<{ status: number; contentType: string; body: Uint8Array } | { errorStatus: number; error: string }> {
  let current: URL = initial;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    if (!(await validateHop(current))) {
      return { errorStatus: 400, error: "Adresse d'image HTTPS publique invalide." };
    }

    const upstream = await fetch(current.toString(), {
      headers: {
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; CirculaireQC/4.2)",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      if (!location) return { errorStatus: 502, error: "Redirection distante sans destination." };
      if (hop === MAX_REDIRECT_HOPS) {
        return { errorStatus: 502, error: "Trop de redirections pour cette image." };
      }
      try {
        current = new URL(location, current);
      } catch {
        return { errorStatus: 502, error: "Redirection distante invalide." };
      }
      continue; // le saut suivant revalide la nouvelle cible avant de la contacter
    }

    if (!upstream.ok) {
      return {
        errorStatus: 502,
        error: `Serveur distant indisponible (HTTP ${upstream.status}).`,
      };
    }

    const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase();
    // Audit 16 déc. (4.A2) : SVG = format scriptable — refusé, jamais resservi depuis notre origine.
    if (contentType.includes("image/svg")) {
      return { errorStatus: 415, error: "Les images SVG ne sont pas acceptées par le proxy." };
    }
    if (!contentType.startsWith("image/")) {
      return { errorStatus: 415, error: "Ce lien ne pointe pas directement vers un fichier image." };
    }

    const declaredLength = Number(upstream.headers.get("content-length") ?? "");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      return { errorStatus: 413, error: "Image trop volumineuse (max 5 Mo)." };
    }

    // Lecture en flux avec arrêt immédiat au-delà du plafond (pas de arrayBuffer() complet).
    const reader = upstream.body?.getReader();
    if (!reader) return { errorStatus: 502, error: "Réponse distante vide." };
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_IMAGE_BYTES) {
          await reader.cancel().catch(() => {});
          return { errorStatus: 413, error: "Image trop volumineuse (max 5 Mo)." };
        }
        chunks.push(value);
      }
    }
    if (total === 0) return { errorStatus: 502, error: "Réponse distante vide." };

    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { status: 200, contentType, body };
  }

  return { errorStatus: 502, error: "Trop de redirections pour cette image." };
}

/**
 * Proxies an external HTTPS product image so the browser can draw it onto an offscreen <canvas>
 * without CORS tainting or Referer hotlink blocks, converting it into a permanent self-contained
 * WebP/JPEG data URL stored inside the user's FavoriteProduct.
 */
export async function GET(request: NextRequest) {
  // Audit 16 déc. (5.A3) : relais gratuit vers l'extérieur — limite par IP.
  if (!consumeRateLimit("image-proxy", clientKeyFromRequest(request), 60, 60 * 1000)) {
    return NextResponse.json(
      { error: "Trop de requêtes d'images. Réessaie dans une minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const rawUrl = request.nextUrl.searchParams.get("url") ?? "";
  const safeUrl = isSafePublicHttpsImageUrl(rawUrl);
  if (!safeUrl) {
    return NextResponse.json(
      { error: "Adresse d'image HTTPS publique invalide." },
      { status: 400 }
    );
  }

  try {
    const result = await fetchValidatedImage(safeUrl);
    if ("errorStatus" in result) {
      return NextResponse.json({ error: result.error }, { status: result.errorStatus });
    }

    return new NextResponse(result.body as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "public, max-age=86400",
        // Audit 16 déc. (4.A2) : défense en profondeur même pour les formats acceptés.
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Impossible de récupérer cette image distante." },
      { status: 502 }
    );
  }
}
