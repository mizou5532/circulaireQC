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
├── ROADMAP_V3.md                      # Cahier des charges V3 complet (#1–#11 ✅)
├── AGENTS.md / CLAUDE.md              # Directives agents pointant vers PASSATION.md
├── README.md                          # Guide démarrage + déploiement Vercel/Supabase
├── .env.example                       # Modèle variables Supabase
├── supabase/schema.sql                # Schéma PostgreSQL prêt à coller dans Supabase SQL Editor
├── .github/workflows/sync-flyers.yml  # Cron collecte hebdo mardi/mercredi/jeudi QC
├── public/                            # manifest.json, sw.js, icons/ + icons/logos/*.svg (15 logos HD)
└── src/
    ├── app/
    │   ├── layout.tsx / globals.css / page.tsx
    │   └── api/
    │       ├── health/route.ts        # GET diagnostic Supabase / SQLite
    │       ├── flyers/route.ts        # GET circulaires QC + Costco + stats DB
    │       ├── flyers/[id]/route.ts   # GET pages + articles + pièges QC + enregistrement snapshots
    │       ├── item/[id]/route.ts     # GET détail Flipp (poids exact, pièges, réduflation, fidélité, halal, lien direct)
    │       ├── deals/route.ts         # GET vedettes auto-collectées + mode ?halal=1
    │       ├── records/route.ts       # GET Raretés & Records (plus bas historiques ONS + rabais rares ≥35 %, halal/favoris)
    │       ├── promos/route.ts        # GET Grandes Promos & Surprises de la semaine (multi-aspects + duel bannières)
    │       ├── search/route.ts        # GET comparaison multi-magasins + Costco + snapshots
    │       ├── analytics/route.ts     # GET score Vraie Aubaine + historique + comparables + réduflation
    │       ├── planner/route.ts       # POST panier de la semaine, simulateur 1/2 arrêts/Imbattable, cette sem. vs proch.
    │       ├── barcode/[code]/route.ts# GET Open Food Facts UPC -> offres circulaires QC en direct
    │       ├── sync-flyers/route.ts   # POST collecte batch bannières QC majeures
    │       └── profile/route.ts       # GET / PUT synchro cloud (listes, favoris, budget, portefeuille fidélité, ordre rayons)
    ├── lib/
    │   ├── types.ts                   # Tous les types V1–V3 (pièges, records, portefeuille fidélité, couponing, ordre rayons)
    │   ├── client-cache.ts            # Cache mémoire client (TTL 15 min) pour bascules 0 ms sans rechargement
    │   ├── pricing.ts                 # $/100g & $/lb, rayons (pluriels FR), Halal/QC/Bio, Fidélité, Réduflation, score /10, pièges QC
    │   ├── search-taxonomy.ts         # 20 vrais logos officiels HD, liens directs magasins, arbre d'affinage intelligent
    │   ├── storage-guide.ts           # Base culinaire QC (35+ familles) : stockage & congélation (#7)
    │   ├── seasonality-qc.ts          # Calendrier saisonnier 12 mois QC + produits du mois (#8)
    │   ├── barcode-svg.ts             # Générateur pur TS Code 128C/128B & EAN-13 SVG haute netteté (#9)
    │   ├── shopping-helpers.ts        # Calculateur Couponing net (#10) + ordre personnalisé des rayons & parcours (#11)
    │   ├── appearance.ts              # Thèmes (6 surfaces jour/nuit/OLED/auto), 7 palettes couleurs, dispositions & préférences
    │   ├── promos-engine.ts           # Moteur Grandes Promos & Surprises de la semaine (6 angles + duel bannières)
    │   ├── url-nav.ts                 # Persistance URL (?tab=, ?flyer=, ?split=1, ?q=) au rafraîchissement F5 + Précédent/Suivant
    │   ├── costco.ts                  # Intégration live Costco Québec
    │   ├── db.ts                      # Implémentation locale node:sqlite (Vercel-safe /tmp, extras_json V3/V3.1)
    │   ├── storage.ts                 # Façade asynchrone dual-backend (Supabase PostgreSQL -> fallback SQLite)
    │   ├── flipp.ts                   # Client Flipp/Wishabi + enrichissement V2/V3
    │   ├── analytics.ts               # Moteur Indice Vraie Aubaine précis (similarité marque+tokens + clôture ONS)
    │   └── __tests__/                 # 56 tests unitaires automatisés (`npm test` via tsx --test)
    └── components/
        ├── AppShell.tsx               # Navigation Desktop/Mobile (7 onglets dont Grandes Promos), URL F5 sync, icône ⚙️ Réglages
        ├── FlyerGrid.tsx              # Accueil 20 vrais logos officiels HD (cartes / dense / liste) + multi-circulaires
        ├── PromosView.tsx             # Onglet « Grandes Promos » : radar surprises, duel bannières, protéines, fruits/légumes, fidélité/éclair
        ├── RecordsStrip.tsx           # Raretés & Records de la semaine (Plus bas historiques + Rabais rares ≥35 %, Halal/Favoris)
        ├── TopDealsStrip.tsx          # Vedettes auto-collectées + filtre Halal + cache client
        ├── FlyerPageCanvas.tsx        # Moteur Ultra-HD TMS natif réutilisable + Encerclage rapide + halos 8/10+ / Halal / recherche
        ├── FlyerViewer.tsx            # Plein écran cinéma + Encerclage rapide (#1) + filtres (#2) + recherche `/` (#3)
        ├── SplitFlyerView.tsx         # Comparaison côte à côte de 2 circulaires Ultra-HD + zoom synchronisé (#4)
        ├── CompareView.tsx            # Grandes images + arbre d'affinage + badges pièges (#5) + widget En saison (#8) + sync ?q=
        ├── PlannerView.tsx            # Planificateur panier, Pack QC Halal, simulateur 1/2 arrêts/Imbattable, cartes fidélité
        ├── ProductModal.tsx           # Fiche Produit-First + pièges (#5) + Stockage & Congélation (#7) + Saisonnier QC (#8)
        ├── PriceChart.tsx             # Graphique SVG interactif (lissé classique & escalier Keepa + ligne prix régulier)
        ├── ShoppingListView.tsx       # Multi-listes + bouton Cartes (#9) + Couponing net (#10) + Ordre personnalisé des rayons (#11)
        ├── LoyaltyWalletModal.tsx     # Portefeuille fidélité QC (Code128/EAN13/QR plein écran lumineux + scan caméra, createPortal)
        ├── PriceMatchSheet.tsx        # Preuve plein écran caisse (Maxi/Walmart) protégée `.qc-keep-light`
        ├── BarcodeScannerModal.tsx    # Scanner caméra BarcodeDetector + saisie UPC + preuves caisse
        ├── BudgetView.tsx             # Suivi budget hebdo, cumul économies (circulaires + coupons), historique barres
        ├── FavoritesView.tsx          # Magasins favoris + produits suivis + packs démarrage QC + cache client
        └── SettingsModal.tsx          # Centre de Réglages complet (5 onglets : Thème/Couleurs, Disposition, Épicerie/Lecteur, Synchro/Région, Données/Backup)
