# PASSATION.md — CirculaireQC

> **CONSIGNE OBLIGATOIRE POUR TOUTE INTELLIGENCE ARTIFICIELLE (Antigravity, Claude, ChatGPT, Cursor, Copilot, Gemini, etc.)**
> 1. **En début de session** : Lis ce fichier en entier avant de modifier du code.
> 2. **En fin de session / avant chaque commit** : Mets à jour les sections *Ce qui est fait*, *En cours*, *À faire*, *Pièges connus* et ajoute une entrée dans le *Journal des sessions* avec la date et un résumé précis des fichiers touchés.
> 3. **Ne jamais supprimer l'historique des décisions** sans raison explicite — ajoute plutôt une nouvelle décision qui remplace l'ancienne.

---

## 1. Vision & Ergonomie cible (validée avec l'utilisateur)

**CirculaireQC** est une application web progressive (**PWA**) québécoise avec **deux modes d'usage complémentaires** :

1. **Ordinateur (usage principal — préparation & analyse)** :
   - Navigation fluide des circulaires du Québec par code postal avec **lecteur plein écran** (vrai circulaire tuilé haute résolution, glisser-déposer à la souris, zoom Ctrl+molette / boutons, zones cliquables sur chaque produit et mode Grille & Prix).
   - Vitrine **« Vedettes de la semaine »** (`TopDealsStrip`) avec bouton **Halal uniquement** et pré-collecte automatique des grandes épiceries QC.
   - **Planificateur « Panier de la semaine »** (`PlannerView`) : incontournables (dont **Pack QC Halal**), **simulateur chiffré 1 arrêt vs 2 arrêts vs Imbattable**, **conseiller Cette semaine vs Semaine prochaine**, et **cartes fidélité QC (PC Optimum, Scène+, Moi)**.
   - **Panneau latéral permanent « Ma Liste »** à droite (`xl`).
   - **Comparateur multi-magasins** avec normalisation `$/100g` & `$/lb`, filtres **Halal / Aliments du Québec / Bio / Sans gluten**, prix net fidélité et **alerte Réduflation**.
   - **Suivi de Budget & Économies** (`BudgetView`) : objectif hebdomadaire, archivage des tournées et cumul des économies.
2. **Téléphone (usage en magasin — rapidité & caisse)** :
   - **Synchro par Code QR** (`/?sync=QC-XXXX-XXXX`) + **Liste familiale partagée temps réel** (rafraîchissement auto toutes les 6 s).
   - **Scanner de code-barres caméra** (`BarcodeScannerModal` + `/api/barcode/[code]` via Open Food Facts) pour vérifier un produit en rayon et ouvrir la **Preuve Imbattable plein écran** en 1 tap.
   - Grandes cases à cocher au pouce, tri **Par magasin / Par rayon / Imbattables**, mode hors-ligne PWA.

---

## 2. Architecture technique (V2 + Supabase)

