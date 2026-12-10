#!/usr/bin/env node
/**
 * CirculaireQC — Agent léger de relevé des prix réguliers hors circulaire (Option D)
 * Conçu pour un serveur maison (ex. MacBook Air 2020, Node.js 20+, zéro dépendance npm).
 *
 * Règles de courtoisie et de sécurité (niveau 3) :
 * - Lit les secrets uniquement dans l'environnement ou ~/.circulaireqc-agent.env (chmod 600).
 * - N'imprime JAMAIS la clé API dans les journaux.
 * - Pause polie (>= 1,8 s) entre chaque requête publique.
 * - Ne contourne JAMAIS un CAPTCHA, un contrôle Cloudflare ou un blocage 403/429 :
 *   si un site bloque l'accès, l'agent l'ignore proprement et continue.
 *
 * Usage :
 *   node tools/home-server/regular-price-agent.mjs --once
 *   node tools/home-server/regular-price-agent.mjs --dry-run
 *   node tools/home-server/regular-price-agent.mjs --input mes-prix.json --dry-run
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_ENV_FILE = path.join(os.homedir(), ".circulaireqc-agent.env");
const REQUEST_DELAY_MS = 1800;
const REQUEST_TIMEOUT_MS = 12000;
const MAX_BATCH_SIZE = 80;
const USER_AGENT =
  "CirculaireQC-HomeAgent/1.0 (personal-quebec-grocery-price-tracker; polite-rate-limit)";

const BOT_GATE_MARKERS = [
  "cf-browser-verification",
  "challenge-platform",
  "g-recaptcha",
  "h-captcha",
  "verify you are human",
  "captcha-delivery",
  "px-captcha",
  "perimeterx",
  "datadome",
];

function parseArgs(argv) {
  const args = {
    dryRun: false,
    once: true,
    maxTargets: 25,
    inputFile: null,
    envFile: DEFAULT_ENV_FILE,
    help: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") args.dryRun = true;
    else if (token === "--once") args.once = true;
    else if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--max-targets" && argv[i + 1]) {
      args.maxTargets = Math.min(Math.max(Number.parseInt(argv[i + 1], 10) || 25, 1), 50);
      i += 1;
    } else if (token === "--input" && argv[i + 1]) {
      args.inputFile = argv[i + 1];
      i += 1;
    } else if (token === "--env-file" && argv[i + 1]) {
      args.envFile = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function loadEnvFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) && val) {
      process.env[key] = val;
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isBotChallengeHtml(html) {
  const low = html.toLowerCase();
  return BOT_GATE_MARKERS.some((marker) => low.includes(marker));
}

function extractJsonLdProducts(html) {
  const products = [];
  const regex =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const node = queue.shift();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node["@graph"])) {
          queue.push(...node["@graph"]);
        }
        if (node["@type"] === "ItemList" && Array.isArray(node.itemListElement)) {
          for (const entry of node.itemListElement) {
            if (entry?.item) queue.push(entry.item);
            else queue.push(entry);
          }
        }
        const typeVal = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        if (typeVal.includes("Product") && typeof node.name === "string") {
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const specs = Array.isArray(offers?.priceSpecification)
            ? offers.priceSpecification
            : offers?.priceSpecification
              ? [offers.priceSpecification]
              : [];
          const listSpec = specs.find((s) =>
            typeof s?.priceType === "string" && /ListPrice|RegularPrice/i.test(s.priceType)
          );
          const hasPromoExpiry = Boolean(offers?.priceValidUntil);
          // Ne jamais enregistrer un prix promo temporaire comme « prix régulier rayon » :
          // préférer ListPrice si déclaré, sinon ignorer toute offre marquée avec date de fin promo.
          if (!listSpec && hasPromoExpiry) {
            continue;
          }
          const rawPrice =
            listSpec?.price ?? offers?.highPrice ?? offers?.price ?? offers?.lowPrice;
          const price =
            typeof rawPrice === "number"
              ? rawPrice
              : typeof rawPrice === "string"
                ? Number.parseFloat(rawPrice.replace(",", "."))
                : Number.NaN;
          if (Number.isFinite(price) && price >= 0.25 && price <= 250) {
            products.push({
              name: node.name.trim(),
              brand:
                typeof node.brand === "string"
                  ? node.brand.trim()
                  : typeof node.brand?.name === "string"
                    ? node.brand.name.trim()
                    : null,
              price: Math.round(price * 100) / 100,
              url: typeof node.url === "string" ? node.url : null,
            });
          }
        }
      }
    } catch {
      // Ignorer un bloc JSON-LD mal formé
    }
  }
  return products;
}

function tokenizeSimple(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

function pickBestMatchingProduct(targetQuery, candidates) {
  const qTokens = new Set(tokenizeSimple(targetQuery));
  if (qTokens.size === 0 || candidates.length === 0) return null;
  let best = null;
  let bestScore = 0;
  for (const cand of candidates) {
    const cTokens = new Set(tokenizeSimple(`${cand.name} ${cand.brand ?? ""}`));
    let shared = 0;
    for (const t of qTokens) {
      if (cTokens.has(t)) shared += 1;
    }
    const coverage = shared / qTokens.size;
    if (coverage >= 0.5 && coverage > bestScore) {
      bestScore = coverage;
      best = cand;
    }
  }
  return best;
}

async function fetchPublicJsonLdForStore(store, targetQuery) {
  const searchUrl = store.buildSearchUrl(targetQuery);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(searchUrl, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "fr-CA,fr;q=0.9",
      },
      redirect: "follow",
      signal: controller.signal,
    });

    if (res.status === 403 || res.status === 429 || res.status === 503) {
      return { status: "blocked", httpStatus: res.status, observation: null };
    }
    if (!res.ok) {
      return { status: "http_error", httpStatus: res.status, observation: null };
    }

    const html = await res.text();
    if (isBotChallengeHtml(html)) {
      return { status: "bot_gate", httpStatus: res.status, observation: null };
    }

    const products = extractJsonLdProducts(html);
    const best = pickBestMatchingProduct(targetQuery, products);
    if (!best) {
      return { status: "no_match", httpStatus: res.status, observation: null };
    }

    return {
      status: "ok",
      httpStatus: res.status,
      observation: {
        merchant: store.merchant,
        productName: best.name,
        brand: best.brand,
        price: best.price,
        sourceUrl: best.url && best.url.startsWith("https://") ? best.url : searchUrl,
        observedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      status: "network_error",
      error: err instanceof Error ? err.message : String(err),
      observation: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

const PUBLIC_STORES = [
  {
    merchant: "Metro",
    buildSearchUrl: (q) =>
      `https://www.metro.ca/epicerie-en-ligne/recherche?filter=${encodeURIComponent(q)}`,
  },
  {
    merchant: "IGA",
    buildSearchUrl: (q) =>
      `https://www.iga.net/fr/recherche?k=${encodeURIComponent(q)}`,
  },
];

function validateApiBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`CIRCULAIREQC_URL invalide : ${rawUrl}`);
  }
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
    throw new Error(
      "Sécurité : CIRCULAIREQC_URL doit utiliser HTTPS (HTTP autorisé seulement pour localhost)."
    );
  }
  return rawUrl.replace(/\/+$/, "");
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTargets(baseUrl, apiKey) {
  const res = await fetchWithTimeout(`${baseUrl}/api/regular-prices/targets`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": USER_AGENT,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`GET /api/regular-prices/targets a échoué (HTTP ${res.status}): ${body.slice(0, 180)}`);
  }
  return res.json();
}

async function postObservations(baseUrl, apiKey, observations, postalCode) {
  const res = await fetchWithTimeout(`${baseUrl}/api/regular-prices`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify({ observations, postalCode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `POST /api/regular-prices a échoué (HTTP ${res.status}): ${data?.error || "Erreur inconnue"}`
    );
  }
  return data;
}

function loadObservationsFromFile(inputFile) {
  const resolved = path.resolve(inputFile);
  const raw = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.observations)) return raw.observations;
  throw new Error("Le fichier --input doit contenir un tableau JSON ou { observations: [...] }.");
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(
      [
        "CirculaireQC — Agent de prix réguliers hors circulaire",
        "",
        "Options :",
        "  --once              Exécute une passe complète puis termine (défaut)",
        "  --dry-run           Collecte/valide sans envoyer à CirculaireQC",
        "  --max-targets <N>   Nombre max de produits cibles à vérifier (1..50, défaut 25)",
        "  --input <fichier>   Charge des relevés depuis un fichier JSON local",
        "  --env-file <chemin> Fichier d'environnement (défaut ~/.circulaireqc-agent.env)",
      ].join("\n")
    );
    return;
  }

  loadEnvFile(args.envFile);

  const baseUrl = validateApiBaseUrl(
    process.env.CIRCULAIREQC_URL || "https://circulaire-qc.vercel.app"
  );
  const apiKey = (process.env.CIRCULAIREQC_API_KEY || "").trim();

  if (!apiKey && !args.inputFile) {
    console.error(
      "[Agent] CIRCULAIREQC_API_KEY manquante. Crée ta clé dans CirculaireQC → Réglages → Connexion IA et enregistre-la dans ~/.circulaireqc-agent.env."
    );
    process.exitCode = 1;
    return;
  }

  let postalCode = process.env.CIRCULAIREQC_POSTAL_CODE || "H2X1Y4";
  let observations = [];

  if (args.inputFile) {
    observations = loadObservationsFromFile(args.inputFile).slice(0, MAX_BATCH_SIZE);
    console.log(`[Agent] ${observations.length} relevé(s) chargé(s) depuis ${args.inputFile}.`);
  } else {
    console.log(`[Agent] Récupération de la liste des produits à suivre sur ${baseUrl}…`);
    const targetPayload = await fetchTargets(baseUrl, apiKey);
    postalCode = targetPayload.postalCode || postalCode;
    const targets = (targetPayload.targets || []).slice(0, args.maxTargets);
    console.log(`[Agent] ${targets.length} produit(s) cible(s) reçu(s) (région ${postalCode}).`);

    const blockedStores = new Set();
    for (const target of targets) {
      for (const store of PUBLIC_STORES) {
        if (blockedStores.has(store.merchant)) continue;
        const result = await fetchPublicJsonLdForStore(store, target.query);
        if (result.status === "blocked" || result.status === "bot_gate") {
          blockedStores.add(store.merchant);
          console.log(
            `[Agent] ${store.merchant} bloque l'accès automatisé (${result.status}) — ignoré proprement sans contournement.`
          );
        } else if (result.status === "ok" && result.observation) {
          observations.push(result.observation);
          console.log(
            `[Agent] ✓ ${store.merchant} · ${result.observation.productName} : ${result.observation.price.toFixed(2)} $`
          );
        }
        await sleep(REQUEST_DELAY_MS);
      }
      if (blockedStores.size >= PUBLIC_STORES.length || observations.length >= MAX_BATCH_SIZE) {
        break;
      }
    }
  }

  console.log(`[Agent] Total collecté : ${observations.length} prix régulier(s).`);

  if (observations.length === 0) {
    console.log("[Agent] Aucun nouveau relevé à envoyer aujourd'hui.");
    return;
  }

  if (args.dryRun) {
    console.log("[Agent] Mode --dry-run : aucun envoi effectué. Aperçu des 3 premiers relevés :");
    console.log(JSON.stringify(observations.slice(0, 3), null, 2));
    return;
  }

  if (!apiKey) {
    console.error("[Agent] CIRCULAIREQC_API_KEY manquante pour l'envoi POST /api/regular-prices.");
    process.exitCode = 1;
    return;
  }

  const res = await postObservations(baseUrl, apiKey, observations, postalCode);
  console.log(
    `[Agent] ✓ Envoi terminé : ${res.recordedCount} enregistré(s), ${res.rejectedCount} ignoré(s) (semaine ${res.weekKey}).`
  );
}

main().catch((err) => {
  console.error("[Agent] Erreur :", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