```

---

## 3. État d'avancement

### ✅ Fait (V1 + V1.5 + V2 + V2.1–V2.4 + V3 Complète `#1` à `#11` + V3.1 Réglages & Thèmes + V3.2 Logos Officiels, URL F5 & Grandes Promos)
- [x] **V1** : Circulaires QC en direct, visionneuse plein écran tuilée, comparateur `$/100g` & `$/lb`, historique & Indice Vraie Aubaine, liste d'achats desktop/mobile, mode Imbattable plein écran, favoris/alertes, PWA hors-ligne.
- [x] **V1.5** : Vedettes auto-collectées (`/api/deals`), enrichissement détail Flipp (`/api/item/[id]`), drag-pan + zoom, Code QR synchro (`/?sync=`), packs de démarrage QC, workflow Cron GitHub Actions.
- [x] **V2 (fonctionnalités 1, 2, 3, 4, 5, 7, 8, 9, 10-Halal + Supabase)** : Planificateur panier, Cette semaine vs Semaine prochaine, Simulateur 1/2 arrêts/Imbattable, Fidélité QC, Réduflation, Scanner UPC caméra, Budget, Liste familiale temps réel 6s, Halal/QC/Bio, Supabase PostgreSQL en production (`https://circulaire-qc.vercel.app/`).
- [x] **V2.1–V2.4** : Accueil Logos HD, correctif TMS bottom-up Ultra-HD sans flou, grandes images Comparer, cache client 0 ms, multi-listes illimitées, stats anti-aberrations ONS + fiche Produit-First + 3 styles d'analyse, Costco Québec live, filtres magasins personnalisés.
- [x] **V3 Complète (`#1` à `#11`) — 100 % implémentée & validée** :
  - [x] **#1 — Mode « Encerclage rapide »** dans `FlyerViewer.tsx` + `FlyerPageCanvas.tsx` (1 clic = encercle et ajoute/retire de la liste sans ouvrir la fiche ; bouton `📊 Fiche` au survol ; micro-vibration mobile ; compteur flottant).
  - [x] **#2 — Filtre « Vraies aubaines 8/10+ » & « 🌙 Halal » sur le circulaire visuel** + tri de la vue *Grille & Prix* par note `/10` (`estimateQuickDealScore10` dans `pricing.ts`).
  - [x] **#3 — Recherche instantanée DANS le circulaire ouvert** avec saut de page, surbrillance pulsante ambre/or, centrage caméra et raccourci `/` (`FlyerViewer.tsx` + `FlyerPageCanvas.tsx`).
  - [x] **#4 — Comparaison côte à côte de 2 circulaires** en mode Desktop écran large (`FlyerPageCanvas.tsx` + `SplitFlyerView.tsx` avec zoom synchronisé optionnel).
  - [x] **#5 — Détecteur de « Pièges de circulaire » québécois** (`detectFlyerTraps` dans `pricing.ts`, branché dans `flipp.ts`, badges `CompareView.tsx` et encadré détaillé `ProductModal.tsx` : achat multiple requis, carte membre obligatoire, limite de quantité, offre courte 1–3 j, piège `$/100g` vs `$/lb`).
  - [x] **#6 — Section « Raretés & Records de la semaine »** (`/api/records` sur Supabase + SQLite avec clôture ONS anti-aberrations + composant `RecordsStrip.tsx` : plus bas prix historiques vérifiés & rabais rares ≥ 35 %, filtrables Halal / Mes favoris).
  - [x] **#7 — Conseiller « Stockage & Congélation »** sur les grosses aubaines (`src/lib/storage-guide.ts` couvrant 35+ familles alimentaires + exclusion non-alimentaire + carte dans `ProductModal.tsx`).
  - [x] **#8 — Calendrier saisonnier des meilleurs prix au Québec** (`src/lib/seasonality-qc.ts` couvrant les 12 mois + badge dans `ProductModal.tsx` + widget cliquable *En saison ce mois-ci au Québec* dans `CompareView.tsx`).
  - [x] **#9 — Portefeuille de cartes de fidélité** (`src/lib/barcode-svg.ts` Code 128C/128B & EAN-13 SVG pur TS + QR via `qrcode`, `LoyaltyWalletModal.tsx` avec affichage plein écran blanc pur à la caisse + scan caméra `BarcodeDetector` + `createPortal`, persisté dans `extras_json` SQLite + Supabase).
  - [x] **#10 — Cumul de rabais (« Calculateur Couponing »)** (`src/lib/shopping-helpers.ts` + tiroir inline `+ Coupon` dans `ShoppingListView.tsx` : coupon papier/Websaver, Checkout 51/Caddle/Eclipsa, bonus points perso → prix net réel ≥ 0,00 $ et économies cumulées dans `BudgetView.tsx`).
  - [x] **#11 — Ordre personnalisé des rayons selon TON magasin** (`src/lib/shopping-helpers.ts` + éditeur tactile `↑`/`↓` + glisser-déposer Desktop + 3 modèles de parcours + profils par bannière dans `ShoppingListView.tsx`, persisté dans `extras_json` SQLite + Supabase).
