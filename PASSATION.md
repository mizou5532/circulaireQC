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
    │   ├── types.ts                   # Tous les types V1 + V2
    │   ├── pricing.ts                 # $/100g & $/lb, rayons, détecteurs Halal/Québec/Bio, Fidélité QC, Réduflation
    │   ├── db.ts                      # Implémentation locale node:sqlite (Vercel-safe /tmp)
    │   ├── storage.ts                 # Façade asynchrone dual-backend (Supabase PostgreSQL -> fallback SQLite)
    │   ├── flipp.ts                   # Client Flipp/Wishabi + enrichissement V2
    │   └── analytics.ts               # Moteur Indice Vraie Aubaine + historique réel/hybride
    └── components/
        ├── AppShell.tsx               # Navigation Desktop/Mobile, sidebar liste, polling famille 6s, ?sync= QR
        ├── FlyerGrid.tsx              # Catalogue des circulaires + Avant-première + Favoris
        ├── TopDealsStrip.tsx          # Vedettes auto-collectées + filtre Halal uniquement
        ├── FlyerViewer.tsx            # Plein écran tuilé + drag-pan + Ctrl+molette + hotspots + Grille
        ├── CompareView.tsx            # Comparateur + filtres Halal/Québec/Bio/Sans gluten + prix net fidélité
        ├── PlannerView.tsx            # Planificateur panier, Pack QC Halal, simulateur 1/2 arrêts/Imbattable, cartes fidélité
        ├── ProductModal.tsx           # Fiche enrichie, graphique prix, comparables, Réduflation, Halal, Fidélité
        ├── PriceChart.tsx             # Graphique SVG interactif + médiane
        ├── ShoppingListView.tsx       # Mode En magasin, Scanner, Clôturer Budget, Imbattables
        ├── PriceMatchSheet.tsx        # Preuve plein écran caisse (Maxi/Walmart)
        ├── BarcodeScannerModal.tsx    # Scanner caméra BarcodeDetector + saisie UPC + preuves caisse
        ├── BudgetView.tsx             # Suivi budget hebdo, cumul économies, historique barres
        ├── FavoritesView.tsx          # Magasins favoris + produits suivis + packs démarrage QC
        └── SyncModal.tsx              # QR Code téléphone, Synchro famille temps réel, statut Supabase/SQLite
```

---

## 3. État d'avancement

### ✅ Fait (V1 + V1.5 + V2 complète + Supabase)
- [x] **V1** : Circulaires QC en direct, visionneuse plein écran tuilée, comparateur `$/100g` & `$/lb`, historique & Indice Vraie Aubaine, liste d'achats desktop/mobile, mode Imbattable plein écran, favoris/alertes, PWA hors-ligne.
- [x] **V1.5** : Vedettes auto-collectées (`/api/deals`), enrichissement détail Flipp (`/api/item/[id]`), drag-pan + zoom, Code QR synchro (`/?sync=`), packs de démarrage QC, workflow Cron GitHub Actions.
- [x] **V2 (toutes les fonctionnalités choisies par l'utilisateur : 1, 2, 3, 4, 5, 7, 8, 9, 10-Halal + Supabase)** :
  - [x] **#1 Planificateur « Panier de la semaine »** (`PlannerView.tsx` + `/api/planner`) avec Pack QC Halal & Classique.
  - [x] **#2 Comparaison « Cette semaine vs Semaine prochaine »** (conseils *Prendre avant mercredi* vs *Attendre jeudi*).
  - [x] **#3 Simulateur chiffré « 1 arrêt vs 2 arrêts vs Imbattable »** en dollars exacts.
  - [x] **#4 Cartes de fidélité QC (PC Optimum, Scène+, Moi)** avec calcul du **prix net après points**.
  - [x] **#5 Détecteur de « Réduflation »** comparant les formats réels aux standards québécois (`454 g`, `500 g`, `2 L`, `1,75 L`…) dans `pricing.ts`, `CompareView` et `ProductModal`.
  - [x] **#7 Scanner de code-barres caméra** (`BarcodeScannerModal.tsx` + `/api/barcode/[code]` via Open Food Facts) avec fallback saisie UPC + exemples testables.
  - [x] **#8 Suivi de budget & compteur d'économies** (`BudgetView.tsx` + archivage depuis `ShoppingListView`).
  - [x] **#9 Liste familiale partagée en temps réel** (auto-polling 6 s actif dans `AppShell` + interrupteur dans `SyncModal`).
  - [x] **#10 Filtres « Halal » & « Aliments du Québec / Bio / Sans gluten »** intégrés dans `TopDealsStrip`, `CompareView`, `PlannerView` et `ProductModal` (détection marques/bannières Halal QC : Zabiha, Mina, Al-Safa, Adonis, Aurès, etc. + exclusion porc/alcool en mode Halal).
  - [x] **Intégration Supabase complète** : `@supabase/supabase-js`, `src/lib/storage.ts` dual-backend automatique, `supabase/schema.sql`, `.env.example`, badge statut `Supabase Cloud ✓` vs `SQLite local` dans `SyncModal`.

### 🚧 En cours
- [x] **Production Vercel + Supabase 100 % opérationnelle** : `https://circulaire-qc.vercel.app/` (`GET /api/health` → `tablesReady: true`, `hasServiceKey: true`, `2 054+` relevés réels enregistrés dans Supabase PostgreSQL, synchro cloud profil/liste vérifiée).
- [ ] En attente des premiers retours d'utilisation réelle (ordinateur + téléphone en magasin) pour les ajustements V2.1 / V3.

