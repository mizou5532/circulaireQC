> 🧊 **Archive gelée le 7 déc. 2026.** Ne plus lire ce fichier en entier. L'état actuel est dans ETAT.md, les décisions dans DECISIONS.md, les règles dans AGENTS.md. Pour un détail d'historique, cherche un mot précis ici.

# PASSATION.md — CirculaireQC

> **CONSIGNE OBLIGATOIRE POUR TOUTE INTELLIGENCE ARTIFICIELLE (Antigravity, Claude, ChatGPT, Cursor, Copilot, Gemini, etc.)**
> 1. **En début de session** : Lis ce fichier en entier avant de modifier du code.
> 2. **En fin de session / avant chaque commit** : Mets à jour les sections *Ce qui est fait*, *En cours*, *À faire*, *Pièges connus* et ajoute une entrée dans le *Journal des sessions* avec la date et un résumé précis des fichiers touchés.
> 3. **Ne jamais supprimer l'historique des décisions** sans raison explicite — ajoute plutôt une nouvelle décision qui remplace l'ancienne.

---

## 1. Vision & Ergonomie cible (validée avec l'utilisateur)

**CirculaireQC** est une application web progressive (**PWA**) québécoise avec **deux modes d'usage complémentaires** et **deux styles d'interface configurables (`Épuré` par défaut / `Complet`)** :