- [x] **V3.1 — Centre de Réglages (`⚙️`), Thèmes, Couleurs & Dispositions (`04f98c8`)** :
  - Icône compacte `⚙️` dans l'en-tête (`AppShell.tsx`) ouvrant `SettingsModal.tsx` (`createPortal`, 5 onglets), 6 surfaces (dont Mode Nuit, Noir OLED, Auto), 7 palettes de couleurs, dispositions multi-vues (`FlyerGrid`), export/import JSON et persistance cloud `appearance`.
- [x] **V3.2 — Vrais logos officiels (20 bannières), Persistance URL au rafraîchissement (`F5`), Nouvel onglet « Grandes Promos » & Audit Chrome E2E** :
  - Remplacement de tous les dessins vectoriels par **20 vrais logos officiels HD** (Wikimedia Commons + sites officiels QC : Maxi, Super C, IGA, Metro, Provigo, Walmart 2025 Spark, Adonis, Costco, Jean Coutu, Pharmaprix, Avril, Rachelle Béry, Giant Tiger, Canadian Tire, Wholesale Club, Brunet, Familiprix, Mayrand, Marché Richelieu, T&T) validés visuellement + verrouillés par test unitaire.
  - **Persistance URL complète (`src/lib/url-nav.ts`)** : `?tab=...`, `?flyer=<id>`, `?split=1`, `?q=...` synchronisés en direct (`pushState`/`replaceState` + `popstate` Précédent/Suivant) pour qu'un rafraîchissement (`F5`) conserve exactement l'onglet, le circulaire ou la recherche ouverts.
  - **Nouvel onglet « 🔥 Grandes Promos » (`/api/promos`, `src/lib/promos-engine.ts`, `src/components/PromosView.tsx`)** : radar intelligent des surprises de la semaine découpé en 6 angles (*Top surprises*, *Chocs Protéines*, *Surprises Fruits & Légumes + Saison QC*, *Essentiels & Garde-manger*, *Points Fidélité & Offres éclair*, *Duel des bannières*), filtrable Halal / Mes bannières / Sans pièges.
  - **Audit complet navigation & boutons dans Google Chrome headless** : 0 erreur JS, 0 image brisée (30/30 logos), header strictement sur une seule ligne, boutons `+ Liste` isolés sans ouverture accidentelle de modal, correctif `$/100g` sur le beurre + pluriels français dans `classifyAisle`.