### 📋 À faire (Backlog V3)
- [ ] **Notifications Web Push réelles (VAPID)** sur téléphone pour les alertes de prix cible et les sorties en avant-première.
- [ ] **Supabase Realtime (WebSockets)** en remplacement du polling 6 s pour la liste familiale dès que le projet Supabase est connecté.
- [ ] **Authentification optionnelle Supabase Auth** (Magic Link / Google) en plus du Code de synchro rapide.
- [ ] **Recettes / idées de soupers (#6)** selon les rabais de la semaine (si l'utilisateur souhaite l'ajouter plus tard).

---

## 4. Pièges connus
1. **`node:sqlite` (Node 22+)** : Utilisé en local / fallback sans compilation native. Sur Vercel sans Supabase, la DB bascule dans `/tmp/circulaireqc.db` (éphémère entre cold starts — d'où l'intérêt de brancher Supabase!).
2. **React 19 ESLint (`react-hooks/set-state-in-effect`)** : Ne jamais appeler `setState` de façon synchrone dans un `useEffect`.
3. **Flipp `/flipp/items/{id}`** : Le champ prix s'appelle `current_price` (et non `price`). Géré via `it.current_price ?? it.price` dans `flipp.ts`.
4. **URLs HTTP Wishabi** : Toujours normaliser via `normalizeHttpsUrl()`.
5. **Supabase `42501 permission denied for table`** : Sur les projets Supabase récents, les tables créées via SQL Editor nécessitent des `GRANT ALL ON TABLE ... TO service_role` + `GRANT USAGE, SELECT ON ALL SEQUENCES ... TO service_role` explicites (inclus dans `supabase/schema.sql`).

---

## 5. Journal des sessions

### 2026-11-29 — Antigravity (Session 1 — V1 initiale)
- Création du dépôt complet Next.js 16 + Tailwind v4 + `node:sqlite` + PWA + `PASSATION.md`. Commit `26b1f17`.

### 2026-11-29 — Antigravity (Session 2 — V1.5)
- Vedettes auto-collectées (`/api/deals`), enrichissement `/api/item/[id]`, drag-pan + zoom, synchro QR code, packs de démarrage, Cron GitHub Actions. Commit `47cbfda`.

### 2026-11-29 — Antigravity (Session 3 — V2 Complète + Supabase)
- **Demandes utilisateur** : Implémenter les fonctionnalités 1, 2, 3, 4, 5, 7, 8, 9, 10 (focus **Halal**) + **Supabase** + accès au lien du site.
- **Réalisations** :
  - Ajout du backend dual-mode **Supabase PostgreSQL + fallback SQLite** (`src/lib/storage.ts`, `supabase/schema.sql`, `.env.example`, `@supabase/supabase-js`) et compatibilité Vercel `/tmp`.
  - Implémentation complète de `PlannerView` + `/api/planner` (#1, #2, #3, #4, #10-Halal), `BarcodeScannerModal` + `/api/barcode/[code]` (#7), `BudgetView` (#8), polling familial temps réel (#9), détecteur de Réduflation (#5), calculateur fidélité QC (#4) et filtres Halal/Aliments du Québec (#10) partout dans l'interface.
