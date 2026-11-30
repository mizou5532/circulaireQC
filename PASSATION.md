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
- [ ] En attente de validation utilisateur sur la mise à jour V2.1 déployée.

### 📋 À faire (Backlog V3)
- [ ] **Notifications Web Push réelles (VAPID)** sur téléphone pour les alertes de prix cible et les sorties en avant-première.
- [ ] **Supabase Realtime (WebSockets)** en remplacement du polling 6 s pour la liste familiale.
- [ ] **Authentification optionnelle Supabase Auth** (Magic Link / Google) en plus du Code de synchro rapide.
- [ ] **Recettes / idées de soupers (#6)** selon les rabais de la semaine (optionnel).

---

## 4. Pièges connus
1. **`node:sqlite` (Node 22+)** : Utilisé en local / fallback sans compilation native. Sur Vercel sans Supabase, la DB bascule dans `/tmp/circulaireqc.db`.
2. **React 19 ESLint (`react-hooks/set-state-in-effect`)** : Ne jamais appeler `setState` de façon synchrone dans un `useEffect`. Pour les lectures cache client, lire `getClientCache()` pendant le rendu et incrémenter un compteur `tick` uniquement dans le `.then()` asynchrone.
3. **Flipp `/flipp/items/{id}`** : Le champ prix s'appelle `current_price` (et non `price`). Géré via `it.current_price ?? it.price` dans `flipp.ts`.
4. **Tuiles Wishabi (`FlyerViewer.tsx`)** : Le système de coordonnées des tuiles `https://f.wishabi.net/<path><zoom>_<col>_<row>.jpg` est **OpenLayers TMS bottom-up** (`row = 0` en bas du circulaire à `y = -height`, `row = maxRow` en haut). Formule vérifiée au pixel : `tileY = (flyer.height / res) - (r + 1) * 256 - pageTopPx`.
5. **URLs HTTP Wishabi** : Toujours normaliser via `normalizeHttpsUrl()`.
6. **Supabase `42501 permission denied for table`** : Sur les projets Supabase récents, les tables créées via SQL Editor nécessitent des `GRANT ALL ON TABLE ... TO service_role` + `GRANT USAGE, SELECT ON ALL SEQUENCES ... TO service_role` explicites (inclus dans `supabase/schema.sql`).
7. **Faux positifs d'historique de prix** : Ne jamais faire de `ILIKE '%mot%'` sur un seul mot générique (`poulet`, `lait`, `boeuf`) — cela mélange des bouillons à `2,59 $`, du frais à la livre et des boîtes 4 kg à `59,99 $`. Toujours exiger 2+ tokens + scoring de marque + clôture ONS (`0.48×`–`2.15×`), et calculer `min/median/max` uniquement sur les correspondances exactes.

---

## 5. Journal des sessions

### 2026-11-29 — Antigravity (Session 1 — V1 initiale)
- Création du dépôt complet Next.js 16 + Tailwind v4 + `node:sqlite` + PWA + `PASSATION.md`. Commit `26b1f17`.

### 2026-11-29 — Antigravity (Session 2 — V1.5)
- Vedettes auto-collectées (`/api/deals`), enrichissement `/api/item/[id]`, drag-pan + zoom, synchro QR code, packs de démarrage, Cron GitHub Actions. Commit `47cbfda`.

### 2026-11-29 — Antigravity (Session 3 — V2 Complète + Supabase)
- Implémentation des fonctionnalités #1, #2, #3, #4, #5, #7, #8, #9, #10 (Halal) + Supabase PostgreSQL (`src/lib/storage.ts`, `supabase/schema.sql`, `/api/health`) et mise en ligne vérifiée sur `https://circulaire-qc.vercel.app/`. Commits jusqu'à `74af4c1`.

### 2026-11-29 — Antigravity (Session 4 — V2.1 Refonte Visuelle, Cache 0 ms, Multi-Listes & Précision Stats)
- **Demandes utilisateur (avec captures réelles)** :
  1. Remplacer les couvertures floues de l'accueil par des logos HD par compagnie + sélecteur multi-circulaires expliquant les différences.
  2. Corriger complètement l'affichage coupé/chevauché de la visionneuse circulaire.
  3. Agrandir massivement les photos produits dans Comparer (photo principale, titre bas-gauche, prix bas-droite).
  4. Supprimer les rechargements répétés lors du changement de période (`30 jours` ↔ `3 mois` ↔ `6 mois` ↔ `1 an`) et de navigation.
  5. Offrir un contrôle complet multi-listes illimitées (nom, couleur, masquer, supprimer, déplacer).
  6. Corriger les statistiques aberrantes (`2,59 $` / `59,99 $` sur ailes Flamingo), passer en fiche **Produit-First** comparant tous les magasins (du moins cher au plus cher) et ajouter plusieurs styles d'affichage configurables dans les paramètres.
- **Fichiers créés / modifiés** : `src/lib/client-cache.ts`, `src/lib/types.ts`, `src/lib/db.ts`, `src/lib/storage.ts`, `src/lib/analytics.ts`, `src/app/api/profile/route.ts`, `src/components/FlyerGrid.tsx`, `src/components/FlyerViewer.tsx`, `src/components/CompareView.tsx`, `src/components/TopDealsStrip.tsx`, `src/components/FavoritesView.tsx`, `src/components/ShoppingListView.tsx`, `src/components/PriceChart.tsx`, `src/components/ProductModal.tsx`, `src/components/SyncModal.tsx`, `src/components/AppShell.tsx`, `PASSATION.md`. Commit `bf1dbbf`.

### 2026-11-29 — Antigravity (Session 5 — V2.2 Correctifs Affichage, Favoris Vibrants, Arbre d'Affinage, Liens Magasins & Plein Écran Cinéma)
- **Demandes utilisateur (avec 4 nouvelles captures)** :
  1. Corriger le chevauchement texte/prix sur les cartes quand `priceDisplay` était long (ex. `7,49 $ /lb - 16,51$/kg` qui écrasait le titre).
  2. Rendre la page **Favoris** beaucoup plus vivante, colorée, ludique et directement cliquable (grandes cartes bannières teintées aux couleurs de la marque + ouverture au clic + ajout rapide).
  3. Améliorer fortement la recherche et la classification (**Arbre d'affinage interactif** étape par étape : Viande fraîche vs Charcuterie tranchée vs Pané/surgelé, Désossée vs Avec os, Sans peau, Au poids vs Emballage, etc.) + emojis alimentaires.
  4. Corriger le bug empêchant la fiche produit de s'ouvrir en **mode plein écran** (`createPortal` dans `document.fullscreenElement ?? document.body` pour `ProductModal` et `PriceMatchSheet`).
  5. Ajouter un bouton **« Ouvrir sur le site »** sur la fiche produit (utilisant `ttm_url` direct de Flipp quand disponible + liens officiels des catalogues QC majeurs).
  6. Refonte complète du **mode plein écran circulaire** : suppression des 3 grosses bandes blanches, fond assorti à la couleur du circulaire / Noir pur / Blanc pur, contrôles flottants en verre dépoli très discrets, **zoom direct à la molette** (centré sur le curseur, sans `Ctrl`) et **déplacement libre au clic-glisser**.
- **Fichiers créés / modifiés** : `src/lib/search-taxonomy.ts`, `src/lib/pricing.ts`, `src/lib/flipp.ts`, `src/components/CompareView.tsx`, `src/components/FavoritesView.tsx`, `src/components/FlyerViewer.tsx`, `src/components/ProductModal.tsx`, `src/components/PriceMatchSheet.tsx`, `src/components/TopDealsStrip.tsx`, `src/components/AppShell.tsx`, `PASSATION.md`. Commit `a92e4c9`.

### 2026-11-29 — Antigravity (Session 6 — V2.3 Costco Québec, Filtres Magasins Personnalisés, Zoom Ultra-HD & Détourage Tactile)
- **Demandes utilisateur** :
  1. Ajouter une option **« Mes favoris »** et des **filtres personnalisés de magasins** (titre, emoji, sélection précise de bannières, création/modification/suppression) dans **Comparer**.
  2. Corriger la baisse de qualité au zoom dans les circulaires (`pasted.png`) pour garder une netteté maximale même à 200 %–300 %, et améliorer la sensation/le détourage au survol des aliments.
  3. Ajouter **Costco Québec** (absent de l'API Flipp locale) dans les circulaires, le comparateur, les favoris et les filtres personnalisés.
- **Réalisations** :
  - **Costco Québec complet (`src/lib/costco.ts`, `public/icons/costco-logo.svg`, `src/lib/flipp.ts`)** : Intégration en direct des circulaires et rabais relevés en entrepôt Costco Québec (550+ articles/semaine avec photos réelles, prix exacts en entrepôt, économies instantanées, dates d'expiration et lien `Costco.ca`), injectés dans l'accueil (logo HD vectoriel + sélecteur multi-circulaires), le lecteur, le comparateur et les favoris.
  - **Filtres de magasins dans Comparer (`CompareView.tsx`, `types.ts`, `db.ts`, `storage.ts`, `api/profile/route.ts`, `AppShell.tsx`)** : Pilule **❤️ Mes favoris** + créateur/éditeur illimité de **filtres personnalisés de magasins** (titre, emoji, cases à cocher des bannières QC) synchronisés sur Supabase.
  - **Zoom Ultra-HD sans flou + Détourage tactile (`FlyerViewer.tsx`)** : Suppression du double `scale()` sous `willChange: "transform"` qui pixellisait les tuiles GPU ; rendu direct aux pixels natifs (`res = 1.0`, jusqu'à 4K) + effet projecteur/élévation fluide (`scale-[1.022]`, contour lumineux blanc+forêt, pilule flottante aperçu + bouton `+ Liste`).