### 📋 Backlog ultérieur (V4)
- [ ] Notifications Web Push VAPID, Supabase Realtime WebSockets, Supabase Auth optionnel, recettes/garde-manger.

---

## 4. Pièges connus
1. **`node:sqlite` (Node 22+)** : Utilisé en local / fallback sans compilation native. Sur Vercel sans Supabase, la DB bascule dans `/tmp/circulaireqc.db`.
2. **React 19 ESLint (`react-hooks/set-state-in-effect`)** : Ne jamais appeler `setState` de façon synchrone dans un `useEffect`. Pour les lectures cache client, lire `getClientCache()` pendant le rendu et incrémenter un compteur `tick` uniquement dans le `.then()` asynchrone.
3. **Flipp `/flipp/items/{id}`** : Le champ prix s'appelle `current_price` (et non `price`), et le lien direct marchand s'appelle `ttm_url`.
4. **Tuiles Wishabi (`FlyerPageCanvas.tsx` / `FlyerViewer.tsx`)** : Le système de coordonnées est **OpenLayers TMS bottom-up** (`tileY = (flyer.height / res) - (r + 1) * 256 - pageTopPx`). **Ne jamais imbriquer deux CSS `scale()` sous `willChange: "transform"`** : le navigateur rasterise sinon un bitmap basse résolution et rend le zoom flou. Toujours calculer `displayW`/`displayH` directement aux pixels réels avec `res = 1.0` et utiliser uniquement `translate3d()` pour le pan.
5. **Modaux en mode plein écran** : Le Top Layer Fullscreen du navigateur masque tout élément hors de `document.fullscreenElement`. Toujours utiliser `createPortal(..., document.fullscreenElement ?? document.body)` dans `ProductModal`, `PriceMatchSheet`, `LoyaltyWalletModal` et `SettingsModal`.
6. **URLs HTTP Wishabi** : Toujours normaliser via `normalizeHttpsUrl()`.
7. **Supabase `42501 permission denied for table`** : Nécessite les `GRANT ALL ON TABLE ... TO service_role` + `GRANT USAGE, SELECT ON ALL SEQUENCES ... TO service_role` (inclus dans `supabase/schema.sql`).
8. **Faux positifs d'historique de prix** : Ne jamais faire de `ILIKE '%mot%'` sur un seul mot générique (`poulet`). Exiger 2+ tokens + scoring de marque + clôture ONS (`0.48×`–`2.15×`), et calculer `min/median/max` uniquement sur les correspondances exactes.
9. **Logos de bannières flous Flipp** : Flipp renvoie des icônes PNG/JPG compressées (~80 px). Toujours passer par `resolveHighResBannerLogo(merchantName, fallbackUrl)` (`src/lib/search-taxonomy.ts`) relié aux **20 vrais logos officiels** dans `public/icons/logos/`.
10. **Costco Québec** : Absent de Flipp au Québec — alimenté en direct via `src/lib/costco.ts` (IDs circulaires `>= 990000000`, IDs articles `880000000..989999999`).
11. **Accords féminins/pluriels en français dans les regex** : Utiliser `desossee?s?`, `poitrines?`, `framboises?`, `fraises?`, `mures?`, `hachee?s?` avec `\b` (corrigé et verrouillé par `pricing.test.ts`).
12. **Surfaces claires protégées en mode Sombre / OLED** : Les écrans caisse (`PriceMatchSheet`, code-barres plein écran `LoyaltyWalletModal`, QR code `SettingsModal`) et les vitrines de logos bannières (`FlyerGrid`, `PromosView`) portent la classe `.qc-keep-light` afin de rester sur fond blanc net même en mode Nuit / OLED.
13. **Ne jamais passer `row.unit_badge` dans `parseNormalizedUnit()`** : Un `unit_badge` déjà calculé (ex. `1,09 $/100g`) ferait croire à `parseNormalizedUnit()` que le prix total de l'article est un prix `/100g`. Passer uniquement `product_name` et `sale_story`.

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