1. **Ordinateur (usage principal — préparation & analyse)** :
   - **Interface allégée « ✨ Épuré » par défaut** : en-tête aéré à **5 onglets principaux** (`Circulaires`, `Aubaines`, **`⭐ Favoris`**, `Comparer`, `Ma liste`) + **1 menu déroulant `Plus ▾`** regroupant *Planificateur panier*, *Budget & économies*, *Cartes de fidélité* et *Scanner code-barres* (bascule en 1 clic vers le mode `Complet` à 7 onglets dans `⚙️ Réglages → Disposition`). **`Connexion IA (MCP)`** est rangé proprement **uniquement dans `⚙️ Réglages`** (retiré du menu `Plus` bureau & mobile en V4.1).
   - **Lecteur Studio Circulaire V4.1 (Combo B + D) & Zoom GPU Multi-Accessoires** :
     - **Rail éditorial gauche (B)** pliable : identité bannière, badge de validité (`⭐ Circulaire régulier` / `🟣 Semaine prochaine`), sections de pages auto-nommées (`P.1 · Vedettes`, `P.2 · Viandes`, `P.3 · Boissons`…), surlignage `🔥 Top Promos 8+` / `🌙 Halal`, `✏️ Encercler`, `◫ Split 2`, `▦ Grille`.
     - **Zoom GPU 60/120 fps multi-accessoires (`Auto` par défaut, mémorisé par appareil uniquement)** : **zoom de départ `60 %` configurable (`25 % → 150 %`)**, plage libre **`25 % → 400 %`**, **retour strict tout en haut de la page à chaque ouverture et changement de page** (configurable), **Souris PC = Mode B**, **Trackpad MacBook = Mode A**, **Téléphone = Mode A** (pincement + 1 doigt + **zoom 1 main** double-tap maintenu + glisser haut/bas).
     - **Dock latéral droit double onglet (D)** : bascule instantanée **`🛒 Ma Liste`** / **`📊 Inspecteur`** (détails anatomie, jauge 90 j, comparaison multi-magasins, `+ Liste`, `⚖️ Imbattable`, `★ Suivre` sans couvrir le circulaire, y compris en plein écran ; comportement et repli par défaut configurables dans Réglages).
   - **Section phare « ⭐ Mes Favoris » (`FavoritesView` — V4.2)** : tableau de veille rapide avec **photos 100 % verrouillées sous contrôle utilisateur** (`Ma photo ✓`, `referenceImageLocked` + `photoUpdatedAt`, banque intégrée de **24 essentiels SVG hors-ligne** `staple-images.ts`, collage Web / URL externe automatiquement ré-encodé en WebP permanent via `/api/image-proxy` SSRF-safe + `<canvas>`, **réconciliation multi-appareils `profile-sync.ts`** + flush `keepalive: true` à 0 ms empêchant tout écrasement entre ordinateurs), **comparaison large multi-magasins rétroactive** (`resolveFavoriteComparisonPlan` + `/api/search?broad=1` : même un favori issu d'un titre exact de circulaire comme `BEURRE LACTANTIA, 454 G` ou `LAIT PURFILTRE...` compare 10–50 offres sur toutes les épiceries), édition libre du *Nom affiché* + *Mot-clé comparé*, pont temporel automatique `🟣 Déjà annoncé pour la semaine prochaine`, personnalisation **`🌐 Général` vs `🎯 Précis`** et tri 5 critères.
   - **Clarté temporelle & Spéciaux à jours limités partout** : filtres globaux `🟢 En cours` | `🟣 Semaine prochaine` | `📋 Tous` (période et tris par défaut configurables dans Réglages), classification des circulaires, détection fuseau Québec (`America/Toronto`) des offres limitées masquant automatiquement les offres dépassées et badges d'expiration directement dans `Ma Liste`.
   - **Interface directe pour Intelligences Artificielles (`⚙️ Réglages → Connexion IA (MCP)`)** : serveur **MCP Streamable HTTP** (`/api/mcp`), passerelle **REST** (`/api/ai/execute` & `/api/ai/tools/{name}`), schéma **OpenAPI 3.1.0** (`/api/ai/openapi.json`) et `/llms.txt` avec **24 outils natifs** sécurisés par clé personnelle `cqc_...`.
   - **Onglet « 🔥 Aubaines » (`PromosView` V4.2 — Hybride Glouton + SOSCuisine)** : collecte directe des circulaires hebdomadaires actifs + avant-premières des grandes épiceries (`collectLiveCoreGroceryItems`, excluant le marchand fantôme `"Circulaire"`), scoring juste des viandes/fruits sans prix barré ni `/lb` (ex. Super C `2 → 51` aubaines), **3 niveaux de lecture** : (1) bandeau *« ⭐ Tes produits favoris en aubaine »*, (2) vitrines *« 🔥 Vedettes Page 1 par épicerie »* (jusqu'à 8 bannières avec accès direct au circulaire), (3) catalogue complet équilibré jusqu'à **480 aubaines vérifiées** (30–65 par enseigne lorsqu'on clique Super C, Maxi, IGA, Metro, Provigo, Walmart, Adonis…).
2. **Téléphone (usage en magasin — rapidité & caisse)** :
   - Barre inférieure allégée à **5 boutons** (`Ma liste`, `Circulaires`, **`⭐ Favoris`**, `Comparer`, `Plus` ouvrant `Aubaines`, `Tournée`, `Budget`, `Cartes fidélité`, `Scanner`, `Réglages`).
   - **Synchro par Code QR** (`/?sync=QC-XXXX-XXXX`) + **Liste familiale partagée temps réel** (rafraîchissement auto toutes les 6 s, réconciliée via `mergeHydratedProfiles`).
   - **Portefeuille de cartes de fidélité** (durci anti-phishing Safe Browsing : `autoComplete="off"`, `data-lpignore`, zéro faux numéro 16 chiffres, mention explicite non bancaire) + **Scanner de code-barres caméra** (avec `★ Suivre`) + **Preuve Imbattable plein écran** en 1 tap + **badges d'expiration/jours limités** sur la liste.
   - Grandes cases à cocher au pouce, ordre personnalisé des rayons, calculateur Couponing net, mode hors-ligne PWA (`circulaireqc-v4.2.0`).

---

## 2. Architecture technique (V4 + Supabase + Statistique Canada + Serveur MCP IA)

- **Framework** : Next.js `16.4.6` (App Router, React `19.3.0`, TypeScript) + Tailwind CSS `v4` (`@tailwindcss/turbopack`)
- **Packages** : `lucide-react`, `qrcode`, `@supabase/supabase-js`
- **Stockage hybride automatique (`src/lib/storage.ts`)** :
  - **Mode Cloud Supabase** : Activé automatiquement dès que `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` (ou `NEXT_PUBLIC_SUPABASE_ANON_KEY`) sont configurées (`.env.local` ou Vercel). Schéma SQL dans [`supabase/schema.sql`](./supabase/schema.sql). Les nouveaux champs V4 de `FavoriteProduct` (`category`, `referenceImageUrl`, `pantryStatus`, `lastPurchasedAt`…) sont persistés dans `favorite_products_json` (zéro migration SQL requise). Les préférences de zoom/accessoire (`circulaireqc_flyer_device_nav_v1`) restent strictement locales par appareil (`localStorage`).
  - **Mode Local SQLite** : Fallback automatique transparent vers `node:sqlite` (`data/circulaireqc.db`, ou `/tmp/circulaireqc.db` sur Vercel sans Supabase).
- **Sources de données en direct** :
  1. **Flipp / Wishabi Canada (`locale=fr-ca`)** : circulaires, recherche multi-magasins et enrichissement parallèle `/flipp/items/{id}` (cache 30 min).
  2. **Statistique Canada — API WDS REST (`Table 18-10-0245-01`, `geo = 5` Québec)** : historique mensuel officiel des prix de détail moyens au Québec (~55 produits de base, cache 24 h).
  3. **CocoQuebec (`cocoquebec.ca/wp-json/wp/v2/posts`)** : circulaires entrepôt Costco Québec.
  4. **Open Food Facts Canada (`world.openfoodfacts.org` / `ca.openfoodfacts.org`)** : résolution des codes-barres UPC/EAN scannés en rayon ET photos studio de référence pour `⭐ Mes Favoris` (`/api/product-image`, cache 24 h).
- **Cron hebdomadaire** : `.github/workflows/sync-flyers.yml` (mardi 20h, mercredi 8h, jeudi 8h HNE) pour accumuler automatiquement les snapshots hebdomadaires dans Supabase.

### Inventaire complet des fichiers clés
```text
circulaireQC/
├── PASSATION.md                       # CE FICHIER — source de vérité multi-IA
├── QA_PLAN_V35.md                     # Plan QA V3.5 (Lots 1–7 terminés)
├── ROADMAP_V3.md                      # Cahier des charges V3 complet (#1–#11 ✅)
├── AGENTS.md / CLAUDE.md              # Directives agents pointant vers PASSATION.md
├── README.md                          # Guide démarrage + déploiement Vercel/Supabase
├── .env.example                       # Modèle variables Supabase
├── supabase/schema.sql                # Schéma PostgreSQL Supabase
├── .github/workflows/sync-flyers.yml  # Cron collecte hebdo mardi/mercredi/jeudi QC
├── public/                            # manifest.json, sw.js (v4.3.0), icons/ + icons/logos/* (20 vrais logos officiels HD)
└── src/
    ├── app/
    │   ├── layout.tsx / globals.css / page.tsx
    │   ├── error.tsx / global-error.tsx # Filets de sécurité « Réessayer »
    │   ├── llms.txt/route.ts          # Découverte standard /llms.txt pour agents IA
    │   └── api/
    │       ├── mcp/route.ts           # Serveur MCP Streamable HTTP JSON-RPC 2.0 (24 outils + 4 ressources)
    │       ├── ai/execute/route.ts    # Passerelle REST unifiée GET catalogue / POST { tool, arguments }
    │       ├── ai/tools/[name]/route.ts # Endpoints REST nommés POST /api/ai/tools/{name} (ChatGPT Actions)
    │       ├── ai/openapi.json/route.ts # Schéma OpenAPI 3.1.0 auto-généré depuis AI_TOOLS
    │       ├── product-image/route.ts # ★ NOUVEAU V4 : Lookup photo de référence studio via Open Food Facts Canada (cache 24 h)
    │       ├── health/route.ts        # GET diagnostic Supabase / SQLite
    │       ├── flyers/route.ts        # GET circulaires QC + Costco + stats DB
    │       ├── flyers/[id]/route.ts   # GET pages + articles + pièges QC + enregistrement snapshots
    │       ├── item/[id]/route.ts     # GET détail Flipp (poids exact, pièges, réduflation, fidélité, halal, lien direct)
    │       ├── deals/route.ts         # GET vedettes auto-collectées + mode ?halal=1
    │       ├── records/route.ts       # GET Raretés & Records (plus bas historiques + rabais rares ≥35 %, halal/favoris)
    │       ├── promos/route.ts        # GET Aubaines de la semaine (seed 7 bannières QC, cache 15 min déterministe, enrichissement $/100g)
    │       ├── search/route.ts        # GET comparaison multi-magasins + enrichissement parallèle 16 articles $/100g + snapshots
    │       ├── analytics/route.ts     # GET fiche produit complète (cross-brand + same-brand, $/100g, StatCan QC, historique magasin)
    │       ├── planner/route.ts       # POST panier de la semaine, simulateur 1/2 arrêts/Imbattable, cette sem. vs proch.
    │       ├── barcode/[code]/route.ts# GET Open Food Facts UPC -> offres circulaires QC en direct
    │       ├── sync-flyers/route.ts   # POST collecte batch bannières QC majeures
    │       └── profile/route.ts       # GET / PUT synchro cloud (listes, favoris, budget, apparence, portefeuille, rayons, aiAccess)
    ├── lib/
    │   ├── types.ts                   # Types complets V1–V4 (incl. OfferTemporalStatus, OfferTimingFilter, FavoriteProduct V4, NormalizedUnitInfo multipack)
    │   ├── offer-timing.ts            # ★ NOUVEAU V4 : Moteur calendaire Québec (America/Toronto), détection jours limités (fin de semaine, samedi seul, dates texte), classifyFlyerSchedule
    │   ├── product-anatomy.ts         # ★ NOUVEAU V4 : Anatomie produit (marque, packCount, $/can., seaux de formats, variantes, auto-nommage sections pages)
    │   ├── food-guard.ts              # Garde centrale non alimentaire (cosmétiques, guitares, quincaillerie, ferme, restos)
    │   ├── query-relevance.ts         # Pertinence par intention (+ V4 red_bull, energy_drink, sparkling_water, soft_drink)
    │   ├── compare-sort.ts            # Tri comparateur sans mélange d'unités + note /10
    │   ├── barcode-lookup.ts          # Normalisation défensive de /api/barcode
    │   ├── planner-engine.ts          # Moteur pur du Planificateur
    │   ├── deal-score.ts              # Note d'aubaine unifiée fiche ↔ grille ↔ Aubaines
    │   ├── dedupe.ts                  # Dédup articles, variantes de prix, circulaires, favoris
    │   ├── flyer-title.ts             # Titres Flipp anglais → français + coquilles détaillants
    │   ├── item-actions.ts            # Règles boutons (+ Rappel, Imbattable admissible)
    │   ├── alert-matching.ts          # Alertes de prix pertinentes + filtrage temporel V4 (exclut expirés)
    │   ├── flyer-gestures.ts          # Logique pure multi-accessoires V4 (Auto Souris B / Trackpad A / Tactile A, zoom 1 main, localStorage par appareil)
    │   ├── ai-key.ts / ai-auth.ts / ai-tools.ts # Plateforme IA MCP / REST / OpenAPI (24 outils)
    │   ├── client-cache.ts            # Cache mémoire client (TTL 15 min)
    │   ├── pricing.ts                 # $/100g, $/lb, multipacks V4 (perContainerBadge $/can.), rayons, Halal/Fidélité/Pièges/Score /10
    │   ├── product-matcher.ts         # 47+ familles alimentaires (+17 V4), 150+ marques QC (+60 V4), cross-brand vs same-brand
    │   ├── statcan-qc.ts              # API officielle Statistique Canada Table 18-10-0245-01 (Québec)
    │   ├── search-taxonomy.ts         # 20 vrais logos officiels HD, liens directs magasins, arbre d'affinage
    │   ├── storage-guide.ts           # Base culinaire QC (35+ familles) : stockage & congélation
    │   ├── seasonality-qc.ts          # Calendrier saisonnier 12 mois QC
    │   ├── barcode-svg.ts             # Générateur pur TS Code 128C/128B & EAN-13 SVG
    │   ├── shopping-helpers.ts        # Calculateur Couponing net + ordre personnalisé des rayons
    │   ├── appearance.ts              # Mode Épuré/Complet, 7 surfaces, 7 palettes, dispositions (+ onglet démarrage Favoris V4)
    │   ├── promos-engine.ts           # Moteur Aubaines 100 % déterministe
    │   ├── url-nav.ts                 # Persistance URL (?tab=, ?flyer=, ?split=1, ?q=)
    │   ├── costco.ts / db.ts / storage.ts / flipp.ts / analytics.ts
    │   ├── offer-navigation.ts        # ★ NOUVEAU V4.3 : OfferPeek, format lisible, comparaison au 100 g/ml, explication de correspondance, page exacte, points de retour
    │   └── __tests__/                 # 258 tests unitaires automatisés (`npm test` via tsx --test, incl. v4-overhaul, v42-overhaul, v43-offer-navigation)
    └── components/
        ├── AppShell.tsx               # Navigation V4 (Favoris promu Bureau & Mobile, prefs zoom par appareil, dock droit unique dans FlyerViewer, ★ Suivre global)
        ├── FlyerGrid.tsx              # Accueil V4 : filtres temporels (En cours / Semaine prochaine / Tous), badges classifyFlyerSchedule, picker groupé par validité
        ├── PromosView.tsx             # Onglet Aubaines V4 : filtres temporels, exclusion expirés, badges jours limités, $/can., ★ Suivre
        ├── RecordsStrip.tsx / TopDealsStrip.tsx
        ├── FlyerPageCanvas.tsx        # Moteur Ultra-HD V4 : GPU rAF 60/120fps, inertie, Auto Souris B / Trackpad A / Tactile A + zoom 1 main + zones expirées grisées
        ├── OfferQuickLook.tsx         # ★ NOUVEAU V4.3 : Aperçu d'offre universel (grande photo, carrousel, Quantité & format, vs départ, « Pourquoi cette suggestion ? », Voir dans le circulaire · p. N)
        ├── FlyerInspectorPanel.tsx    # ★ NOUVEAU V4 (Combo D) : Inspecteur latéral droit (anatomie, timing, jauge 90 j, comparaison live, + Liste, Imbattable, ★ Suivre)
        ├── FlyerViewer.tsx            # Studio Circulaire V4 (Combo B + D) : rail gauche pliable auto-nommé, barre studio, dock droit Ma Liste/Inspecteur (même en plein écran)
        ├── ProductReferenceImage.tsx  # ★ NOUVEAU V4 : Image de référence 4 niveaux (URL perso -> Open Food Facts -> Flipp -> studio emoji)
        ├── SplitFlyerView.tsx         # Comparaison côte à côte de 2 circulaires Ultra-HD
        ├── CompareView.tsx            # Comparateur V4 : filtres temporels + compteur expirées, chips marque/format/$/can., ★ Suivre, puce Red Bull
        ├── PlannerView.tsx            # Planificateur panier, Pack QC Halal, simulateur Imbattable
        ├── ProductModal.tsx           # Fiche Produit-First + StatCan QC + Marché QC / Chez [Magasin]
        ├── PriceChart.tsx             # Graphique SVG interactif
        ├── ShoppingListView.tsx       # Multi-listes + Cartes + Couponing net + Ordre rayons + ★ Bonus #1 V4 badges expiration/jours limités
        ├── LoyaltyWalletModal.tsx / PriceMatchSheet.tsx / ErrorBoundary.tsx / StoreListsManager.tsx / BudgetView.tsx
        ├── BarcodeScannerModal.tsx    # Scanner caméra + saisie UPC + ★ Bonus #2 V4 bouton Suivre
        ├── FavoritesView.tsx          # ★ REFONDU V4 (Combo #2 + #1 + #3) : Tableau rapide + Fiche complète + Garde-manger intelligent + Photos référence + Bannières favorites
        └── SettingsModal.tsx          # Centre de Réglages + ★ V4 panneau « Navigation & Zoom du circulaire (mémorisé pour cet appareil) »
```

---

## 3. Recherches techniques approfondies & Architecture V3.3 (Notes pour la prochaine IA)

> Cette section consigne en détail toutes les recherches effectuées sur les APIs externes, les bugs de données réelles constatés sur 7 captures d'écran de l'utilisateur et les décisions d'architecture retenues afin qu'une autre IA puisse reprendre sans rien redécouvrir.

### 3.1 Pourquoi certains produits manquaient de `$/100g` et comment c'est réglé
- **Cause racine découverte** : L'endpoint Flipp `/flipp/items/search` renvoie les titres courts (`"BEURRE COMPLIMENTS"`, `"JUS RÉFRIGÉRÉ TROPICANA"`) **sans** le champ `description` où résident les formats (`"454 g"`, `"1,36 L"`, `"325 ml"`, `"700 g"`). En revanche, `/flipp/items/{id}?locale=fr-ca` renvoie `description`, `brand`, `original_price`, `post_price_text` et `ttm_url`.
- **Benchmark en direct mesuré** : 10 appels parallèles `/flipp/items/{id}` s'exécutent en **~143 ms** (et `0 ms` sur cache serveur 30 min).
- **Solution implémentée (`src/lib/flipp.ts` — `enrichFlyerItemsWithDetails`)** :
  - Appelée dans `buildProductAnalytics` (jusqu'à 16 candidats pré-filtrés par famille alimentaire → 0 gaspillage d'appels sur des hors-sujet), dans `/api/search` (top 16 résultats) et dans `/api/promos` (top 16 aubaines sans poids).
  - Dernier recours ultra-prudent (`inferStandardQuebecUnitInfo` dans `src/lib/pricing.ts`) : **uniquement** pour les formats québécois fixes indiscutables lorsque même `/items/{id}` n'a pas de poids (`beurre laitier conventionnel` → `454 g`, `œufs frais` → `12 un.`), toujours marqués `isEstimated: true` (affichés `~1,05 $/100g`). Ne devine JAMAIS les formats variables (pépites, jus, fromages).

### 3.2 Identification produit & Comparaison Toutes marques vs Même marque (`src/lib/product-matcher.ts`)
- **Bugs constatés sur les captures d'écran utilisateur** :
  1. `Beurre Gay Lea` ne comparait que Gay Lea chez Walmart (1 seul magasin) parce que `buildSmartSearchQueries` ne cherchait jamais `"beurre"` et `computeProductSimilarity` pénalisait toute marque différente à `0.1`.
  2. `Lanières ou pépites de poulet panées La Cage` était comparé à `IGA ESCALOPES OU LANIÈRES DE POITRINE DE POULET FRAIS @ 8,49 $/lb` parce que `search-taxonomy.ts` classait le mot `"lanières"` en `breaded_frozen` sans exclure `frais`/`escalopes`/`/lb`.
  3. `Shoppers Drug Mart` et `Pharmaprix` apparaissaient en doublon dans le comparateur.
  4. `NEILSON LAIT DE BEURRE 1 L` (babeurre liquide) contenait le mot `"beurre"` et s'infiltrait dans les comparables du beurre laitier.
  5. `Tropicana 325 ml @ 2,00 $` (`0,62 $/100ml`) battait faussement `Super C Tropicana 1,36 L @ 3,97 $` (`0,29 $/100ml` — plus de 2× moins cher au 100 ml !).
- **Architecture implémentée** :
  - **30+ familles strictes (`ProductFamily`)** : `dairy_butter` ≠ `flavored_butter` (ail/herbes) ≠ `vegan_butter` ≠ `margarine` ≠ `peanut_butter` ≠ `milk_dairy` (`lait de beurre` / `babeurre` / `ml`). `chicken_breaded_frozen` ≠ `chicken_breast_raw` ≠ `chicken_deli` ≠ `chicken_wings`. `orange_juice` ≠ `lemonade_drink` ≠ `apple_juice`.
  - **Clé composite dans `analytics.ts`** : `${canonicalMerchantKey}::${isSameBrand ? "same" : "cross"}` afin de conserver à la fois la meilleure offre toutes marques ET la meilleure offre même marque par bannière ; `ProductModal` déduplique ensuite à 1 ligne par bannière selon la case `[ ] Même marque seulement`.
  - **Classement intelligent au format** : dès que `hasFormatDifferences && hasUnitPrices` (ex. `325 ml` vs `1,36 L`, écart ≥ 35 %), `ProductModal` trie par défaut au **`$/100ml` ou `$/100g`**, couronne le vrai meilleur rapport qualité/prix et affiche un badge **`⚠️ Format différent`**.

### 3.3 Historique des prix : Recherche de sources externes & Statistique Canada (`src/lib/statcan-qc.ts`)
- **Pourquoi l'historique exact par SKU démarre doucement** : CirculaireQC vient d'être mis en ligne ; la table Supabase `price_snapshots` enregistre automatiquement les prix à chaque visite et chaque semaine via le cron GitHub Actions (`.github/workflows/sync-flyers.yml`). Les sites concurrents privés (Glouton, etc.) n'ont pas d'API publique ouverte.
- **Sources publiques étudiées** :
  - **Open Food Facts Open Prices (`prices.openfoodfacts.org`)** : évalué et écarté pour le Québec (couverture canadienne très clairsemée, beaucoup de champs nuls, majoritairement européen).
  - **Statistique Canada — Tableau officiel `18-10-0245-01` (« Prix de détail moyens mensuels pour certains produits », basé sur les vraies transactions caisses des détaillants canadiens depuis mars 2022)** : **EXCELLENT, gratuit, sans clé API, HTTP 200 en < 500 ms !**
    - Endpoint : `POST https://www150.statcan.gc.ca/t1/wds/rest/getDataFromCubePidCoordAndLatestNPeriods`
    - Corps JSON : `[{ "productId": 18100245, "coordinate": "5.<memberId>.0.0.0.0.0.0.0.0", "latestN": 12 }]` (`5` = **Québec**).
    - **~50 produits québécois déjà mappés** dans `src/lib/statcan-qc.ts` (ex. `17: Beurre 454g`, `8: Poitrines poulet/kg`, `4: Bœuf haché/kg`, `10: Bacon 500g`, `78: Saumon/kg`, `18: Fromage bloc 500g`, `20: Œufs 1 doz`, `62: Jus d'orange 2L`, `63: Café moulu 340g`, `96: Huile d'olive 1L`, `57: Pâtes 500g`, `84: Fraises 454g`, `110: Détergent lessive 4,43L`…).
    - **Conversion intelligente (`scaleStatCanPriceToTarget`)** : convertit `$/kg → $/lb` (`÷ 2.20462`) ou ajuste proportionnellement (`1,36 L` vs `2 L`) tout en refusant les distorsions extrêmes (`ratio < 0.35` ou `> 2.6`, ex. `325 ml` vs `2 L`).
    - **Cache 24 h** + timeout `3,5 s` + fallback silencieux `null`.
- **Bascule Graphique dans `ProductModal.tsx`** :
  - **`🌐 Marché QC`** : courbe multi-semaines CirculaireQC (dès ≥ 3 semaines) OU repère mensuel officiel **Statistique Canada Québec** menant au prix de cette semaine (`dataSourceMode: "statcan_augmented"`).
  - **`🏪 Chez [Magasin]`** : filtre strictement sur cette bannière (+ même marque) et trace le tarif régulier affiché en magasin + les relevés propres à cette bannière pour voir immédiatement s'il s'agit d'une vraie promo en magasin.

### 3.4 Correctif Costco rabais par paquet (`src/lib/costco.ts`)
- **Bug identifié sur la capture #3 (`Poitrine de poulet Costco @ 5,00 $ / -50 %`)** : les viandes vendues au poids chez Costco ont une légende CocoQuebec du type `"55503 POITRINE DE POULET DÉSOSSÉE SANS PEAU ($5.00 INSTANT SAVINGS EXPIRES ON 2026-12-04)"` sans prix total hors parenthèses. L'ancien code prenait alors `$5.00` (le rabais !) comme prix de vente et calculait `originalPrice = 5 + 5 = 10 $ (-50 %)`.
- **Correctif** : `parseCostcoCaption()` (exporté et testé dans `costco.test.ts`) détecte les rabais à l'intérieur ET à l'extérieur des parenthèses (`$5.00 INSTANT SAVINGS`, `-$5.00`, `$5.00 OFF AT REGISTER`). Sans prix de vente distinct, il définit `price = null`, `originalPrice = null`, `discountPercent = null`, `isRebateOnly = true`, `instantRebateAmount = 5`, `priceDisplay = "-5,00 $ / paq."`.
- **Protection des anciennes lignes Supabase** : `promos-engine.ts` (`isSuspiciousCostcoRebateRow`) filtre également les anciennes lignes Costco corrompues déjà enregistrées dans Supabase avant la V3.3. *(Optionnel en SQL Supabase si souhaité : `DELETE FROM price_snapshots WHERE merchant_name = 'Costco' AND sale_story ILIKE '%rabais instantan%' AND original_price = price * 2 AND price <= 8;`)*

### 3.5 Déterminisme & Clarté de l'onglet « Aubaines » (`promos-engine.ts`, `/api/promos`, `storage.ts`, `db.ts`, `PromosView.tsx`)
- **Cause du caractère aléatoire** : `getWeeklyRecordCandidatesStore` triait par `observed_at DESC LIMIT 750`. Chaque clic d'un utilisateur sur un circulaire insérait des lignes plus récentes qui éjectaient d'autres bannières hors de la fenêtre ! De plus `ensureSeeded` s'arrêtait dès 120 lignes même si Maxi/Super C/IGA/Metro manquaient.
- **Correctif complet** :
  1. Tri DB déterministe (`original_price DESC, price ASC, flyer_item_id ASC`) + **équilibrage round-robin par bannière** (`storage.ts` et `db.ts`).
  2. `/api/promos` garantit le seeding des **7 grandes épiceries QC** (`Maxi`, `Super C`, `IGA`, `Metro`, `Provigo`, `Walmart`, `Adonis`) + **cache serveur 15 min** par jeu de filtres (`?refresh=1` pour forcer) + enrichissement parallèle `$/100g` sur le top 16.
  3. Tri total déterministe à 7 clés (`surpriseScore`, `quickScore10`, `discountPercent`, `price`, `normalizedKey`, `merchant`, `id`) + plafond **max 3 offres par bannière** dans le Top 15 (verrouillé par test unitaire sur entrée inversée).
  4. `PromosView.tsx` allégé : **Podium Top 3**, **1 seule catégorie affichée à la fois** (au lieu de 5 grilles empilées), encadré dépliable *« Comment c'est classé »*, puces rapides par bannière et `weekLabel`.

---

## 4. État d'avancement

### ✅ Fait (V1 → V3.3 complète, testée & déployée)
- [x] **V1 → V2.4** : Circulaires QC en direct, lecteur plein écran Ultra-HD TMS, comparateur `$/100g` & `$/lb`, planificateur panier & simulateur Imbattable, scanner UPC caméra, Budget, synchro familiale temps réel Supabase, Costco Québec live.
- [x] **V3.0 (`#1`–`#11`)** : Encerclage rapide (`#1`), Filtre 8/10+ & Halal (`#2`), Recherche `/` dans circulaire (`#3`), Split-screen 2 circulaires (`#4`), Détecteur de pièges QC (`#5`), Raretés & Records (`#6`), Stockage & Congélation (`#7`), Calendrier saisonnier QC 12 mois (`#8`), Portefeuille cartes fidélité Code128/EAN13/QR (`#9`), Couponing net (`#10`), Ordre personnalisé des rayons (`#11`).
- [x] **V3.1 (`04f98c8`)** : Centre de Réglages (`⚙️`), 6 surfaces + 7 palettes + dispositions + backup JSON + persistance cloud `appearance`.
- [x] **V3.2 (`4238820`)** : 20 vrais logos officiels HD (`public/icons/logos/`), persistance URL au rafraîchissement `F5` (`url-nav.ts`), onglet Grandes Promos.
- [x] **V3.3 (`032ab81`, `cb698ce`, `6528cb0`)** : Interface allégée « Épuré », correctif Costco rabais au poids, moteur `product-matcher.ts` (30+ familles, Toutes marques vs Même marque), enrichissement `$/100g` parallèle, Statistique Canada QC (`18-10-0245-01`) + bascule graphique `🌐 Marché QC` vs `🏪 Chez [Magasin]`, onglet « Aubaines » 100 % déterministe.
- [x] **V3.4 (Session 12 — Pavé tactile MacBook + Plateforme de Connexion IA complète)** :
  - [x] **Navigation pavé tactile MacBook & écran tactile (`flyer-gestures.ts`, `FlyerPageCanvas.tsx`, `FlyerViewer.tsx`)** : zoom **strictement sur pincement** (`WheelEvent.ctrlKey`/`metaKey` sur Chrome/Firefox/Edge + événements natifs `gesturestart`/`gesturechange`/`gestureend` sur macOS Safari + pincement 2 doigts tactile), déplacement fluide à **2 doigts** (`deltaX`/`deltaY`) sans jamais zoomer par accident, protection `overscroll-none` (évite le retour arrière accidentel Safari/Chrome sur MacBook), recadrage doux (`clampPanOffset`) et recentrage auto en dézoomant à `100 %`.
  - [x] **Plateforme complète de Connexion IA (24 outils + 4 ressources MCP)** :
    - Serveur **MCP Streamable HTTP (JSON-RPC 2.0)** à `/api/mcp` (`initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, CORS `*`).
    - Passerelle **REST unifiée** `/api/ai/execute` + endpoints nommés `/api/ai/tools/[name]` + schéma **OpenAPI 3.1.0** `/api/ai/openapi.json` + `/llms.txt`.
    - Sécurité par profil : clé personnelle `cqc_<SYNC>_<32hex>` dans `extras_json.aiAccess` (zéro migration SQL), lookup O(1) par `syncCode`, comparaison `crypto.timingSafeEqual`, bascules `enabled` et `allowWrite` (lecture seule vs accès complet), masquage strict de `apiKey` dans les réponses outils.
    - Onglet **`🤖 Connexion IA (MCP)`** dans `SettingsModal.tsx` (raccourci dans `Plus ▾` bureau & mobile) : activation 1 clic + flush immédiat Supabase, copie JSON MCP / commande `claude mcp add` / OpenAPI / Prompt universel, et bouton **« Tester la connexion IA »** en direct.
  - [x] **Validation complète** : 85/85 tests unitaires (`npm test`, 23 suites), 0 erreur/warning ESLint, build Next.js 16 OK, tests E2E live MCP/REST/sécurité et tests E2E Chrome headless (`0` exception JS, pavé tactile + UI Connexion IA vérifiés).

### ✅ V3.5 — Plan QA complet exécuté (Lots 1 → 7, en production le 30 nov. 2026)
- [x] **Plan complet documenté et coché dans [`QA_PLAN_V35.md`](./QA_PLAN_V35.md)** suite au compte rendu QA exhaustif Bureau (Critique `#1`–`#6`, Majeur `#7`–`#18`, Moyen/Mineur `#19`–`#22`) + Mobile (`A1`–`A13`, `B14`–`B25`).
- [x] **Lot 1 (P0)** ✅ : Crash scanneur « Nutella 725g » (`BarcodeScannerModal.tsx` + `/api/barcode/[code]` + `ErrorBoundary.tsx` + `error.tsx` / `global-error.tsx`), bug `$/lb` vs `/kg` facteur `2,2×` (`pricing.ts`), tri comparateur multi-unités + tri note `/10` (`compare-sort.ts`), garde non alimentaire (`food-guard.ts`) & intention de recherche (`query-relevance.ts`).
- [x] **Lot 2 (P0)** ✅ : Fiabilité Planificateur (`planner-engine.ts` : intention souple, dimension `$/lb`/`$/100 ml`, enrichissement top 5, unités explicites, `Économie : +X $`, aperçu avant envoi) & note unifiée (`deal-score.ts` dans `analytics.ts`, Podium trié par note `/10`, Duel sur aubaines qualifiées).
- [x] **Lot 3 (P1)** ✅ : Déduplication (`dedupe.ts` : recherche canonique, grille, `SplitFlyerView`, favoris), refonte `classifyAisle` (priorités + `œ → oe`), « Avec os ? » seulement ≥ 60 % viandes, multipacks bière & zéro `$/100ml` non-food.
- [x] **Lot 4 (P1)** ✅ : Articles sans prix (`item-actions.ts`, `+ Rappel`), `formatSavings` `+4,02 $` vert, compteurs `restants/total`, Budget liste active / toutes, Aubaines « Voir tout », Halal ON/OFF + reset + bandeau, alertes pertinentes (`alert-matching.ts`) + vignettes `SafeThumb`.
- [x] **Lot 5 (P1)** ✅ : Lecteur responsive (`computeFlyerFitBox` + `ResizeObserver`), zoom conservé, préchargement P+1, repère zones, recherche mobile pleine largeur, `X / Y`, `↺ 100 %` ; StatCan 3 mois, cycle honnête, `/lb` ; nav mobile `Tournée` + `Plus` ; dégradés de défilement ; Vedettes alimentaires ; `StoreListsManager` dans Favoris.
- [x] **Lot 6 (P1/P2)** ✅ : `formatCAD` `\u00A0$`, titres Flipp traduits (`flyer-title.ts`), tri `FlyerGrid`, confirmations destructrices, `syncLinkedAt` (statut synchro honnête), `aria-label` (~45 boutons) & « Expert (Courbe escalier) ».
- [x] **Lot 7 (Validation)** ✅ : Rejeu E2E Playwright Bureau 1440×920 + Mobile iPhone 13 (47 vérifications) en local puis sur https://circulaire-qc.vercel.app/ ; 3 constats corrigés (`235e4ce`) : statut synchro faussement « lié » sur profil neuf, Subway dans les filtres, débordement horizontal mobile.

### ✅ V3.6 — Points QA restants après V3.5 (30 nov. 2026, fusionné dans `main` — commit de fusion `a41a0a0`)
Vérification point par point de la liste « Points restants après le plan QA V3.5 » (11 sections). Déjà réglé au Lot 3/5/6 et **revérifié dans le code** : questions « Affiner » propres à la catégorie (8), StatCan « 3 mois » = 3 derniers mois publiés, recherche du lecteur pleine largeur (A1), pagination `X / Y` (A4), « Largeur de l'interface » masquée sur mobile (A12), Favoris « Chargement… » (A8), « Toutes (N bannières · M circulaires) » (A13), « Expert (Courbe escalier) » au lieu de Keepa, panneau « Comment c'est classé » sans « zéro faux prix », suppression des tournées du Budget, Comparer 2 circulaires sur 2 épiceries par défaut. **Corrigé** :
- [x] **(1) Compteurs** : `listCounterTitle()` (`shopping-helpers.ts`) — nav « Ma liste », panneau latéral `restants/total` + infobulle, listes masquées `restants/total` ; lecteur « N articles » = articles uniques de la grille ; Duel « N offres alimentaires classées » (infobulle) ; « bannières alimentaires analysées » + heure de calcul (Aubaines) ; « Voir les 80 meilleures » quand la liste est tronquée ; **Planificateur : l'envoi groupé ne marque plus 10 Imbattables d'office** (case à cocher, `isPriceMatchEligible`) ; toast après « Actualiser » (`describeFlyerRefresh`).
- [x] **(2) Fiche / comparateur** : « Meilleur prix » via `cheapestOfferSummary()` (jamais un `$/lb` présenté comme un prix total) ; plage de poids (Ritz 162–212 g) → vraie fourchette « 1,65–2,15 $/100g », tri sur le plus petit format (plus de point milieu 187 g) ; cycle promo mesuré en vraies semaines ISO.
- [x] **(3) Doublons** : `collapsePriceVariants()` (`dedupe.ts`) dans la grille du lecteur ET `searchFlyerItems` — 1 carte par (circulaire, bannière, nom) au prix le plus bas + « Aussi 7,99 $ dans ce circulaire » ; prix unitaire retiré si écart ≥ ×2,5 au même format (mini-concombres 0,08 $/u) ; `buildFlyerOptions()` : libellés de circulaires toujours distincts (« circulaire n° 2 »), groupes Épiceries / Autres commerces.
- [x] **(4) Vedettes** : cause racine = Supabase présélectionnait les 250 articles **les moins chers** (`order price asc`) → bassin de 1 200 trié comme SQLite (`sortSnapshotDealCandidates`) ; en-tête listant les bannières réellement affichées.
- [x] **(5) Mobile** : indice « ↔ Page agrandie à 150 % : glisse pour voir les côtés » + bords en dégradé quand zoom > 100 % ; bouton zoom plein écran « ↺ 150 % » avec aria-label clair ; onglets Réglages en `flex-wrap` (IA / Données visibles) ; « Bannière (glisse →) » sur la rangée Aubaines.
- [x] **(6) Tri au 100 g** : `unitSortKey` convertit `perLb` → 100 g (Aurès 5,44 $/lb) ; intertitres par dimension dans le Comparateur (« Sans prix unitaire — non comparables au 100 g »).
- [x] **(7) Planificateur** : bloc « Cette semaine | Semaine prochaine » par article (« Pas encore publiée » / « Pas en spécial »).
- [x] **(9) Langue** : `fixRetailerTypos()` (`flyer-title.ts`) appliqué à la source Flipp (nom, description, histoire de vente) : REVOLN, PARNISH → panais, PEINES DE SAVON, ACCCESOIRES, ARTIFICAL, mmmeilleur, « beurre sale » → salé, Sante → Santé, sauts de ligne (« BEURRE\nLACTANTIA »). Collures « Sur0tournée », « 1preuves » : **non reproduites** dans Chrome (`innerText` correct) — le code source a bien les espaces ; probable artefact de l'outil de lecture du QA.
- [x] **(10) Fidélité** : aucune carte cochée par défaut (client + `storage.ts` / `db.ts` / `/api/profile` / `ai-tools.ts`) + explication sous les cartes.
- [x] **(11) Mineurs** : filtre « En avant-première (N) » dédié dans `FlyerGrid`.
- [ ] **Non traité (à faire)** : lenteur du chargement initial / 112 images au changement de page (perf), bas de page Budget « à moitié vide » (cosmétique), vraies fiches Open Food Facts et caméra réelle du scanneur (non testables sans accès réseau/caméra).
- Tests : `src/lib/__tests__/v36-qa-restants.test.ts` (13 tests) — `npm test` 186/186, lint 0/0, build OK ; Chrome headless bureau 1440×920 + iPhone 13 : 0 débordement, 0 exception JS (Flipp injoignable depuis l'environnement de cette session : vérif. live des données à refaire en production).

### ✅ V3.6.1 — Correctifs suite au retest de production du 30 nov. 2026 (soir) — fusionné dans `main` (commit de fusion `6b6f44b`)
Retest (`rapport-retest-circulaireqc-v35-v36-2026-11-30.md`) : 4/15 confirmés. **Cause principale : le service worker `public/sw.js`** servait les pages HTML ET les scripts en *stale-while-revalidate* avec un cache `circulaireqc-v1` jamais renommé (et un fichier `sw.js` jamais modifié → jamais mis à jour par le navigateur). Un navigateur ayant déjà visité le site exécutait donc l'ANCIENNE application, par URL (`/?tab=…`) : preuve dans le rapport, le texte « Les 7 grandes épiceries du Québec » retiré au Lot 2 était encore affiché. Vérifié sur l'API de production : bavette Maxi bien fusionnée (`priceVariants: [7,99 $]`), et le code client actuel exclut bien Revlon / Les Paul / plumeur / Subway.
- [x] **Service worker** : `CACHE_VERSION = "circulaireqc-v3.6.1"` (purge des caches `v1`), pages et API en **réseau d'abord**, cache d'abord seulement pour `/_next/static/*` (immuable). `PwaRegister.tsx` : `updateViaCache: "none"`, `registration.update()` et rechargement unique au `controllerchange`. Vérifié en Chrome (ancien SW → page périmée servie ; nouveau SW → cache `v1` purgé, page fraîche).
- [x] **Régression lecteur (retest 13)** : avec le zoom conservé (Lot 5), l'alignement « haut de page » passait par `clampPanOffset({ y: énorme })` dont la marge de 42 % décalait la page vers le bas → 804 px de décalage, 0 px visible (pages 2, 3 puis 1). Nouveau `topAlignedPan()` (`flyer-gestures.ts`). Rejoué avant/après en Chrome : 0 px → 625 px visibles ; clic produit → fiche.
- [x] **Prix unitaire faux dans la fiche** (3,49 $/lb → 0,35 $/100 g ; bavette 15,99 $/lb → 1,60 $/100 g) : l'endpoint détail Flipp omet le « /lb » et la mention « Rég. 60,99 $/kg » faisait croire à un prix au kilo. `stripRegularPriceMentions()` (`pricing.ts`) + priorité au `post_price_text` de la liste (`flipp.ts` enrichissement, `analytics.ts`) + l'unité « $/lb » de la liste fait foi dans `ProductModal`.
- [x] **Garde non alimentaire côté serveur** (`/api/search`) : l'API ne renvoie plus Revlon, guitare, savon, St. Ives, plumeur, Subway (recherche non alimentaire « savon » toujours permise).
- [x] **Note fiche ↔ grille (retest 6)** : la fiche affiche la note en **/10** (plus de /100) + « Note du circulaire : 9,2/10 → 7,4/10 ici, car un format équivalent est moins cher ailleurs » (`baseScore10`).
- [x] « Maxi et IGA en tête » → « … en comptent le plus cette semaine » (le podium est trié par note, le leader par nombre d'aubaines) ; recherche du lecteur par mots (`searchTextMatches` : « mini-concombre » trouve « MINI CONCOMBRES ») ; coquilles aussi corrigées dans la marque (« REVOLN ») ; `role="dialog"` sur la fiche produit.
- Non reproduits avec le code actuel (ancien client servi par le cache) : Halal ON/OFF + remise à zéro, Planificateur (cartes, bloc semaine, case Imbattable, économies `+`), « + Rappel », preuve Imbattable de la rangée Maxi, pastilles `(0)`, Aubaines « Voir tout », « 7 grandes épiceries », Revlon/guitare en Précision stricte. **À retester après déploiement** (une première visite peut encore montrer l'ancienne version ; la suivante est à jour).
- Tests : `v361-retest.test.ts` (15) → 201/201, lint 0, build OK.

### ✅ V4 — Refonte Studio Circulaire (Combo B + D), Zoom Multi-Accessoires GPU, Mes Favoris (Combo #2 + #1 + #3), Clarté Temporelle & Spéciaux Jours Limités (1 déc. 2026)
- [x] **Zoom & Navigation Multi-Accessoires 60/120 fps (`flyer-gestures.ts`, `FlyerPageCanvas.tsx`, `SettingsModal.tsx`)** :
  - Mode **`Auto`** par défaut mémorisé **localement par appareil** (`localStorage` `circulaireqc_flyer_device_nav_v1`, jamais écrasé par la synchro cloud) : **Souris PC → Mode B** (molette zoome fluidement sous le curseur + inertie), **Trackpad MacBook → Mode A** (2 doigts = pan X/Y, pincement = zoom continu), **Téléphone → Mode A** (pincement + 1 doigt + **zoom 1 main** double-tap maintenu + glisser haut/bas).
  - Animation GPU `requestAnimationFrame` avec inertie et commit haute résolution au repos + sélecteur 1 clic dans la barre studio + panneau complet dans `⚙️ Réglages → Épicerie & Lecteur`.
- [x] **Refonte Page Circulaire Studio — Combo B + D (`FlyerViewer.tsx`, `FlyerInspectorPanel.tsx`)** :
  - Rail éditorial gauche pliable (B) avec identité bannière, badge validité/semaine, sections de pages auto-nommées (`P.1 · Vedettes`, `P.2 · Viandes`, `P.3 · Boissons`…), surlignage `🔥 Top Promos 8+` / `🌙 Halal`, `✏️ Encercler`, `◫ Split 2`, `▦ Grille`.
  - Dock droit double onglet (D) intégré (`🛒 Ma Liste` / `📊 Inspecteur`) disponible même en plein écran : cliquer un produit ouvre sa fiche latérale sans masquer le circulaire (anatomie, timing, jauge 90 j, comparaison live, `+ Liste`, `⚖️ Imbattable`, `★ Suivre`, lien fiche complète). La barre externe d'`AppShell` se masque automatiquement quand `FlyerViewer` est ouvert (zéro double liste).
- [x] **Nouvelle section phare « ⭐ Mes Favoris » — Combo #2 + #1 + #3 (`FavoritesView.tsx`, `ProductReferenceImage.tsx`, `/api/product-image`)** :
  - Promue en **onglet principal** sur Bureau (5 onglets Épuré) et Mobile (barre inférieure) + option d'onglet de démarrage dans Réglages.
  - Vue par défaut = **Tableau de veille rapide (#2)** avec photos studio de référence (cascade Open Food Facts Canada → URL perso → Flipp → emoji studio), verdict achat instantané, meilleur prix + `$/can.` / `$/100 ml` / `$/100 g`.
  - Clic sur une ligne → **Fiche détaillée (#1)** (colonne droite bureau / feuille mobile) avec jauge prix style Google Flights/Hopper, sparkline 90 j, filtres de formats dynamiques (ex. Red Bull Pack 4 / 12 / 24 / Unitaire), éditeur prix cible/catégorie/photo, **Garde-manger intelligent (#3)** (`En stock` / `Bientôt vide` / `Acheté ✓`, collections + bouton « Ajouter toutes les aubaines »), et bannières favorites + `StoreListsManager` conservés.
- [x] **Clarté temporelle & Spéciaux à jours limités (`offer-timing.ts`, `FlyerGrid.tsx`, `CompareView.tsx`, `PromosView.tsx`, `alert-matching.ts`, `FlyerPageCanvas.tsx`)** :
  - Filtres globaux **`🟢 En cours` | `🟣 Semaine prochaine` | `📋 Tous`** partout + sélecteur multi-circulaires groupé par validité (`⭐ Circulaire régulier`, `🔮 Semaine prochaine`, `⚡ Offre éclair`, `📖 Cahier spécial`).
  - Détection calendaire fuseau Québec (`America/Toronto`) des offres limitées (Pharmaprix `Sam.–dim. seulement` / `2 jours seulement`, Super C `Samedi seulement`, dates texte `du 5 au 7 déc.`) : les offres expirées sont **automatiquement masquées** des meilleurs prix (Favoris, Comparer, Aubaines, Grille) et grisées `⛔ Terminé` sur le canevas visuel.
- [x] **Anatomie & Catégorisation produit approfondie (`product-anatomy.ts`, `pricing.ts`, `product-matcher.ts`, `query-relevance.ts`)** :
  - +60 marques QC (150+ au total dont Red Bull, Monster, Guru, Celsius, Bubly, Perrier, Lay's, Doritos…), +17 familles (`energy_drink`, `sparkling_water`, `soft_drink`, `chips_snacks`…), extraction exacte des multipacks (`packCount`, `containerType`, `perContainerBadge` ex. `1,75 $/can.`), pertinence stricte `Red Bull` vs `boisson énergisante`.
- [x] **3 Bonus validés** :
  - **Bonus #1** : Badges d'expiration / à venir / jours limités directement dans `ShoppingListView` (`Ma Liste`).
  - **Bonus #2** : Bouton `★ Suivre` partout (`FlyerInspectorPanel`, `FlyerViewer`, `CompareView`, `PromosView`, `ProductModal`, `BarcodeScannerModal`).
  - **Bonus #3** : Cache Service Worker passé à `circulaireqc-v4.0.0`, 14 nouveaux tests unitaires (`v4-overhaul.test.ts` → **215/215 pass**), `npm run lint` **0/0**, `npm run build` OK, **29/29 vérifications Playwright** Bureau 1440×920 + Mobile 390×844 (0 débordement, 0 exception JS).

### ✅ V4.2 — Correctifs terrain majeurs : Safe Browsing, Photos verrouillées multi-appareils, Comparaison large Beurre/Lait/Poulet & Refonte Aubaines Hybride (3 déc. 2026)
- [x] **Durcissement Google Safe Browsing & Transparence (`next.config.ts`, `src/app/robots.ts`, `public/.well-known/security.txt`, `src/app/layout.tsx`, `LoyaltyWalletModal.tsx`, `AppShell.tsx`)** :
  - En-têtes HTTP de sécurité (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy: camera=(self), payment=(), geolocation=(), microphone=(), usb=()`), `robots.ts` (`Allow: /`, `Disallow: /api/`), `public/.well-known/security.txt` (RFC 9116), support `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, pied de page indépendant explicite (non affilié aux bannières, zéro mot de passe/NIP/paiement).
  - `LoyaltyWalletModal.tsx` : suppression du faux numéro 16 chiffres style carte bancaire (`6032 2000 1234 5678`), ajout `autoComplete="off"`, `data-lpignore="true"`, `data-1p-ignore="true"`, `data-form-type="other"` et mention non bancaire explicite.
- [x] **Photos Favoris 100 % stables, verrouillées & synchronisées sans écrasement (`types.ts`, `staple-images.ts`, `profile-sync.ts`, `api/image-proxy/route.ts`, `api/product-image/route.ts`, `ProductReferenceImage.tsx`, `FavoritePhotoPickerModal.tsx`, `AppShell.tsx`, `db.ts`, `storage.ts`, `api/profile/route.ts`)** :
  - **Cause racine multi-appareils éliminée** : `AppShell.tsx` appelait `setHydrated(true)` avant la fin du `GET /api/profile`, déclenchant un `PUT` à 600 ms qui écrasait les photos du PC A avec le `localStorage` périmé du PC B. Désormais : garde `cloudSyncReadyRef`, `mergeHydratedProfiles()`, réconciliation serveur `reconcileProfileWrite()` (`clientUpdatedAt` + horodatage `photoUpdatedAt` + `referenceImageLocked`) et flush `commitProfileImmediately(..., { keepalive: true })` à 0 ms dès qu'une photo ou un favori change.
  - **Zéro perte d'image copiée du Web** : `/api/image-proxy` (SSRF-safe HTTPS public uniquement, max 5 Mo) permet à `FavoritePhotoPickerModal` de ré-encoder les images externes collées (`Ctrl+V` image, HTML `<img src>`, ou URL) en **WebP permanent** via `<canvas>` (immunité totale contre les hotlink 403 et URLs expirées).
  - **Banque de base hors-ligne intégrée** : `src/lib/staple-images.ts` fournit **24 visuels studio SVG locaux** (Lait, Lait sans lactose, Beurre 454 g, Œufs, Fromage, Poulet pané, Red Bull, Monster, Pepsi, Lave-glace…) + nettoyage `buildCleanProductPhotoQueries()` pour Open Food Facts + cascade déterministe à 5 niveaux + badge **`Ma photo ✓`**.
- [x] **Comparaison multi-magasins élargie Beurre / Lait / Poulet (`favorite-filters.ts`, `product-matcher.ts`, `query-relevance.ts`, `api/search/route.ts`, `FavoritesView.tsx`, `AppShell.tsx`)** :
  - `resolveFavoriteComparisonPlan()` détecte automatiquement la famille alimentaire même sur un titre brut de circulaire (`BEURRE LACTANTIA, 454 G` → `beurre`, `LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L` → `lait`, `LANGUETTES... POULET FLAMINGO` → `pepites poulet`), tout en gardant les marques pures (`Red Bull`, `Monster`) strictes.
  - `/api/search?broad=1&label=...` lance les requêtes élargies en parallèle + enrichit les 24 premières offres ; `FavoritesView` offre l'édition directe du *Nom affiché* + *Mot-clé comparé* et affiche un pont automatique **`🟣 Déjà annoncé pour la semaine prochaine`** quand `🟢 En cours` contient `≤ 2` offres.
  - Garde-fous matcher affinés en direct sur `H1G2T4` : exclusion biscuits/bûches crème au beurre (`dairy_butter`), Nutella/lait de poule/Parmigiano (`milk_dairy`, tout en gardant `LAIT OU LAIT AU CHOCOLAT`), jouets `Monster Jam` (`monster`), priorité poulet pané avant ailes sur les combos St-Hubert.
  - Résultats en direct `H1G2T4` : **Beurre** `1 → 11–24 offres`, **Lait** `0 → 13–50 offres`, **Poulet Flamingo** `1 → 5–7 offres`.
- [x] **Refonte « 🔥 Aubaines » Hybride Glouton + SOSCuisine (`pricing.ts`, `promos-engine.ts`, `api/promos/route.ts`, `PromosView.tsx`, `db.ts`, `storage.ts`)** :
  - `collectLiveCoreGroceryItems()` charge directement jusqu'à 2 circulaires actifs + 2 avant-premières par grande bannière QC (un cahier secondaire comme Super C Noël `8249662` ne bloque plus le circulaire hebdomadaire `8249653` de 284 articles).
  - Rejet strict du marchand fantôme `"Circulaire"` (`promos-engine.ts`, `db.ts`, `storage.ts`) ; reconnaissance Page 1 (`isFrontPage` + `frontPageSpotlights`) ; scoring `inferLbForScore` pour les viandes/fruits en vrac et « format familial » sans prix barré ni `/lb` dans le titre Flipp ; catalogue équilibré jusqu'à **480 aubaines** (clic sur une enseigne puise dans `allGreatDeals`).
  - Nouvelle UI 3 sections dans `PromosView.tsx` : (1) *« ⭐ Tes produits favoris en aubaine »*, (2) *« 🔥 Vedettes Page 1 par épicerie »* (8 grandes bannières avec bouton `Circulaire`), (3) catalogue complet par enseigne/rayon.
  - Résultats en direct `H1G2T4` : **449 aubaines vérifiées** sur 3 452 offres (**Super C passe de `2` à `51` aubaines**, Maxi `58`, Adonis `52`, IGA `45`, Metro `37`, Provigo `33`, Walmart `34`), **0** marchand fantôme `"Circulaire"`.

### ✅ V4.3 — Navigation « Aperçu d'offre » universelle, saut précis dans le circulaire & retour exact (4 déc. 2026, fusionné dans `main` — commit de fusion `9f2f3c6`)
Demande utilisateur : pouvoir cliquer sur n'importe quelle offre suggérée/comparée (inspecteur, fiche produit, Favoris, Comparer, Aubaines, Ma liste), voir exactement l'offre (photo, quantité, format, détails), être amené **exactement à l'endroit** où elle est imprimée dans le circulaire, puis revenir facilement. Inspiré de Flipp / Google Shopping / Amazon (aperçu rapide en carrousel + fil de retour).
- [x] **Moteur pur `src/lib/offer-navigation.ts`** : forme unique `OfferPeek` (depuis `FlyerItem`, `ComparableOffer`, `ShoppingListItem`), `describeOfferFormat()` (« 12 × 355 ml », « Vendu au poids », « Format non précisé dans le circulaire »), `compareOfferToReference()` (verdict honnête **au 100 g / 100 ml** quand les formats diffèrent, au prix total seulement si même format, sinon « Format différent »), `explainOfferMatch()` (« Pourquoi cette suggestion ? » : famille, marque, format, variantes → *Correspondance exacte* / *Produit équivalent — détails à vérifier* / *Produit apparenté*), `resolveFlyerPageIndex()`, points de retour `NavReturnPoint`, `stepCarouselIndex()`.
- [x] **Nouvel overlay `src/components/OfferQuickLook.tsx` (Aperçu d'offre)** : portail plein écran `z-[80]` au-dessus de la fiche produit ; **grande photo** zoomable, rabais + note /10, carrousel ← → / balayage mobile + bande de vignettes de toutes les offres, prix + prix régulier + économie, encadré **Quantité & format**, encadré **vs produit de départ** + raisons d'identification, validité, description détaillée (`/api/item/{id}`, mise en cache), pièges ; barre d'actions : **Voir dans le circulaire · p. N** (page exacte pré-calculée), + Ma liste, Suivre, Historique & comparaison (ouvre `ProductModal`), site du magasin.
- [x] **Saut précis dans le circulaire (`FlyerViewer.tsx`, `FlyerPageCanvas.tsx`)** : `initialFocus` (page résolue par la position de l'article), mode visuel forcé, **zoom auto centré sur l'article** (`autoCenterItemId` → `centerOnItem`), pastille « 📍 C'est ici » + halo 9 s, inspecteur ouvert sur l'article (bureau), barre de contexte `flyer-context-bar` (Retour · {origine}, puce de l'article ciblé + bouton Détails).
- [x] **Retour exact** (`AppShell.tsx`) : point de retour (circulaire + page + article inspecté, ou onglet + favori sélectionné) restauré par le bouton « Retour · … », le bouton ← du lecteur ET le bouton Précédent du navigateur, avec **réouverture de l'Aperçu d'offre** et de la fiche produit d'origine.
- [x] **Partout cliquable** : inspecteur (rangées concurrentes cliquables avec vignette 56 px + logo, delta au 100 g, « Autre format », « Voir les N offres »), `ProductModal` (rangées magasins cliquables, photos 64–80 px, bouton 📍 et « Voir dans le circulaire »), `FavoritesView` (« Prix partout » + semaine prochaine : photos 64–72 px, carrousel, bouton Circulaire), `CompareView` (cartes → carrousel de tous les résultats, bouton 📍), `PromosView` (bouton 📍 sur podium/cartes), `ShoppingListView` (bouton Circulaire).
- [x] **Lien profond** `?flyer=ID&item=ID` (`url-nav.ts`, `itemId`) : partageable, ouvre directement l'article ciblé.
- [x] **Tests** : `src/lib/__tests__/v43-offer-navigation.test.ts` (26 tests : conversions, formats, piège Tropicana 325 ml vs 1,36 L au 100 ml, explications, page exacte, carrousel, lien profond, garde-fous d'intégration). Audit Playwright (API simulées, Flipp injoignable depuis le bac à sable) Bureau 1440×900 + Mobile 390×844 : lien profond → inspecteur → Aperçu → saut Super C p. 3 → Retour Maxi p. 2 avec Aperçu rouvert → Précédent navigateur OK, 0 erreur JS, 0 débordement horizontal.

### 📋 Pistes d'amélioration ultérieures (V4.4+)
- [ ] **Nettoyage SQL ponctuel dans Supabase** : exécuter le `DELETE` mentionné en §3.4 pour purger définitivement les anciennes lignes Costco `$5` antérieures à V3.3 (et éventuellement `DELETE FROM price_snapshots WHERE lower(merchant_name) = 'circulaire';` déjà filtrées côté code).
- [ ] **Mise à jour des poids enrichis dans Supabase** : dans `storage.ts` (`recordPriceSnapshotsStore`), envisager un `upsert` mettant à jour `per_100g` / `per_100ml` / `unit_badge` lorsqu'une ligne existante avait `unit_badge IS NULL` et vient d'être enrichie via `/flipp/items/{id}`.
- [ ] **Aperçu d'offre** : ajouter un bouton « Partager » (lien profond `?flyer=&item=` déjà prêt) et un mode « Comparer côte à côte » 2 offres dans l'Aperçu.
- [ ] **V4.4+** : Notifications Web Push VAPID (alertes prix cibles), Supabase Realtime WebSockets, optimisation progressive des images au changement de page.

---

## 5. Pièges connus (À lire absolument avant de coder !)
1. **`node:sqlite` (Node 22+)** : Utilisé en local / fallback sans compilation native. Sur Vercel sans Supabase, la DB bascule dans `/tmp/circulaireqc.db`.
2. **React 19 ESLint (`react-hooks/set-state-in-effect`, `react-hooks/refs`, `react-hooks/purity`)** : Ne jamais appeler `setState` de façon synchrone dans un `useEffect`, ni écrire dans un `.current` de ref pendant le rendu, ni appeler `Date.now()` directement dans le rendu (utiliser `useState(() => Date.now())`).
3. **Flipp `/flipp/items/{id}`** : Le champ prix s'appelle `current_price` (et non `price`), et le lien direct marchand s'appelle `ttm_url`. L'endpoint `/items/search` omet `description` (où sont les poids `454 g`, `1,36 L`) — toujours utiliser `enrichFlyerItemsWithDetails()` pour les comparaisons et aubaines.
4. **Tuiles Wishabi & Navigation Multi-Accessoires (`FlyerPageCanvas.tsx` / `flyer-gestures.ts`)** : OpenLayers TMS bottom-up. Les animations GPU utilisent `requestAnimationFrame` puis commettent la résolution native au repos (`res = 1.0`). En mode `Auto`, l'heuristique distingue molette crantée souris PC (`deltaX === 0 && Math.abs(deltaY) >= 80 && Number.isInteger(deltaY)`) du pavé tactile MacBook (2 doigts = pan X/Y, pincement `ctrlKey: true` / Safari `GestureEvent` = zoom). Toujours conserver `overscroll-none`.
5. **Modaux en mode plein écran** : Toujours utiliser `createPortal(..., document.fullscreenElement ?? document.body)` dans `ProductModal`, `PriceMatchSheet`, `LoyaltyWalletModal`, `SettingsModal` et `BarcodeScannerModal`.
6. **URLs HTTP Wishabi** : Toujours normaliser via `normalizeHttpsUrl()`.
7. **Supabase `42501 permission denied`** : Nécessite `GRANT ALL ON TABLE ... TO service_role` + `GRANT USAGE, SELECT ON ALL SEQUENCES ... TO service_role` (`supabase/schema.sql`).
8. **Faux positifs d'historique & comparables** : Toujours filtrer par `ProductFamily` + `prepForm` (`product-matcher.ts`) et clôture de prix/unitaire. Attention aux pièges linguistiques français :
   - `"lanières"` apparaît dans `"ESCALOPES OU LANIÈRES DE POITRINE DE POULET FRAIS"` (cru frais `/lb` ≠ lanières panées surgelées !).
   - `"beurre"` apparaît dans `"LAIT DE BEURRE"` (babeurre liquide en litres ≠ beurre laitier !), `"beurre à l'ail"`, `"beurre d'arachide"`, `"croissants au beurre"`, `"biscuits au beurre"`, `"bûches crème au beurre"`, cosmétiques (`Revlon beurre à lèvres`, `beurre de karité`), instruments (`Gibson Les Paul crème au beurre`).
   - `"lait"` apparaît dans `"Nutella"`, `"lait de poule"`, `"Parmigiano Reggiano au lait de vache"` (à exclure), mais `"LAIT OU LAIT AU CHOCOLAT"` (combo IGA/Québon) DOIT être accepté !
   - `"monster"` apparaît dans les jouets `"Monster Jam 1:64"` chez Walmart (exclu via `query-relevance.ts` + `product-matcher.ts`).
   - `"sélection"` apparaît dans `"variétés sélectionnées"` (ne pas confondre avec la marque maison Metro/Super C `Selection` !).
9. **Logos de bannières flous Flipp** : Toujours passer par `resolveHighResBannerLogo(merchantName, fallbackUrl)` (`src/lib/search-taxonomy.ts`) relié aux **20 vrais logos officiels** dans `public/icons/logos/`.
10. **Costco Québec (`src/lib/costco.ts`)** : IDs circulaires `>= 990000000`, IDs articles `880000000..989999999`. **Toujours utiliser `parseCostcoCaption()`** : si aucun prix de vente n'existe hors parenthèses / hors mentions `INSTANT SAVINGS` / `OFF`, c'est un article **vendu au poids avec rabais par paquet** (`price = null`, `isRebateOnly = true`, JAMAIS `price = savingsAmount`).
11. **Accords féminins/pluriels en français dans les regex** : Utiliser `desossee?s?`, `poitrines?`, `framboises?`, `fraises?`, `mures?`, `hachee?s?`, `biscuits?`, `buches?` avec `\b`.
12. **Surfaces claires protégées en mode Sombre / OLED** : Conserver `.qc-keep-light` sur `PriceMatchSheet`, codes-barres `LoyaltyWalletModal`, QR `SettingsModal`, photos de référence `ProductReferenceImage` et vitrines logos (`FlyerGrid`, `PromosView`).
13. **Ne jamais passer `row.unit_badge` dans `parseNormalizedUnit()`** : Un badge déjà calculé (`1,09 $/100g`) ferait croire que le prix total est un prix `/100g`.
14. **Ordre déterministe dans `/api/promos` et `storage.ts`** : Ne jamais trier la fenêtre de candidats sur `observed_at DESC` (car chaque visite modifie `observed_at` et fait tourner les résultats de façon aléatoire). Utiliser un tri déterministe + équilibrage round-robin par bannière.
15. **Doublons de bannières bilingues Flipp** : Flipp renvoie parfois `Shoppers Drug Mart` ET `Pharmaprix`, ou `Giant Tiger` ET `Tigre Géant` pour un même code postal québécois. Toujours passer par `canonicalizeQuebecMerchant()` / `merchantCanonicalKey()`.
16. **Statistique Canada (`statcan-qc.ts`)** : Ne jamais extrapoler un format individuel (`325 ml`) contre un contenant familial StatCan (`2 L`) : garder la garde `ratio >= 0.35 && ratio <= 2.6`.
17. **Séparation client/serveur pour les clés IA** : `src/lib/ai-key.ts` utilise uniquement Web Crypto (`globalThis.crypto.getRandomValues`) et peut être importé dans les Client Components (`SettingsModal.tsx`), tandis que `src/lib/ai-auth.ts` utilise `node:crypto.timingSafeEqual` + `storage.ts` et reste strictement serveur.
18. **Ne jamais exposer `aiAccess.apiKey` dans les sorties outils IA** : `sanitizeProfileForAiOutput()` masque toujours la clé secrète ; de plus, les outils IA en lecture seule ne doivent pas muter `updatedAt` afin de ne pas déclencher inutilement le rafraîchissement 6 s de `AppShell.tsx`.
19. **Flush immédiat sur modification critique (`AppShell.tsx`)** : Utiliser `commitProfileImmediately(..., { keepalive: true })` pour les photos/favoris et le flush immédiat sur `onUpdateAiAccess` afin qu'un `F5` ou changement d'ordinateur immédiat trouve toujours la dernière version dans Supabase.
20. **Pièges découverts par l'audit QA du 30 nov. 2026 (✅ tous corrigés en V3.5 — voir `QA_PLAN_V35.md`)** :
    - `pricing.ts` (`parseNormalizedUnit`) : Flipp envoie `postPriceText = "LB"` sans `/`, ce qui faisait rater la branche `/lb` et tomber sur `/kg` dans `description` (erreur facteur `2,20462×`).
    - `pricing.ts` (`classifyAisle`) : normalisait NFD sans `œ → oe` (classait `Œufs` en `Autres`) et testait `Fruits & légumes` avant `Pharmacie & maison` / `Garde-manger`.
    - `BarcodeScannerModal.tsx` : accédait à `result.offers.length` même quand `/api/barcode/[code]` renvoyait une erreur `{ error }` sans champ `offers`.
    - `formatCAD` utilisait un espace sécable (`" "`) au lieu de `"\u00A0"`, coupant `4,77` et `$` sur 2 lignes en mobile.
21. **Cycles d'import (V3.5)** : `food-guard.ts` ne doit importer QUE `pricing.ts` ; `query-relevance.ts` est le seul module qui combine `product-matcher` + `search-taxonomy` + `food-guard`. `product-anatomy.ts` n'importe que `pricing.ts`, `product-matcher.ts` et `types.ts` (aucun cycle).
22. **Prix au poids (V3.5)** : `parseNormalizedUnit` arbitre `/lb` vs `/kg` PAR LA VALEUR quand le texte contient l'équivalent légal (`6,28 $/kg` ≈ `2,85 × 2,2046`) et traite un jeton `lb`/`lbs` isolé (non précédé d'un nombre) comme un prix à la livre. « 2 lb » précédé d'un nombre reste un poids. Garder le test d'invariant `perLb / per100g ≈ 4,5359`.
23. **Tri comparateur (V3.5)** : ne jamais trier sur `a.price - b.price` brut ni sur `per100g ?? per100ml ?? perUnit` mélangés — toujours passer par `sortCompareItems()` (`compare-sort.ts`).
24. **Note d'aubaine (V3.5)** : ne jamais réintroduire une formule de score parallèle dans `analytics.ts` — toujours partir de `estimateQuickDealScore10` via `computeUnifiedDealScore()` (`deal-score.ts`). Le Podium et le Top sont triés par `quickScore10` (note AFFICHÉE) en clé primaire.
25. **Planificateur (V3.5)** : filtrer avec `filterPlannerOffers()` (garde + intention souple) et trier avec `sortPlannerOffers()` ; les intentions acceptent `requires` / `excludes` (ex. lait ≠ « lait de beurre », cheddar requis). Les descriptions Flipp peuvent contenir de vraies coquilles (« Beurre Compliments 545 g » chez Bonichoix) : ce n'est pas un bug de parsing.
26. **Bannières canoniques (V3.5)** : `searchFlyerItems` renvoie désormais `merchant = canonicalizeQuebecMerchant(...)` (« Pharmaprix », « Club Entrepôt »). Toute comparaison de favoris / listes de magasins doit passer par `merchantCanonicalKey()` et non par `merchantId` ou `toLowerCase()`.
27. **Rayons (V3.5)** : l'ordre de `classifyAisle` est volontaire (non-food → glacé → surgelés → beurre → garde-manger → boissons → laitiers → boulangerie → viandes → fruits & légumes). Ne jamais tester les fruits & légumes en premier ; « the » seul n'est PAS du thé (titres bilingues « … | THE BEST »).
28. **Unités non alimentaires (V3.5)** : `NON_FOOD_UNIT_GUARD` (dans `pricing.ts`) court-circuite `parseNormalizedUnit` vers `parseCountUnit` ; ajouter ici tout nouvel article non alimentaire qui affiche un faux `$/100 ml`.
29. **Boutons d'action (V3.5)** : ne jamais recalculer « Imbattable possible ? » avec `merchant.toLowerCase() !== priceMatchStore` — toujours `isPriceMatchEligible()` (`item-actions.ts`) qui gère prix nul, rabais par paquet et bannières canoniques. Les économies s'affichent avec `formatSavings()` (toujours `+`, vert).
30. **Lecteur (V3.5)** : `baseFitW/H` viennent de `computeFlyerFitBox()` (ResizeObserver) — ne jamais remettre de tailles figées. Le zoom est conservé entre pages via `initialZoom` + alignement haut dans un `requestAnimationFrame` (jamais de `setState` synchrone dans l'effet). Le préchargement P+1 crée des `new Image()` après 1,2 s, sans état React.
31. **Typographie (V3.5)** : `formatCAD` renvoie `4,77\u00A0$` (espace INSÉCABLE). Les tests doivent attendre `\u00A0` ; ne jamais construire un montant à la main avec `" $"` (test de garde dans `v35-lot6.test.ts`).
32. **Synchro (V3.5)** : `syncLinkedAt` (extras_json) est la seule source du statut « Synchronisé multi-appareils ✓ ». Tout nouveau champ de profil doit être ajouté à `storage.ts` (lecture + écriture), `db.ts` (`ProfileExtras` + lecture + écriture) ET `/api/profile` PUT, sinon il est perdu au prochain aller-retour.
33. **Synchro — écho de sa propre sauvegarde (V3.5 Lot 7)** : le serveur réécrit `updatedAt` à chaque `PUT /api/profile`, donc le sondage 6 s voit TOUJOURS un profil « plus récent » après sa propre sauvegarde. Ne jamais en déduire une modification distante sans comparer `profileContentFingerprint()` (AppShell).
34. **Largeur mobile (V3.5 Lot 7)** : toute nouvelle rangée d'outils doit être `flex-wrap` (un `<select>` ajouté dans `FlyerGrid` rendait la page large de 481 px sur un écran de 390 px). Vérifier `document.documentElement.scrollWidth === clientWidth` à 390 px.
35. **Variantes de prix (V3.6)** : `collapsePriceVariants()` ne s'applique qu'aux LISTES (grille du lecteur, recherche) — jamais aux zones cliquables du circulaire visuel. La clé inclut `flyerId` : deux circulaires d'une même bannière ne sont jamais fusionnés.
36. **Vedettes (V3.6)** : ne jamais remettre `.order("price", { ascending: true })` sur le bassin Supabase de `getTopWeeklyDealsStore` — trier en JS avec `sortSnapshotDealCandidates()` (même ordre que SQLite).
37. **Meilleur prix (V3.6)** : toujours `cheapestOfferSummary()` (`compare-sort.ts`) ; ne jamais faire `Math.min(...prices)` sur des offres qui mélangent `$/lb` et emballages.
38. **Coquilles détaillants (V3.6)** : n'ajouter dans `RETAILER_TYPOS` que des fautes CERTAINES (mot inexistant en FR et EN) ; « Sale » n'est corrigé qu'après beurre / non / légèrement / demi / caramel / craquelins.
39. **Heredoc + `$1` dans Bash (outillage)** : un heredoc contenant `$1`/`$2` peut être bloqué par la garde de sécurité de Claude Code ; écrire ce genre de code avec l'outil Edit/Write.
40. **Service worker (V3.6.1 / V4.2)** : jamais de stale-while-revalidate sur les pages HTML. Toute modification majeure ou de stratégie de cache = nouveau `CACHE_VERSION` dans `public/sw.js` (actuellement **`circulaireqc-v4.3.0`**).
41. **Alignement de page (V3.6.1)** : ne jamais demander « le plus haut possible » à `clampPanOffset` (marge de 42 %) ; utiliser `topAlignedPan()`.
42. **Prix régulier ≠ unité (V3.6.1)** : l'endpoint détail Flipp `/flipp/items/{id}` n'a pas de `post_price_text` ; « Rég. X $/kg » ne doit jamais fixer l'unité du prix courant (`stripRegularPriceMentions`).
43. **Préférences zoom par appareil (V4)** : `circulaireqc_flyer_device_nav_v1` (`flyer-gestures.ts`) ne doit JAMAIS être inclus dans `UserProfileState` / Supabase Sync afin que le PC bureau (Souris B), le MacBook (Trackpad A) et le téléphone (Tactile A) gardent chacun leur réglage sans s'écraser.
44. **Double panneau « Ma Liste » dans `FlyerViewer` (V4)** : `FlyerViewer` intègre son propre dock droit double onglet (`Ma Liste` + `Inspecteur`). `AppShell.tsx` DOIT masquer `showSidePanel` (et son bouton d'en-tête) lorsque `isFlyerViewerOpen` est vrai.
45. **Jours limités fuseau Québec (V4)** : `offer-timing.ts` calcule toujours la date civile en `America/Toronto` (`toQuebecCalendarDate`) et fait confiance à `matchesOfferTimingFilter(timing, filter, includeExpired)` pour exclure automatiquement les spéciaux expirés (ex. Pharmaprix fin de semaine le lundi) des meilleurs prix actifs.
46. **Zéro migration SQL pour `FavoriteProduct` V4/V4.2** : `storage.ts` sérialise `favorite_products_json: profile.favoriteProducts ?? []` tel quel dans Supabase/SQLite, donc tous les champs optionnels (`category`, `referenceImageUrl`, `referenceImageLocked`, `autoImageUrl`, `photoUpdatedAt`, `pantryStatus`, `lastPurchasedAt`…) synchronisent immédiatement sans modifier `supabase/schema.sql`.
47. **Race d'hydratation Cloud (V4.2)** : Ne JAMAIS laisser `useEffect([profile, hydrated])` envoyer un `PUT /api/profile` avant que le `GET /api/profile` initial ait réconcilié l'état distant (`cloudSyncReadyRef`). Toujours transmettre `clientUpdatedAt` pour que `reconcileProfileWrite()` protège les photos verrouillées (`photoUpdatedAt`) contre tout écrasement d'un onglet ou PC obsolète.
48. **Sécurité proxy d'images `/api/image-proxy` (V4.2)** : Toujours valider l'URL via `isSafePublicHttpsImageUrl()` (HTTPS uniquement, blocage `localhost`, `127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `[::1]`, `.local`/`.internal`), vérifier `Content-Type: image/*` et plafonner à 5 Mo.
49. **Viandes « format familial » sans `/lb` chez Super C / Maxi (V4.2)** : Dans `pricing.ts` (`estimateQuickDealScore10`), ne JAMAIS exclure `format familial` de `isUnpackagedWeightCandidate`, sinon les spéciaux de bœuf haché et poitrines de poulet au prix à la livre sans `/lb` dans le titre Flipp ne reçoivent pas leur score réel `>= 8,0/10`.
50. **Marchand fantôme `"Circulaire"` (V4.2)** : `flipp.ts` peut replier sur `"Circulaire"` lorsqu'un circulaire expiré n'a plus de marchand résolu. Toujours ignorer `merchant.toLowerCase() === "circulaire"` dans `promos-engine.ts`, `db.ts` et `storage.ts`.
51. **Heuristiques Google Safe Browsing sur `.vercel.app` (V4.2)** : Ne jamais réintroduire d'exemple de numéro à 16 chiffres type carte de crédit dans `LoyaltyWalletModal.tsx` ni retirer `autoComplete="off"` / `data-lpignore="true"` ou le pied de page indépendant de `AppShell.tsx`.

52. **Aperçu d'offre au-dessus de tout (V4.3)** : `OfferQuickLook` pose `document.body.dataset.qcOverlay = "quicklook"`. Tout gestionnaire clavier global (lecteur ← →, Échap de `ProductModal`, futurs modaux) DOIT sortir tôt si `isOfferQuickLookOpen()` est vrai, sinon une flèche change à la fois l'offre ET la page du circulaire.
53. **Clé du lecteur = circulaire + nonce de focus (V4.3)** : `AppShell` rend `<FlyerViewer key={`${id}:${nonce}`}>` ; le focus (`initialFocus`) n'est lu qu'à l'initialisation. Pour sauter vers un autre article du MÊME circulaire, incrémenter `flyerFocus.nonce` (jamais muter l'état du lecteur depuis l'extérieur).
54. **Point de retour (V4.3)** : `returnPoint` est effacé par `navigateToTab()` (navigation volontaire) mais PAS par le saut. Le `popstate` compare l'URL dépilée au point de retour pour le restaurer (Aperçu rouvert inclus). Ne jamais capturer le point de retour après avoir changé `selectedFlyer` (utiliser `flyerViewStateRef`, mis à jour par `onViewStateChange`).
55. **Page exacte d'un article (V4.3)** : utiliser `resolveFlyerPageIndex(pages, item)` (centre horizontal de l'article dans `[page.left, page.right]`, repli `pageNumber`). Ne jamais se fier uniquement à `pageNumber` Flipp, parfois absent ou décalé.
56. **Comparaison d'offres (V4.3)** : ne jamais afficher « X $ de moins » entre deux formats différents ; passer par `compareOfferToReference()` (au 100 g / 100 ml, ou « Format différent »). Piège typique : Tropicana 325 ml à 2,00 $ semble moins cher que 1,36 L à 3,97 $ mais coûte 61 % de plus au 100 ml.
57. **Deux instances d'inspecteur (V4.3, tests E2E)** : `FlyerViewer` rend l'inspecteur dans le dock bureau ET dans la feuille mobile ; en Playwright, cibler `[data-testid="inspector-comparable"]:visible`.
---

## 6. Journal des sessions

### 2026-11-29 — Antigravity (Session 1 — V1 initiale)
- Création du dépôt complet Next.js 16 + Tailwind v4 + `node:sqlite` + PWA + `PASSATION.md`. Commit `26b1f17`.

### 2026-11-29 — Antigravity (Session 2 — V1.5)
- Vedettes auto-collectées (`/api/deals`), enrichissement `/api/item/[id]`, drag-pan + zoom, synchro QR code, packs de démarrage, Cron GitHub Actions. Commit `47cbfda`.

### 2026-11-29 — Antigravity (Session 3 — V2 Complète + Supabase)
- Implémentation des fonctionnalités #1, #2, #3, #4, #5, #7, #8, #9, #10 (Halal) + Supabase PostgreSQL (`src/lib/storage.ts`, `supabase/schema.sql`, `/api/health`) et mise en ligne vérifiée sur `https://circulaire-qc.vercel.app/`. Commits jusqu'à `74af4c1`.

### 2026-11-29 — Antigravity (Session 4 — V2.1 Refonte Visuelle, Cache 0 ms, Multi-Listes & Précision Stats)
- Accueil Logos HD + sélecteur multi-circulaires, correctif TMS bottom-up, grandes images Comparer, cache 0 ms, multi-listes illimitées, stats fiables + fiche Produit-First + 3 styles d'analyse. Commit `bf1dbbf`.

### 2026-11-29 — Antigravity (Session 5 — V2.2 Correctifs Affichage, Favoris Vibrants, Arbre d'Affinage, Liens Magasins & Plein Écran Cinéma)
- Correctif chevauchement prix/titre, page Favoris vibrante cliquable, arbre d'affinage interactif + emojis (`search-taxonomy.ts`), portail plein écran `ProductModal`/`PriceMatchSheet`, liens `Ouvrir sur le site`, plein écran cinéma + molette directe. Commit `a92e4c9`.

### 2026-11-29 — Antigravity (Session 6 — V2.3 Costco Québec, Filtres Magasins Personnalisés, Zoom Ultra-HD & Détourage Tactile)
- Intégration live Costco Québec (`src/lib/costco.ts`), option `❤️ Mes favoris` + filtres personnalisés de magasins dans `CompareView` (synchronisés Supabase), zoom Ultra-HD sans flou (`res = 1.0` pixels natifs) + survol tactile. Commit `d79c50f`.

### 2026-11-29 — Antigravity (Session 7 — Logos HD Vectoriels + Cahier des charges V3 complet)
- Création de 15 logos vectoriels SVG HD (`public/icons/logos/*.svg`), `resolveHighResBannerLogo()` et `ROADMAP_V3.md`. Commit `d48f33d`.

### 2026-11-29 — Antigravity (Session 8 — V3 Complète `#1` à `#11` en 4 lots testés & déployés)
- **Lot 1 (`48bcb83`)** : `#1` Encerclage rapide, `#2` Filtre Aubaines 8/10+ & Halal + tri `/10`, `#3` Recherche instantanée dans le circulaire (`/`), `#4` Comparaison côte à côte 2 circulaires (`FlyerPageCanvas.tsx` + `SplitFlyerView.tsx`) + script `npm test`.
- **Lot 2 (`43e5b8a`)** : `#5` Détecteur de pièges QC (`detectFlyerTraps`) + `#6` Section Raretés & Records (`/api/records` + `RecordsStrip.tsx`).
- **Lot 3 (`dd84725`)** : `#7` Conseiller Stockage & Congélation (`storage-guide.ts`) + `#8` Calendrier saisonnier QC 12 mois (`seasonality-qc.ts`).
- **Lot 4 (`13d4f45`)** : `#9` Portefeuille de cartes de fidélité QC (`barcode-svg.ts` + `LoyaltyWalletModal.tsx`), `#10` Calculateur Couponing net (`shopping-helpers.ts` + `ShoppingListView.tsx` + `BudgetView.tsx`), `#11` Ordre personnalisé des rayons.

### 2026-11-29 — Antigravity (Session 9 — V3.1 Centre de Réglages `⚙️`, Thèmes, Couleurs & Dispositions)
- `src/lib/appearance.ts`, `src/components/SettingsModal.tsx`, 6 surfaces + 7 palettes + dispositions live + export/import JSON + persistance cloud `appearance`. Commit `04f98c8`.

### 2026-11-30 — Antigravity (Session 10 — V3.2 Vrais Logos Officiels, Persistance F5, Nouvel Onglet « Grandes Promos » & Audit Chrome E2E)
- 20 vrais logos officiels HD dans `public/icons/logos/`, persistance URL `F5` (`src/lib/url-nav.ts`), onglet Grandes Promos (`/api/promos`, `promos-engine.ts`, `PromosView.tsx`), audit Chrome E2E. Commit `4238820`.

### 2026-11-30 — Antigravity (Session 11 — V3.3 Refonte Précision Produits, Statistique Canada QC, Costco Rabais, Aubaines Déterministes & Interface Épurée)
- **Lot A (`032ab81`)** : `costco.ts`, `product-matcher.ts`, `flipp.ts` enrichissement `$/100g`, `statcan-qc.ts`, `ProductModal.tsx`, `PriceChart.tsx`.
- **Lot B (`cb698ce`)** : Aubaines déterministes + Interface allégée « Épuré » + surface `Brume nordique`.
- **Lot C (`6528cb0`)** : Correctif babeurre, audit Chrome headless, `PASSATION.md` exhaustive.

### 2026-11-30 — Antigravity (Session 12 — V3.4 Navigation Pavé Tactile MacBook (Pinch-Only Zoom) & Plateforme Complète de Connexion IA MCP / OpenAPI)
- Pavé tactile MacBook pinch-only zoom + Safari `GestureEvent` + pan 2 doigts + `overscroll-none` (`flyer-gestures.ts`, `FlyerPageCanvas.tsx`, `FlyerViewer.tsx`).
- Plateforme Connexion IA complète : `/api/mcp` (MCP Streamable HTTP), `/api/ai/execute`, `/api/ai/tools/[name]`, `/api/ai/openapi.json`, `/llms.txt`, 24 outils (`ai-tools.ts`), auth `timingSafeEqual` (`ai-key.ts`, `ai-auth.ts`), onglet `🤖 Connexion IA (MCP)` dans `SettingsModal.tsx`. Commit `4cf737e`.

### 2026-11-30 — Antigravity (Session 13 — Planification QA V3.5)
- Intégration exhaustive du compte rendu QA Bureau (Critique `#1`–`#6`, Majeur `#7`–`#18`, Moyen/Mineur) + Mobile (`A1`–`A13`, `B14`–`B25`) dans **`QA_PLAN_V35.md`** avec diagnostic précis (fichier/ligne) de chaque cause racine dans le code source et plan d'exécution en **7 lots** en attente de validation utilisateur avant modification du code.

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 1 : Crash scanneur, $/lb, tri comparateur & garde non alimentaire)
- **Scanneur** : `/api/barcode/[code]` renvoie toujours `offers: []` + secours par nom `?hint=` (testé en direct : Open Food Facts injoignable → offres Nutella trouvées par nom) ; `BarcodeScannerModal` normalise via `barcode-lookup.ts` et passe en `createPortal`. `ErrorBoundary.tsx` (onglets, fiche produit, scanneur) + `src/app/error.tsx` + `src/app/global-error.tsx` (API Next 16 `retry`/`reset`).
- **Unités** : `pricing.ts` (`parseNormalizedUnit` arbitrage /lb vs /kg, `inferStandardQuebecUnitInfo` + `NON_FOOD_INFERENCE_GUARD`, piège 100 g reformulé `info`).
- **Anti-faux-appariements** : `food-guard.ts`, `query-relevance.ts`, famille `non_food` + `bread_sliced` + craquelins dans `product-matcher.ts`, branchement `analytics.ts`, `ai-tools.ts`, `CompareView.tsx`.
- **Tri** : `compare-sort.ts` + sélecteur « Meilleure note (/10) » + bandeau formats mélangés dans `CompareView.tsx`.
- **Tests** : `src/lib/__tests__/v35-lot1.test.ts` (25 tests) → `npm test` 110/110, `npm run lint` 0 erreur / 0 warning, `npm run build` OK.

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 2 : Planificateur fiable & note unifiée)
- `src/lib/planner-engine.ts` (nouveau), `src/app/api/planner/route.ts` (filtre intention + enrichissement top 5 + dimension + `unitNote`/`bestLineCost`/`loyaltySavingsApplied`), `src/components/PlannerView.tsx` (`Économie : +X $`, bandeau avant-premières, aperçu à cocher avant envoi, transparence fidélité), `src/lib/types.ts`.
- `src/lib/deal-score.ts` (nouveau) + `analytics.ts` (score unifié), `promos-engine.ts` (tri `quickScore10` primaire, moyenne Duel sur aubaines qualifiées), `PromosView.tsx` (textes honnêtes), `query-relevance.ts` (`detectQueryIntentLoose`, `requires`/`excludes`, intention cheddar), `product-matcher.ts` (burgers pluriels, lait frappé/aromatisé, crémier à café).
- Tests `v35-lot2.test.ts` → 121/121, lint 0/0, build OK, rejeu live Pack Classique validé.

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 3 : Déduplication, rayons & multipacks)
- `src/lib/dedupe.ts`, `src/lib/flyer-title.ts` (nouveaux) ; `flipp.ts` (bannières canoniques + dédup), `FlyerViewer.tsx` (grille dédupliquée + tris `compare-sort`), `SplitFlyerView.tsx` (libellés datés, dédup, défaut épicerie alimentaire), `AppShell.tsx` + `FavoritesView.tsx` (favoris canoniques), `CompareView.tsx` (clés canoniques).
- `pricing.ts` : `classifyAisle` réécrit, multipacks, `NON_FOOD_UNIT_GUARD`, `guardBeveragePlausibility`, plages de poids `isEstimated`. `search-taxonomy.ts` : garde 60 % viandes. `product-matcher.ts` / `query-relevance.ts` : coupes de poulet anglaises, intention suffisante en mode strict.
- Tests `v35-lot3.test.ts` → 149/149, lint 0/0, build OK ; vérif live « beurre » (Revlon, savon karité, St. Ives, guitare Les Paul retirés), « poulet » (Subway, aliments Home Hardware, plumeur retirés), « bière » (0 prix > 15 $/100 ml).

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 4 : Sans prix, compteurs, économies, Halal & alertes)
- `src/lib/item-actions.ts`, `src/lib/alert-matching.ts` (nouveaux) ; `pricing.ts` (`formatSavings`) ; `promos-engine.ts` (`allGreatDeals`).
- `CompareView.tsx` (+ Rappel, Prix à vérifier, Halal bascule/reset/bandeau), `ProductModal.tsx` & `BarcodeScannerModal.tsx` (Imbattable admissible seulement), `AppShell.tsx` (garde Imbattable, `allListsMetrics`, label d'alerte), `ShoppingListView.tsx` (`restants/total`, `+X $` vert, Prix à vérifier), `BudgetView.tsx` (portée active/toutes, ventilation, Preuves Imbattable), `PromosView.tsx` (« affichées sur », Voir tout), `FavoritesView.tsx` (alertes pertinentes, `SafeThumb`), `SettingsModal.tsx` (libellé historique).
- Tests `v35-lot4.test.ts` → 158/158, lint 0/0, build OK.

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 5 : Lecteur, fiche produit & ergonomie mobile)
- `flyer-gestures.ts` (`computeFlyerFitBox`, `computePageTileUrls`), `FlyerPageCanvas.tsx` (`initialZoom`, `prefetchPage`, fond anti-flash, repère pointillé), `FlyerViewer.tsx` (ResizeObserver, zoom conservé, `X / Y`, dégradé, `↺ 100 %`, recherche mobile pleine largeur).
- `statcan-qc.ts` (`RANGE_TO_MONTHS`), `analytics.ts` (`estimatePromoCycleWeeks`), `types.ts`, `ProductModal.tsx` (cycle honnête, `/lb`, période StatCan).
- `AppShell.tsx` (nav mobile Complet `Tournée` + `Plus`, handlers listes de magasins partagés, `flyersLoading` → Favoris), `SettingsModal.tsx` & `PromosView.tsx` (dégradés, « Ordinateur uniquement »), `FlyerGrid.tsx` (compteurs), `FavoritesView.tsx` + `StoreListsManager.tsx` (nouveau), `/api/deals` + `TopDealsStrip.tsx` (aliments seulement).
- Tests `v35-lot5.test.ts` → 166/166, lint 0/0, build OK ; captures Chrome headless 1440×920 / 390×844 vérifiées, 0 exception JS.

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 6 : Typographie, titres, confirmations, synchro honnête & accessibilité)
- `pricing.ts` (`formatCAD` `\u00A0$`), `costco.ts`, `flipp.ts` (titres traduits à la source), `flyer-title.ts`, `FlyerGrid.tsx` (tri + bannières canoniques), `FlyerViewer.tsx` / `FavoritesView.tsx` (titres), `PromosView.tsx` (`formatCAD`).
- `ShoppingListView.tsx` & `BudgetView.tsx` (confirmations 2 étapes), `types.ts` / `storage.ts` / `db.ts` / `api/profile` (`syncLinkedAt`), `AppShell.tsx` (pose de `syncLinkedAt`), `SettingsModal.tsx` (statut honnête, code postal « défaut »), `LoyaltyWalletModal.tsx`.
- `aria-label` ajoutés dans `BarcodeScannerModal`, `CompareView`, `FavoritesView`, `FlyerViewer`, `LoyaltyWalletModal`, `ProductModal`, `PromosView`, `RecordsStrip`, `ShoppingListView`, `SplitFlyerView`, `TopDealsStrip` ; « Expert (Courbe escalier) ».
- Tests `v35-lot6.test.ts` (+ mise à jour des attentes `\u00A0` dans 8 fichiers de tests) → 173/173, lint 0/0, build OK.

### 2026-11-30 — Claude (Session 14 — V3.5 Lot 7 : Validation E2E & production)
- Script Playwright (Chrome headless) Bureau 1440×920 + Mobile iPhone 13 : Nutella 725g, Comparer « poulet » / « beurre », Planificateur Pack Classique & Halal, lecteur & grille Maxi, Aubaines, Favoris (+ « Plus » mobile), Budget, Réglages, 0 exception JS.
- Constats corrigés (`235e4ce`) : `AppShell.tsx` (`profileContentFingerprint` → plus de faux « Synchronisé multi-appareils »), `CompareView.tsx` (bannières non alimentaires hors filtres), `FlyerGrid.tsx` (`flex-wrap`, 0 débordement horizontal sur 8 onglets à 390 px).
- Résultats : local 47/47 (le contrôle Réglages mobile vérifié sur l'onglet « Synchro », la carte de statut étant réservée à la barre latérale bureau) ; production Vercel (`235e4ce`, READY) 46/47 avec le même artefact de test. Open Food Facts injoignable depuis Vercel pendant le test → secours par nom `?hint=` opérationnel en production.
- Bilan V3.5 : 173 tests unitaires (+88), lint 0/0, build OK, 8 commits sur `main` (`61ee6e9` → `235e4ce`).

### 2026-11-30 — Claude (Session 15 — V3.6 : Points QA restants après V3.5)
- Vérification des 11 sections « Points restants » : 12 points déjà réglés (revérifiés dans le code), le reste corrigé.
- `shopping-helpers.ts` (`listCounterTitle`), `dedupe.ts` (`collapsePriceVariants`, `priceVariantsLabel`, `describeFlyerRefresh`, `buildFlyerOptions` / `formatFlyerOptionLabel` déplacés depuis `SplitFlyerView`), `compare-sort.ts` (`cheapestOfferSummary`, `unitSortGroupLabel`, `perLb` → 100 g), `pricing.ts` (fourchette de prix unitaire pour les plages de poids), `analytics.ts` (cycle en semaines ISO), `flyer-title.ts` (`fixRetailerTypos`), `flipp.ts` (variantes + coquilles à la source), `storage.ts` (`sortSnapshotDealCandidates`, bassin Vedettes), `types.ts` (`FlyerPriceVariant`, `priceVariants`).
- Composants : `AppShell.tsx` (compteurs, toast Actualiser, cartes fidélité vides par défaut), `ShoppingListView.tsx`, `FlyerViewer.tsx` (variantes, nombre d'articles uniques, indice zoom, bouton zoom plein écran), `CompareView.tsx` (Meilleur prix, variantes, intertitres de tri), `PromosView.tsx`, `PlannerView.tsx` (Imbattable opt-in, Cette semaine vs Semaine prochaine, aide fidélité), `SplitFlyerView.tsx`, `TopDealsStrip.tsx`, `SettingsModal.tsx`, `FlyerGrid.tsx` ; `/api/profile`, `db.ts`, `ai-tools.ts` (défaut `loyaltyCards: []`).
- Tests `v36-qa-restants.test.ts` (13) ; attente Ritz mise à jour dans `v35-lot3.test.ts` (162 g au lieu de 187 g) → 186/186, lint 0/0, build OK, Chrome headless bureau + mobile 0 exception JS.

### 2026-11-30 — Claude (Session 15 — Publication V3.6 sur `main`)
- Branche `claude/quirky-keller-2kl1cd` (commit `582e92a`) fusionnée dans `main` par le commit de fusion **`a41a0a0`** (`--no-ff`, aucun conflit : `main` était resté sur `f9a9b1c`). Contenu identique à la branche, aucun changement fonctionnel pendant la fusion.
- Validation sur `main` après fusion : lint 0 erreur, 186/186 tests, build Next.js OK. Poussé sur `origin/main` → déploiement Vercel production.
- **À faire** : retest de validation en production (https://circulaire-qc.vercel.app/) avec les vraies données Flipp — bavette Houston fusionnée, mini-concombres sans 0,08 $/u, Vedettes non limitées à 0,99 $, tri au 100 g d'Aurès 5,44 $/lb (Flipp était bloqué dans l'environnement de la session 15).

### 2026-11-30 — Claude (Session 15 — V3.6.1 : correctifs du retest de production)
- Diagnostic : alias de production sur le bon déploiement (`dfc784a`), API de production à jour (V3.6 actif côté serveur), client du testeur périmé à cause de `public/sw.js` (stale-while-revalidate, cache `v1` figé).
- `public/sw.js` (réseau d'abord, `circulaireqc-v3.6.1`), `PwaRegister.tsx` (mise à jour forcée + rechargement unique), `flyer-gestures.ts` (`topAlignedPan`), `FlyerPageCanvas.tsx`, `pricing.ts` (`stripRegularPriceMentions`, `searchTextMatches`), `flipp.ts` (unité avec `post_price_text`, marque corrigée), `analytics.ts` (`baseScore10`, priorité `/lb`), `types.ts`, `ProductModal.tsx` (note /10 expliquée, unité /lb, `role="dialog"`), `FlyerViewer.tsx` (recherche par mots), `promos-engine.ts` (en-tête), `api/search/route.ts` (garde non alimentaire serveur).
- Tests `v361-retest.test.ts` (15) → 201/201, lint 0, build OK. Chrome headless : service worker ancien → nouveau, lecteur 125 % pages 1-2-3 visibles (avant : 0 px), clic produit → fiche, bureau + mobile 0 débordement, 0 exception JS.

### 2026-11-30 — Claude (Session 15 — Publication V3.6.1 sur `main`)
- `claude/quirky-keller-2kl1cd` (`fd5ff00`) fusionnée dans `main` par **`6b6f44b`** (sans conflit, contenu identique à la branche). Validation sur `main` : lint 0, 201/201 tests, build OK. Poussé sur `origin/main` → déploiement Vercel production.
- Retest à faire : ouvrir le site, recharger UNE fois (le nouveau service worker remplace l'ancien cache), puis tester.

### 2026-12-01 — Antigravity (Session 16 — V4 Refonte UX Complète : Studio Circulaire B+D, Zoom GPU Multi-Accessoires, Mes Favoris #2+#1+#3, Clarté Temporelle & Jours Limités)
- **Nouveaux fichiers** : `src/lib/offer-timing.ts` (calendrier Québec `America/Toronto`, détection jours limités fin de semaine / jour unique / dates texte, `classifyFlyerSchedule`), `src/lib/product-anatomy.ts` (anatomie produit, multipacks, seaux de formats, sections de pages), `src/app/api/product-image/route.ts` (Open Food Facts Canada, cache 24 h), `src/components/ProductReferenceImage.tsx`, `src/components/FlyerInspectorPanel.tsx`, `src/lib/__tests__/v4-overhaul.test.ts`.
- **Moteurs enrichis** : `src/lib/types.ts`, `src/lib/pricing.ts` (`perContainerBadge` ex. `1,75 $/can.`), `src/lib/product-matcher.ts` (+17 familles, +60 marques QC = 150+), `src/lib/query-relevance.ts` (`red_bull`, `energy_drink`, `sparkling_water`, `soft_drink`), `src/lib/alert-matching.ts` (filtre temporel & exclusion expirés), `src/lib/flyer-gestures.ts` (multi-accessoires `Auto` = Souris B / Trackpad A / Tactile A, zoom 1 main mobile, `localStorage` par appareil), `src/lib/appearance.ts` (onglet démarrage `favoris`).
- **Composants refondus / enrichis** : `FlyerPageCanvas.tsx` (GPU rAF + inertie + multi-accessoires + zoom 1 main + zones expirées), `FlyerViewer.tsx` (Combo B rail gauche + Combo D dock droit Ma Liste/Inspecteur), `FavoritesView.tsx` (Combo #2 tableau rapide + #1 fiche détaillée + #3 garde-manger intelligent + photos de référence), `AppShell.tsx` (promotion `⭐ Favoris` Bureau & Mobile, zéro double liste dans `FlyerViewer`, `★ Suivre` partout), `FlyerGrid.tsx` (filtres temporels + picker groupé), `CompareView.tsx` & `PromosView.tsx` (filtres temporels, exclusion expirés, anatomie, `★ Suivre`), `ShoppingListView.tsx` (Bonus #1 badges expiration/jours limités), `BarcodeScannerModal.tsx` (Bonus #2 `★ Suivre`), `SettingsModal.tsx` (panneau Navigation & Zoom propre à cet appareil), `public/sw.js` (`circulaireqc-v4.0.0`).
- **Validation complète** : **215/215 tests unitaires** (`npm test`, 58 suites), `npm run lint` **0 erreur / 0 warning**, `npm run build` OK (Next.js 16.4.6), **29/29 vérifications Playwright E2E** (Desktop 1440×920 + Mobile 390×844, 0 débordement horizontal, 0 exception JS, `/api/product-image?q=Red%20Bull` vérifié en direct sur Open Food Facts). Poussé sur `origin/main` → déploiement Vercel production.

### 2026-12-01 — Antigravity (Session 17 — V4.1 Retours terrain : Zoom 60 %/25 %, Haut de page garanti, Réglages complets, Photos Favoris, Personnalisation Général/Précis + Tri, Refonte Aubaines)
- **Lecteur Circulaire & Zoom (`flyer-gestures.ts`, `FlyerPageCanvas.tsx`, `FlyerViewer.tsx`)** :
  - Zoom de départ abaissé à **`60 %`** (`0.60`, configurable par appareil de `25 %` à `150 %`), zoom minimum abaissé de `55 %` à **`25 %`** (max **`400 %`**).
  - **Correction bug « milieu de page »** : suppression de la garde `<= 1.02` dans l'effet d'alignement et du recentrage brutal `zoom <= 1.01` dans `zoomAnchoredTo`/gestes ; chaque ouverture et changement de page (suivant/précédent/rail) aligne désormais **strictement le haut de la page** (`topAlignedPan + 12 px`) quel que soit le zoom, y compris après `ResizeObserver`.
- **Réglages élargis & Allègement `Plus ▾` (`appearance.ts`, `SettingsModal.tsx`, `AppShell.tsx`, `CompareView.tsx`)** :
  - `Connexion IA (MCP)` retiré du menu `Plus ▾` bureau et de la feuille `Plus` mobile (conservé uniquement dans `⚙️ Réglages → Connexion IA (MCP)`).
  - Nouveaux réglages configurables : **Zoom de départ** (préréglages + curseur `25 %–150 %`), **Toujours ouvrir en haut de la page**, **Inspecteur latéral auto au clic**, **Rail gauche replié par défaut**, **Panneau droit ouvert par défaut**, **Afficher/masquer les offres expirées**, **Période par défaut**, **Tris par défaut** dans Favoris / Aubaines / Comparer.
- **Vraies photos produit & Sélecteur multi-choix (`api/product-image/route.ts`, `FavoritePhotoPickerModal.tsx`, `ProductReferenceImage.tsx`)** :
  - `/api/product-image` renvoie désormais jusqu'à 16 candidats (`candidates[]`) via Open Food Facts Canada + fallback World.
  - Les nouveaux favoris n'enregistrent plus la découpe circulaire Flipp (`referenceImageUrl: null`) et `ProductReferenceImage` privilégie automatiquement les vraies photos produit sur d'anciennes URL Wishabi/Flipp.
  - Nouveau `FavoritePhotoPickerModal` : galerie de suggestions avec recherche libre, collage direct **`Ctrl+V` / `⌘V`**, import / glisser-déposer compressé via `<canvas>` WebP/JPEG (~18–35 Ko), URL directe et bouton `Photo automatique`.
- **Favoris : Personnalisation Général vs Précis & Tri 5 critères (`types.ts`, `favorite-filters.ts`, `FavoritesView.tsx`)** :
  - Nouveau moteur pur `src/lib/favorite-filters.ts` : mode **`🌐 Général`** (ex. « Lait » inclut toutes les marques laitières et exclut automatiquement les laits végétaux Silk/avoine/amande/soya) vs mode **`🎯 Précis`** (marques détectées, variantes `0 %`/`1 %`/`2 %`/`3,25 %`/`Sans lactose`/`Bio`/`Sans sucre`/`Halal`, exclusions intelligentes + mots personnalisés, magasins ciblés).
  - Barre de tri 5 critères dans « Prix partout » (`$/100 ml-g`, `$/can.` ou `$/u.`, `Prix bas`, `Note /10`, `Rabais %`), persistée par favori + valeur par défaut dans Réglages.
- **Refonte « 🔥 Aubaines » (`storage.ts`, `db.ts`, `pricing.ts`, `promos-engine.ts`, `api/promos/route.ts`, `PromosView.tsx`)** :
  - Correction de la cause racine des Aubaines vides : **double requête Supabase** (`original_price NOT NULL` trié par prix croissant + rayons alimentaires de base, sous la limite PostgREST de 1 000 lignes) + seeding automatique dès qu'une bannière QC majeure a `< 20` articles (au lieu de `0`), en ciblant son circulaire hebdomadaire principal.
  - Garde non alimentaire stricte (`food-guard.ts`), nouveaux repères québécois sans prix barré dans `pricing.ts` (porc, bœuf, bacon, crevettes, lait, yogourt, fruits/légumes, Red Bull, caisse 12, pain, céréales, chips, crème glacée, pizza surgelée), plafonds relevés (**28 surprises**, **24 par rayon**, **120 `allGreatDeals`**), nouvel onglet **`🥤 Boissons & collations`**, recherche rapide et tri 4 critères dans `PromosView.tsx`.
- **Service Worker & Validation** : `public/sw.js` passé à `circulaireqc-v4.1.0`. **220/220 tests unitaires** (`npm test`, 59 suites dont `v41-overhaul.test.ts`), `npm run lint` **0 erreur / 0 warning**, `npm run build` OK, **23/23 vérifications Playwright E2E** (Bureau `1440×920` + Mobile `390×844` : géométrie haut de page `stageTop=141/vpTop=130` vérifiée sur pages 1→2→1, zoom `60 %`→`30 %`, sélecteur photo, Lait Général/Précis, tri Red Bull, Aubaines, 0 débordement, 0 exception JS).

### 2026-12-03 — Antigravity (Session 18 — V4.2 : Safe Browsing, Photos Favoris Verrouillées & Multi-Appareils, Comparaison Large Beurre/Lait/Poulet & Refonte Aubaines Hybride)
- **Nouveaux fichiers** : `src/app/robots.ts`, `public/.well-known/security.txt`, `src/lib/staple-images.ts` (24 visuels SVG locaux hors-ligne), `src/lib/profile-sync.ts` (`mergeFavoriteProductPreservingPhoto`, `reconcileProfileWrite`, `mergeHydratedProfiles`), `src/app/api/image-proxy/route.ts` (proxy HTTPS SSRF-safe pour ré-encodage WebP permanent), `src/lib/__tests__/v42-overhaul.test.ts`.
- **Fichiers modifiés** : `next.config.ts`, `src/app/layout.tsx`, `src/components/LoyaltyWalletModal.tsx`, `src/components/AppShell.tsx` (garde `cloudSyncReadyRef`, `commitProfileImmediately` `keepalive: true`, `handleToggleWatchProduct` intelligent, props V4.2 `PromosView`, pied de page indépendant), `src/lib/types.ts`, `src/lib/db.ts`, `src/lib/storage.ts`, `src/app/api/profile/route.ts`, `src/app/api/product-image/route.ts`, `src/components/ProductReferenceImage.tsx`, `src/components/FavoritePhotoPickerModal.tsx`, `src/lib/product-matcher.ts`, `src/lib/query-relevance.ts`, `src/lib/favorite-filters.ts`, `src/app/api/search/route.ts`, `src/components/FavoritesView.tsx`, `src/lib/pricing.ts`, `src/lib/promos-engine.ts`, `src/app/api/promos/route.ts`, `src/components/PromosView.tsx`, `public/sw.js` (`circulaireqc-v4.2.0`).
- **Validation complète** : **232/232 tests unitaires** (`npm test`, 60 suites top-level / 64 suites dont `v42-overhaul.test.ts`), `npm run lint` **0 erreur / 0 warning**, `npm run build` OK (Next.js 16.4.6), tests d'intégration HTTP live + **audit navigateur E2E complet** Bureau `1440×920` & Mobile `390×844` (0 erreur JS, 0 débordement horizontal, verrou photo `Ma photo ✓` survit au `F5`, Beurre `11–24 offres`, Lait `13–50 offres`, Super C Aubaines `51 offres` / `449` aubaines totales, 8 vitrines *Vedettes Page 1*, 0 marchand fantôme `"Circulaire"`, pied de page indépendant + `robots.txt` + `security.txt` + en-têtes sécurité vérifiés).

### 2026-12-04 — Claude (Session 19 — V4.3 : Navigation « Aperçu d'offre », saut précis dans le circulaire & retour exact)
- **Nouveaux fichiers** : `src/lib/offer-navigation.ts`, `src/components/OfferQuickLook.tsx`, `src/lib/__tests__/v43-offer-navigation.test.ts`.
- **Fichiers modifiés** : `src/lib/url-nav.ts` (`item` → `itemId`), `src/components/AppShell.tsx` (état `quickLook`, `returnPoint`, `flyerFocus` + nonce, `openOfferInFlyer`, `applyReturnPoint`, popstate, lien profond), `src/components/FlyerViewer.tsx` (`initialFocus`, halo, barre de contexte Retour, `onPeekOffers`, `onViewStateChange`, garde clavier), `src/components/FlyerPageCanvas.tsx` (`autoCenterItemId`, `focusBadgeLabel`), `src/components/FlyerInspectorPanel.tsx`, `src/components/ProductModal.tsx`, `src/components/FavoritesView.tsx`, `src/components/CompareView.tsx`, `src/components/PromosView.tsx`, `src/components/ShoppingListView.tsx`, `public/sw.js` (`circulaireqc-v4.3.0`), `src/lib/__tests__/v42-overhaul.test.ts` (le test SW accepte désormais toute version ≥ v4.2 au lieu de figer `v4.2.0`).
- **Validation** : `npm test` **258/258**, `npm run lint` 0 erreur / 0 warning, `npm run build` OK, audit Playwright Bureau + Mobile (API simulées) du parcours complet lien profond → Aperçu → saut → retour → Précédent navigateur : 0 erreur JS, 0 débordement à 390 px.

### 2026-12-04 — Claude (Session 19 — Publication V4.3 sur `main`)
- Fusion `--no-ff` de `claude/magical-hawking-i1rd4a` dans `main` (commit `9f2f3c6`), revalidée sur `main` : lint 0, **258/258** tests, build OK. Poussé sur `origin/main` → déploiement Vercel production.