- **Framework** : Next.js `16.4.6` (App Router, React `19.3.0`, TypeScript) + Tailwind CSS `v4` (`@tailwindcss/turbopack`)
- **Packages** : `lucide-react`, `qrcode`, `@supabase/supabase-js`
- **Stockage hybride automatique (`src/lib/storage.ts`)** :
  - **Mode Cloud Supabase** : Activé automatiquement dès que `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` (ou `NEXT_PUBLIC_SUPABASE_ANON_KEY`) sont configurées (`.env.local` ou Vercel). Schéma SQL prêt à exécuter dans [`supabase/schema.sql`](./supabase/schema.sql).
  - **Mode Local SQLite** : Fallback automatique transparent vers `node:sqlite` (`data/circulaireqc.db`, ou `/tmp/circulaireqc.db` sur Vercel si Supabase n'est pas encore branché).
- **Source des données circulaires** : API Flipp/Wishabi Canada (`locale=fr-ca`) + Open Food Facts (`api/v2/product/{code}.json`) pour les codes-barres.
- **Cron hebdomadaire** : `.github/workflows/sync-flyers.yml` (mardi 20h, mercredi 8h, jeudi 8h HNE).

### Inventaire complet des fichiers clés
```text
circulaireQC/
├── PASSATION.md                       # CE FICHIER — source de vérité multi-IA
├── AGENTS.md / CLAUDE.md              # Directives agents pointant vers PASSATION.md
├── README.md                          # Guide démarrage + déploiement Vercel/Supabase
├── .env.example                       # Modèle variables Supabase
├── supabase/schema.sql                # Schéma PostgreSQL prêt à coller dans Supabase SQL Editor
├── .github/workflows/sync-flyers.yml  # Cron collecte hebdo mardi/mercredi/jeudi QC
├── public/                            # manifest.json, sw.js, icons/
└── src/
    ├── app/
    │   ├── layout.tsx / globals.css / page.tsx
    │   └── api/
    │       ├── flyers/route.ts        # GET circulaires QC + stats DB (Supabase/SQLite)
    │       ├── flyers/[id]/route.ts   # GET pages + articles + enregistrement snapshots
    │       ├── item/[id]/route.ts     # GET détail Flipp (poids exact, mention, rabais $, réduflation, fidélité, halal)
    │       ├── deals/route.ts         # GET vedettes auto-collectées + mode ?halal=1
    │       ├── search/route.ts        # GET comparaison multi-magasins + snapshots
    │       ├── analytics/route.ts     # GET score Vraie Aubaine + historique + comparables + réduflation
    │       ├── planner/route.ts       # POST panier de la semaine, simulateur 1/2 arrêts/Imbattable, cette sem. vs proch.
    │       ├── barcode/[code]/route.ts# GET Open Food Facts UPC -> offres circulaires QC en direct
    │       ├── sync-flyers/route.ts   # POST collecte batch bannières QC majeures
    │       └── profile/route.ts       # GET / PUT synchro cloud profil/liste/favoris/budget/famille
    ├── lib/
    │   ├── types.ts                   # Tous les types V1 + V2 + V2.1 (multi-listes, AnalyticsViewStyle)
    │   ├── client-cache.ts            # Cache mémoire client (TTL 15 min) pour bascules 0 ms sans rechargement
    │   ├── pricing.ts                 # $/100g & $/lb, rayons, détecteurs Halal/Québec/Bio, Fidélité QC, Réduflation
    │   ├── db.ts                      # Implémentation locale node:sqlite (Vercel-safe /tmp, requête 2+ tokens)
    │   ├── storage.ts                 # Façade asynchrone dual-backend (Supabase PostgreSQL -> fallback SQLite)
    │   ├── flipp.ts                   # Client Flipp/Wishabi + enrichissement V2
    │   └── analytics.ts               # Moteur Indice Vraie Aubaine précis (similarité marque+tokens + clôture ONS)
    └── components/
        ├── AppShell.tsx               # Navigation Desktop/Mobile, multi-listes illimitées, cache circulaires, polling 6s
        ├── FlyerGrid.tsx              # Accueil Logos HD par bannière + Sélecteur multi-circulaires + onglet Halal
        ├── TopDealsStrip.tsx          # Vedettes auto-collectées (grandes images) + filtre Halal + cache client
        ├── FlyerViewer.tsx            # Plein écran tuilé corrigé (TMS bottom-up exact) + drag-pan + zoom + hotspots
        ├── CompareView.tsx            # Cartes grandes images produit (titre bas-gauche, prix bas-droite) + vue compacte + cache
        ├── PlannerView.tsx            # Planificateur panier, Pack QC Halal, simulateur 1/2 arrêts/Imbattable, cartes fidélité
        ├── ProductModal.tsx           # Fiche Produit-First (tous magasins triables) + 3 styles d'analyse + préchargement 0 ms
        ├── PriceChart.tsx             # Graphique SVG interactif (lissé classique & escalier Keepa + ligne prix régulier)
        ├── ShoppingListView.tsx       # Multi-listes illimitées (nom, couleur, masquer, déplacer, supprimer) + En magasin
        ├── PriceMatchSheet.tsx        # Preuve plein écran caisse (Maxi/Walmart)
        ├── BarcodeScannerModal.tsx    # Scanner caméra BarcodeDetector + saisie UPC + preuves caisse
        ├── BudgetView.tsx             # Suivi budget hebdo, cumul économies, historique barres
        ├── FavoritesView.tsx          # Magasins favoris + produits suivis + packs démarrage QC + cache client
        └── SyncModal.tsx              # QR Code téléphone, choix style stats (Essentiel/Courbe/Expert), statut Supabase
```

---

## 3. État d'avancement

### ✅ Fait (V1 + V1.5 + V2 + V2.1 Refonte UX & Stats)
- [x] **V1** : Circulaires QC en direct, visionneuse plein écran tuilée, comparateur `$/100g` & `$/lb`, historique & Indice Vraie Aubaine, liste d'achats desktop/mobile, mode Imbattable plein écran, favoris/alertes, PWA hors-ligne.
- [x] **V1.5** : Vedettes auto-collectées (`/api/deals`), enrichissement détail Flipp (`/api/item/[id]`), drag-pan + zoom, Code QR synchro (`/?sync=`), packs de démarrage QC, workflow Cron GitHub Actions.
- [x] **V2 (fonctionnalités 1, 2, 3, 4, 5, 7, 8, 9, 10-Halal + Supabase)** :
  - [x] **#1 Planificateur « Panier de la semaine »** (`PlannerView.tsx` + `/api/planner`) avec Pack QC Halal & Classique.
  - [x] **#2 Comparaison « Cette semaine vs Semaine prochaine »** (conseils *Prendre avant mercredi* vs *Attendre jeudi*).
  - [x] **#3 Simulateur chiffré « 1 arrêt vs 2 arrêts vs Imbattable »** en dollars exacts.
  - [x] **#4 Cartes de fidélité QC (PC Optimum, Scène+, Moi)** avec calcul du **prix net après points**.
  - [x] **#5 Détecteur de « Réduflation »** comparant les formats réels aux standards québécois (`454 g`, `500 g`, `2 L`, `1,75 L`…) dans `pricing.ts`, `CompareView` et `ProductModal`.
  - [x] **#7 Scanner de code-barres caméra** (`BarcodeScannerModal.tsx` + `/api/barcode/[code]` via Open Food Facts) avec fallback saisie UPC + exemples testables.
  - [x] **#8 Suivi de budget & compteur d'économies** (`BudgetView.tsx` + archivage depuis `ShoppingListView`).
  - [x] **#9 Liste familiale partagée en temps réel** (auto-polling 6 s actif dans `AppShell` + interrupteur dans `SyncModal`).
  - [x] **#10 Filtres « Halal » & « Aliments du Québec / Bio / Sans gluten »** intégrés dans `TopDealsStrip`, `CompareView`, `PlannerView` et `ProductModal`.
  - [x] **Intégration Supabase complète** : `@supabase/supabase-js`, `src/lib/storage.ts`, `supabase/schema.sql`, production Vercel `https://circulaire-qc.vercel.app/` vérifiée (`tablesReady: true`, `2 054+` relevés).
- [x] **V2.1 (Retours visuels & précision des données utilisateur)** :
  - [x] **Accueil Logos HD + Sélecteur multi-circulaires (`FlyerGrid.tsx`)** : Remplacement des miniatures basse qualité par des cartes **Logos HD groupées par bannière** ; clic sur une bannière avec 2+ circulaires ouvre un sélecteur expliquant les différences (circulaire hebdo, thématique, avant-première, spécial court) et les dates.
  - [x] **Correctif pixel-perfect de la vue circulaire (`FlyerViewer.tsx`)** : Résolution définitive du découpage/chevauchement des tuiles grâce à la formule exacte **Wishabi TMS bottom-up** (`tileY = scaledH - (r + 1) * 256 - pageTopPx`), tuiles `256.6px` anti-fissures, zoom haute résolution par défaut et alignement exact des zones cliquables.
  - [x] **Grandes images produits dans Comparer & Vedettes (`CompareView.tsx`, `TopDealsStrip.tsx`)** : Cartes visuelles avec grande photo produit (`h-52 sm:h-56`), titre en bas à gauche, gros prix en bas à droite + bascule vue compacte.
  - [x] **Cache mémoire client 0 ms (`src/lib/client-cache.ts`)** : Plus aucun rechargement en basculant `30 jours ↔ 3 mois ↔ 6 mois ↔ 1 an` dans `ProductModal` (avec préchargement silencieux des autres plages), ni en revenant sur une recherche, les favoris ou un circulaire déjà ouvert.
  - [x] **Multi-listes illimitées (`ShoppingListView.tsx`, `AppShell.tsx`, `db.ts`, `storage.ts`)** : Création d'autant de listes que voulu avec nom personnalisé, 8 couleurs, renommage, masquage/affichage, suppression et déplacement d'articles entre listes (synchronisé sur Supabase).
  - [x] **Refonte Analyse & Historique de prix (`analytics.ts`, `db.ts`, `storage.ts`, `ProductModal.tsx`, `PriceChart.tsx`, `SyncModal.tsx`)** :
    - Élimination des faux records aberrants (ex. `2,59 $` ou `59,99 $` sur des ailes Flamingo à `8,98 $`) via filtrage DB multi-tokens (2+ mots significatifs), scoring marque+similarité strict pour l'historique et **clôture ONS (`0.48×`–`2.15×`)**.
    - **Fiche Produit-First** : bannière d'alerte si moins cher ailleurs, section **« Prix dans tous les magasins cette semaine »** proéminente et triable (`Moins cher`, `Plus cher`, `$/100g`) avec barres comparatives et bouton Imbattable par magasin.
    - **3 styles d'affichage des statistiques configurables** (dans `SyncModal` et en 1 clic dans `ProductModal`, sauvegardés dans le profil) : **Essentiel (`/10` style Glouton)**, **Courbe classique (`/100`)** et **Expert (courbe en escalier Keepa + tableau des relevés vérifiés)**.

### 🚧 En cours
- [x] **Production Vercel + Supabase opérationnelle** : `https://circulaire-qc.vercel.app/` (déploiement automatique à chaque push sur `main`).
- [x] **Logos HD vectoriels des grandes bannières QC** (`public/icons/logos/*.svg` + `resolveHighResBannerLogo()` dans `src/lib/search-taxonomy.ts`) : Walmart, Pharmaprix, Maxi, Adonis, Super C, IGA, Metro, Provigo, Costco, Jean Coutu, Tigre Géant, Avril, Canadian Tire, Club Entrepôt, Brunet, Familiprix.
- [ ] **Prochaine étape validée par l'utilisateur — Roadmap V3 complète (`#1` à `#11`)** : voir le cahier des charges technique exhaustif dans **[`ROADMAP_V3.md`](./ROADMAP_V3.md)**.

### 📋 À faire — Feuille de route V3 validée par l'utilisateur (spécifications complètes + plan de tests dans [`ROADMAP_V3.md`](./ROADMAP_V3.md))
> **Consigne utilisateur** : Réaliser ces 11 points de façon approfondie, soignée et **validée par des tests** (tests unitaires + lint/build + tests API/visuels).

- [x] **#1 — Mode « Encerclage rapide »** dans `FlyerViewer.tsx` + `FlyerPageCanvas.tsx` (1 clic = encercle et ajoute/retire de la liste sans ouvrir la fiche ; bouton `📊 Fiche` au survol ; micro-vibration mobile ; compteur flottant).
- [x] **#2 — Filtre « Vraies aubaines 8/10+ » & « 🌙 Halal » sur le circulaire visuel** + tri de la vue *Grille & Prix* par note `/10` (`estimateQuickDealScore10` dans `pricing.ts`).
- [x] **#3 — Recherche instantanée DANS le circulaire ouvert** avec saut de page, surbrillance pulsante ambre/or, centrage caméra et raccourci `/` (`FlyerViewer.tsx` + `FlyerPageCanvas.tsx`).
- [x] **#4 — Comparaison côte à côte de 2 circulaires** en mode Desktop écran large (`FlyerPageCanvas.tsx` + `SplitFlyerView.tsx` avec zoom synchronisé optionnel).
- [x] **#5 — Détecteur de « Pièges de circulaire » québécois** (`detectFlyerTraps` dans `pricing.ts`, branché dans `flipp.ts`, badges `CompareView.tsx` et encadré détaillé `ProductModal.tsx` : achat multiple requis, carte membre obligatoire, limite de quantité, offre courte 1–3 j, piège `$/100g` vs `$/lb`).
- [x] **#6 — Section « Raretés & Records de la semaine »** (`/api/records` sur Supabase + SQLite avec clôture ONS anti-aberrations + composant `RecordsStrip.tsx` : plus bas prix historiques vérifiés & rabais rares ≥ 35 %, filtrables Halal / Mes favoris).
- [x] **#7 — Conseiller « Stockage & Congélation »** sur les grosses aubaines (`src/lib/storage-guide.ts` couvrant 35+ familles alimentaires + exclusion non-alimentaire + carte dans `ProductModal.tsx`).
- [x] **#8 — Calendrier saisonnier des meilleurs prix au Québec** (`src/lib/seasonality-qc.ts` couvrant les 12 mois + badge dans `ProductModal.tsx` + widget cliquable *En saison ce mois-ci au Québec* dans `CompareView.tsx`).
- [ ] **#9 — Portefeuille de cartes de fidélité** (codes-barres Code128/QR plein écran à la caisse pour PC Optimum, Scène+, Moi, Costco, Jean Coutu, Adonis — `LoyaltyWalletModal.tsx` + `barcode-svg.ts`, synchronisé Supabase).
- [ ] **#10 — Cumul de rabais (« Calculateur Couponing »)** sur chaque article de la liste (coupon papier, remise Checkout 51/Caddle/Eclipsa, bonus points perso → prix net réel & total économisé dans `BudgetView`).
- [ ] **#11 — Ordre personnalisé des rayons selon TON magasin** (réorganisation tactile `↑`/`↓` + glisser-déposer + profils de parcours dans `ShoppingListView.tsx`, synchronisé Supabase).
- [ ] *(Backlog ultérieur V4)* : Notifications Web Push VAPID, Supabase Realtime WebSockets, Supabase Auth optionnel, recettes/garde-manger.

---

## 4. Pièges connus
1. **`node:sqlite` (Node 22+)** : Utilisé en local / fallback sans compilation native. Sur Vercel sans Supabase, la DB bascule dans `/tmp/circulaireqc.db`.
2. **React 19 ESLint (`react-hooks/set-state-in-effect`)** : Ne jamais appeler `setState` de façon synchrone dans un `useEffect`. Pour les lectures cache client, lire `getClientCache()` pendant le rendu et incrémenter un compteur `tick` uniquement dans le `.then()` asynchrone.
3. **Flipp `/flipp/items/{id}`** : Le champ prix s'appelle `current_price` (et non `price`), et le lien direct marchand s'appelle `ttm_url`.
4. **Tuiles Wishabi (`FlyerPageCanvas.tsx` / `FlyerViewer.tsx`)** : Le système de coordonnées est **OpenLayers TMS bottom-up** (`tileY = (flyer.height / res) - (r + 1) * 256 - pageTopPx`). **Ne jamais imbriquer deux CSS `scale()` sous `willChange: "transform"`** : le navigateur rasterise sinon un bitmap basse résolution et rend le zoom flou. Toujours calculer `displayW`/`displayH` directement aux pixels réels avec `res = 1.0` et utiliser uniquement `translate3d()` pour le pan.
5. **Modaux en mode plein écran** : Le Top Layer Fullscreen du navigateur masque tout élément hors de `document.fullscreenElement`. Toujours utiliser `createPortal(..., document.fullscreenElement ?? document.body)` dans `ProductModal`, `PriceMatchSheet` et tout futur modal (`LoyaltyWalletModal`).
6. **URLs HTTP Wishabi** : Toujours normaliser via `normalizeHttpsUrl()`.
7. **Supabase `42501 permission denied for table`** : Nécessite les `GRANT ALL ON TABLE ... TO service_role` + `GRANT USAGE, SELECT ON ALL SEQUENCES ... TO service_role` (inclus dans `supabase/schema.sql`).
8. **Faux positifs d'historique de prix** : Ne jamais faire de `ILIKE '%mot%'` sur un seul mot générique (`poulet`). Exiger 2+ tokens + scoring de marque + clôture ONS (`0.48×`–`2.15×`), et calculer `min/median/max` uniquement sur les correspondances exactes.
9. **Logos de bannières flous Flipp** : Flipp renvoie des icônes PNG/JPG compressées (~80 px) pour Walmart, Pharmaprix, Maxi, Adonis, etc. Toujours passer par `resolveHighResBannerLogo(merchantName, fallbackUrl)` (`src/lib/search-taxonomy.ts`) et stocker les logos vectoriels HD dans `public/icons/logos/`.
10. **Costco Québec** : Absent de Flipp au Québec — alimenté en direct via `src/lib/costco.ts` (IDs circulaires `>= 990000000`, IDs articles `880000000..989999999`, logo `/icons/costco-logo.svg`).

---

## 5. Journal des sessions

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

### 2026-11-29 — Antigravity (Session 8 — V3 Lot 1 : Visionneuse Pro `#1`–`#4` + Suite de tests `tsx --test`)
- Livrés `#1`–`#4` (`FlyerPageCanvas.tsx`, `SplitFlyerView.tsx`, `FlyerViewer.tsx`, `pricing.ts`, 20 tests unitaires). Commit `48bcb83`.

### 2026-11-29 — Antigravity (Session 8 — V3 Lot 2 : Détecteur de pièges QC `#5` + Raretés & Records `#6`)
- Livrés `#5`–`#6` (`detectFlyerTraps`, `GET /api/records`, `RecordsStrip.tsx`, 27 tests unitaires). Commit `43e5b8a`.

### 2026-11-29 — Antigravity (Session 8 — V3 Lot 3 : Conseiller Stockage & Congélation `#7` + Calendrier Saisonnier QC `#8`)
- **Chantiers livrés** :
  - **#7 Conseiller Stockage & Congélation** : `src/lib/storage-guide.ts` (35+ familles alimentaires QC + exclusion non-alimentaire) + carte `❄️ Conseiller Réserve & Congélation` dans `ProductModal.tsx` (mise en valeur spéciale sur les aubaines ≥ 75/100).
  - **#8 Calendrier saisonnier QC** : `src/lib/seasonality-qc.ts` (12 mois québécois + 20 cycles produits) + badge saisonnier dans `ProductModal.tsx` + widget interactif cliquable *En saison ce mois-ci au Québec* dans `CompareView.tsx`.
- **Validation** : `npm test` (32/32 pass), `npm run lint` (0 erreur), `npm run build` (OK).