### 2026-11-29 — Antigravity (Session 8 — V3 Complète `#1` à `#11` en 4 lots testés & déployés)
- **Lot 1 (`48bcb83`)** : `#1` Encerclage rapide, `#2` Filtre Aubaines 8/10+ & Halal + tri `/10`, `#3` Recherche instantanée dans le circulaire (`/`), `#4` Comparaison côte à côte 2 circulaires (`FlyerPageCanvas.tsx` + `SplitFlyerView.tsx`) + script `npm test`.
- **Lot 2 (`43e5b8a`)** : `#5` Détecteur de pièges QC (`detectFlyerTraps`) + `#6` Section Raretés & Records (`/api/records` + `RecordsStrip.tsx`).
- **Lot 3 (`dd84725`)** : `#7` Conseiller Stockage & Congélation (`storage-guide.ts`) + `#8` Calendrier saisonnier QC 12 mois (`seasonality-qc.ts`).
- **Lot 4 (`13d4f45`)** : `#9` Portefeuille de cartes de fidélité QC (`barcode-svg.ts` + `LoyaltyWalletModal.tsx`), `#10` Calculateur Couponing net (`shopping-helpers.ts` + `ShoppingListView.tsx` + `BudgetView.tsx`), `#11` Ordre personnalisé des rayons, vérifié en production sur Vercel + Supabase.

### 2026-11-29 — Antigravity (Session 9 — V3.1 Centre de Réglages `⚙️`, Thèmes, Couleurs & Dispositions)
- `src/lib/appearance.ts`, `src/components/SettingsModal.tsx` (remplace `SyncModal.tsx`), 6 surfaces + 7 palettes + dispositions live + export/import JSON + persistance cloud `appearance`. Commit `04f98c8`.

### 2026-11-30 — Antigravity (Session 10 — V3.2 Vrais Logos Officiels, Persistance F5, Nouvel Onglet « Grandes Promos » & Audit Chrome E2E)
- **20 vrais logos officiels HD** téléchargés (Wikimedia Commons + sites officiels QC) dans `public/icons/logos/` et vérifiés visuellement sur planche contact + `HD_BANNER_LOGOS` (`search-taxonomy.ts`).
- **Persistance URL au rafraîchissement (`F5`) & Précédent/Suivant** (`src/lib/url-nav.ts`, `AppShell.tsx`, `CompareView.tsx`) : `?tab=`, `?flyer=`, `?split=1`, `?q=`.
- **Nouvel onglet « 🔥 Grandes Promos »** (`/api/promos`, `src/lib/promos-engine.ts`, `src/components/PromosView.tsx`) : radar des surprises de la semaine (6 angles intelligents + duel des bannières + filtres Halal / Mes bannières / Sans pièges).
- **Audit complet Chrome headless + correctifs** : barre d'en-tête strictement 1 ligne à 1440 px, fix calcul `$/100g` beurre dans `promos-engine.ts`, pluriels français dans `classifyAisle`, déduplication par bannière+produit, `role="dialog"` sur `LoyaltyWalletModal`.
- **Validation** : `npm test` (56/56 pass), `npm run lint` (0 erreur, 0 avertissement), `npm run build` (OK), E2E Google Chrome complet (tous onglets, modaux, réglages, `+ Liste`, logos, `Page.reload`, 0 exception JS).










