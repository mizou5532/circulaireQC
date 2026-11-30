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
   - Vitrine **« Vedettes de la semaine »** (`TopDealsStrip`) directement sur l'accueil avec pré-collecte automatique des grandes bannières québécoises (Maxi, Super C, IGA, Metro, Provigo, Walmart) filtrables par rayon.
   - **Panneau latéral permanent « Ma Liste »** à droite (`xl`) pour voir sa liste et le total estimé se construire en direct pendant la consultation.
   - **Comparateur multi-magasins** avec normalisation automatique `$/100g`, `$/lb`, `$/100ml`, `$/u.`.
   - **Fiche Statistiques Produit enrichie** : détail exact Flipp (`/api/item/[id]` pour poids exact `454 g`, mention légale, rabais exact en `$`), historique de prix sélectionnable (`30 j`, `3 mois`, `6 mois`, `1 an`), **Indice « Vraie Aubaine » (0–100)**, prix min/médiane/max, cycle promo estimé et offres concurrentes en direct.
2. **Téléphone (usage en magasin — rapidité & caisse)** :
   - **Synchro par Code QR en 2 secondes** (`SyncModal` -> `/?sync=QC-XXXX-XXXX`) : scanne l'écran de ton ordi avec ton téléphone et ta liste s'ouvre automatiquement en mode **En magasin**.
   - Grandes cases à cocher au pouce, barre de progression du panier, tri **Par magasin / Par rayon / Imbattables**.
   - **Preuve Imbattable (Price Match) plein écran** en 1 tap pour montrer le prix concurrent + image + dates de validité à la caisse (Maxi, Walmart).
   - **Mode hors-ligne** (Service Worker `public/sw.js` + persistance `localStorage`) pour les allées où le signal cellulaire est faible.

---

## 2. Architecture technique (implémentée)

- **Framework** : Next.js `16.4.6` (App Router, React `19.3.0`, TypeScript) + Tailwind CSS `v4` (`@tailwindcss/turbopack`)
- **Packages clés** : `lucide-react`, `qrcode` (`@types/qrcode`)
- **Base de données** : SQLite natif Node.js 22 (`node:sqlite` / `DatabaseSync`) — **aucune compilation native (`node-gyp`) requise**. Fichier `data/circulaireqc.db` (ignoré par Git, auto-créé et migré dans `src/lib/db.ts`).
- **Source des données** : API Flipp/Wishabi Canada (`https://backflipp.wishabi.com/flipp/...`, `locale=fr-ca`) proxifiée par les Route Handlers Next.js (`/api/*`), avec cache mémoire 15 min, normalisation HTTPS des images Wishabi et enregistrement automatique des relevés de prix (`price_snapshots`).
- **Automatisation Cron** : `.github/workflows/sync-flyers.yml` planifié mardi 20h, mercredi 8h et jeudi 8h (HNE) dès que la variable de dépôt `CIRCULAIREQC_URL` est définie.

### Inventaire des fichiers clés
```text
circulaireQC/
├── PASSATION.md                       # CE FICHIER — source de vérité multi-IA
├── AGENTS.md / CLAUDE.md              # Directives agents pointant vers PASSATION.md
├── README.md                          # Présentation et démarrage rapide
├── next.config.ts                     # images.unoptimized=true, Tailwind Turbopack
├── .github/workflows/sync-flyers.yml  # Cron collecte hebdo mardi/mercredi/jeudi QC
├── public/
│   ├── manifest.json                  # Manifeste PWA fr-CA
│   ├── sw.js                          # Service Worker (cache offline API + shell)
│   └── icons/                         # icon-192.png & icon-512.png
├── data/                              # Base SQLite locale (gitignore)
└── src/
    ├── app/
    │   ├── layout.tsx                 # Métadonnées PWA, polices Plus Jakarta Sans + JetBrains Mono
    │   ├── globals.css                # Palette éditoriale QC (#F7F5F0 / #114B3C / #D94E28)
    │   ├── page.tsx                   # Point d'entrée -> <AppShell />
    │   └── api/
    │       ├── flyers/route.ts        # GET ?postalCode=&refresh=1 -> circulaires + stats DB
    │       ├── flyers/[id]/route.ts   # GET ?postalCode= -> pages, items + snapshot SQLite
    │       ├── item/[id]/route.ts     # GET ?postalCode= -> détail Flipp (poids, mention, rabais $)
    │       ├── deals/route.ts         # GET ?postalCode=&aisle= -> vedettes auto-collectées SQLite
    │       ├── search/route.ts        # GET ?q=&postalCode= -> recherche multi-magasins + snapshot
    │       ├── analytics/route.ts     # GET ?name=&price=&merchant=&postalCode=&range= -> stats & comparables
    │       ├── sync-flyers/route.ts   # POST {postalCode, limit} -> collecte batch des bannières QC majeures
    │       └── profile/route.ts       # GET ?code= / PUT -> synchro cloud profil/liste/favoris
    ├── lib/
    │   ├── types.ts                   # Types TypeScript complets
    │   ├── pricing.ts                 # Parseur $/100g, $/lb, $/100ml, $/u., classification rayons, formatCAD
    │   ├── db.ts                      # SQLite (price_snapshots, top deals, user_profiles)
    │   ├── flipp.ts                   # Client Flipp/Wishabi + fetchItemDetail + statuts preview/new
    │   └── analytics.ts               # Indice Vraie Aubaine + historique réel/hybride + comparables
    └── components/
        ├── PwaRegister.tsx            # Enregistrement Service Worker
        ├── AppShell.tsx               # Shell principal (Desktop sidebar + Mobile En magasin + ?sync= QR)
        ├── FlyerGrid.tsx              # Catalogue des circulaires (Avant-première, Favoris, Filtres)
        ├── TopDealsStrip.tsx          # Vitrine « Vedettes de la semaine » par rayon (auto-collectée)
        ├── FlyerViewer.tsx            # Lecteur plein écran (tuiles zoomables, drag-pan, Ctrl+molette, Grille)
        ├── CompareView.tsx            # Comparateur multi-magasins triable par prix, $/100g, rabais %
        ├── ProductModal.tsx           # Fiche produit enrichie, score Vraie Aubaine, comparables & alertes
        ├── PriceChart.tsx             # Graphique SVG interactif d'évolution des prix + ligne médiane
        ├── ShoppingListView.tsx       # Liste intelligente, optimiseur d'arrêts, regroupement magasin/rayon
        ├── PriceMatchSheet.tsx        # Preuve plein écran haute lisibilité pour caisse (Imbattable)
        ├── FavoritesView.tsx          # Bannières favorites + produits suivis + packs de démarrage 1-clic QC
        └── SyncModal.tsx              # Code QR téléphone, lien direct, code postal QC, collecte batch SQLite
```

---

## 3. État d'avancement

### ✅ Fait (V1 + V1.5)
- [x] Système de passation multi-IA (`PASSATION.md`, `AGENTS.md`, `CLAUDE.md`, `README.md`).
- [x] Scaffolding Next.js 16 + TypeScript + Tailwind CSS v4 + PWA (`manifest.json`, `sw.js`, icônes).
- [x] Base SQLite native (`node:sqlite`) : `price_snapshots` + `user_profiles` + requêtes top aubaines.
- [x] Client Flipp/Wishabi Québec (`locale=fr-ca`) avec détection **Avant-première**, **Nouveau**, **Finit bientôt**, priorisation des grandes bannières QC et normalisation HTTPS.
- [x] **Enrichissement détaillé `/api/item/[id]`** dans `ProductModal` (poids exact `454 g`, marque, mention légale, rabais exact en `$` et `%`, recalcul précis `$/100g` et `$/lb`).
- [x] **Vitrine « Vedettes de la semaine »** (`TopDealsStrip` + `/api/deals`) qui pré-collecte automatiquement les 6 grandes épiceries QC dans SQLite dès la première ouverture pour offrir une page d'accueil riche et filtrable par rayon.
- [x] **Visionneuse plein écran** (`FlyerViewer`) : rendu tuilé 256×256, glisser-déposer à la souris (drag-pan), zoom Ctrl+molette et boutons mobile/desktop, raccourcis clavier (`←`/`→`, `+`/`-`, `F`), zones cliquables + mode Grille & Prix.
- [x] **Synchro Ordinateur ↔ Téléphone par Code QR** (`SyncModal` + paramètre URL `/?sync=QC-XXXX-XXXX` dans `AppShell`).
- [x] **Packs de démarrage 1-clic QC** dans `FavoritesView` (6 grandes bannières QC + 6 essentiels QC avec prix cibles).
- [x] **Workflow Cron GitHub Actions** (`.github/workflows/sync-flyers.yml`) pour la collecte mardi/mercredi/jeudi.

### 🚧 En cours
- [ ] Aucune tâche bloquée — V1.5 complète (Vedettes auto-collectées, enrichissement `/api/item/[id]`, drag-pan/zoom, synchro QR code, packs de démarrage QC, Cron GitHub Actions).

### 📋 À faire (Backlog priorisé — Prochaines étapes & 10 idées d'amélioration)

#### Priorité 1 — Infrastructure Cloud & Synchro réelle sur Internet
- [ ] **Base de données distante (Turso LibSQL ou Supabase PostgreSQL)** : Abstraire `src/lib/db.ts` pour supporter une vraie DB cloud afin de déployer sur Vercel et que le QR code synchronise réellement l'ordinateur et le téléphone sur Internet.
- [ ] **Notifications Web Push réelles (VAPID)** quand un circulaire favori sort en avant-première ou qu'un produit suivi passe sous son prix cible.

#### Priorité 2 — 10 idées d'améliorations & nouvelles fonctionnalités à implémenter
1. **Planificateur « Panier de la semaine » (1 clic)** : Liste de tes 15–25 incontournables habituels (lait, pain, beurre, poulet, œufs, bananes…) qui génère automatiquement la tournée la moins chère de la semaine et calcule l'économie exacte par rapport à ton épicerie habituelle.
2. **Calculateur de points fidélité QC (Scène+, Moi, PC Optimum)** : Indiquer ses cartes de fidélité pour afficher le *prix net réel* après remise en points (ex. 2 000 pts PC = 2,00 $ de rabais effectif) et signaler les offres bonus.
3. **Vérificateur « Vrai format / Réduflation »** : Suivre l'évolution du format en grammes/ml dans le temps pour détecter quand un produit passe de 454 g à 400 g au même prix (grâce au `$/100g` historique).
4. **Mode « Cuisiner selon les rabais » (Idées de repas)** : À partir des viandes/légumes en vedette ou déjà dans ta liste d'achats, suggérer 3–5 idées de soupers économiques de la semaine et ajouter les ingrédients manquants en 1 clic.
5. **Comparateur d'épicerie « 1 arrêt vs 2 arrêts » chiffré en dollars** : Simuler automatiquement : *« Tout chez Maxi = 94,20 $ »* vs *« Maxi + Super C = 81,50 $ (économie de 12,70 $) »* vs *« Maxi + Imbattables = 82,10 $ (1 seul arrêt !) »*.
6. **Scanner de code-barres caméra sur téléphone (en magasin)** : En rayon, scanner un article pour vérifier instantanément s'il est en circulaire moins cher ailleurs cette semaine et ouvrir la preuve Imbattable sur-le-champ.
7. **Suivi de budget d'épicerie & historique des paniers** : Enregistrer le coût estimé de chaque semaine, voir l'évolution mensuelle de son budget et le total économisé grâce aux circulaires et aux Imbattables depuis le début de l'année.
8. **Partage collaboratif de liste (conjoint / famille / colocs)** : Synchro temps réel (polling ou WebSocket) pour cocher les articles à deux dans le magasin ou ajouter un oubli depuis la maison pendant que l'autre fait l'épicerie.
9. **Filtre « Produits du Québec / Aliments du Québec » & préférences alimentaires** : Mettre en valeur les produits locaux québécois, bio, sans gluten ou végétariens directement dans la recherche et les vedettes.
10. **Raccourcis « Semaine prochaine (Mercredi) » & Comparaison Semaine actuelle vs Semaine prochaine** : Dès que les circulaires en avant-première sortent le mardi soir/mercredi, afficher côte à côte *« Achète aujourd'hui avant mercredi minuit »* vs *« Attends jeudi, ça baisse de 1,50 $ ! »*.

---

## 4. Conventions & Pièges connus

### Conventions
- **Langue** : 100 % français québécois naturel (*circulaire*, *rabais*, *spécial*, *aubaine*, *bannière*, *Imbattable*, format monétaire `4,99 $`).
- **Direction visuelle** : Éditorial papier chaud `#F7F5F0`, cartes `#FFFFFF`, vert forêt `#114B3C`, terracotta érable `#D94E28`, ambre `#B87A14`.
- **Transparence analytique** : Tant que `price_snapshots` contient `< 3` semaines réelles distinctes pour un produit, `analytics.ts` affiche `dataSourceMode: "hybrid"`. Dès `>= 3` semaines réelles, il passe automatiquement en `dataSourceMode: "verified"`.

### Pièges connus
1. **`node:sqlite` (Node 22+)** : Utilisé à la place de `better-sqlite3` pour zéro compilation native. Nécessite Node.js `>= 22.5`.
2. **Next.js 16 & React 19 ESLint (`react-hooks/set-state-in-effect`)** : Ne jamais appeler `setState` de façon synchrone dans le corps d'un `useEffect`. Toujours dériver `loading` via une clé de requête (`fetchedKey !== requestKey`) ou un callback async.
3. **URLs HTTP Wishabi** : Toujours normaliser via `normalizeHttpsUrl()`.
4. **Tuiles Wishabi** : Format vérifié `https://f.wishabi.net/<flyer.path><zoomIndex>_<col>_<row>.jpg` (tuiles `256×256`, coordonnées `top`/`bottom` négatives).

---

## 5. Journal des sessions

### 2026-11-29 — Antigravity (Session 1 — V1 initiale)
- Création du projet complet Next.js 16 + Tailwind v4 + `node:sqlite` + PWA + `PASSATION.md` / `AGENTS.md` / `CLAUDE.md`.
- Implémentation du lecteur plein écran tuilé, comparateur `$/100g` & `$/lb`, fiche stats `Vraie Aubaine`, liste d'achats desktop/mobile, mode Imbattable plein écran, favoris/alertes et synchro profil.
- Premier commit poussé sur `main` (`26b1f17`).

### 2026-11-29 — Antigravity (Session 2 — V1.5 Enrichissement, Vedettes auto-collectées & Synchro QR)
- **Contexte** : L'utilisateur trouvait l'état initial un peu vide et souhaitait avancer sur les prochaines étapes + obtenir 10 nouvelles idées d'améliorations.
- **Réalisations** :
  - Ajout de `GET /api/deals` + `TopDealsStrip.tsx` avec pré-collecte automatique des 6 grandes épiceries QC dans SQLite pour remplir l'accueil dès la première visite.
  - Ajout de `fetchItemDetail` + `GET /api/item/[id]` branché dans `ProductModal.tsx` (poids exact, marque, mention légale, rabais exact `$`/`%`, `$/100g` affiné).
  - Amélioration de `FlyerViewer.tsx` : drag-to-pan à la souris, zoom Ctrl+molette et contrôles zoom accessibles sur mobile.
  - Ajout d'un **Code QR scannable** dans `SyncModal.tsx` (`qrcode`) + lien direct `/?sync=QC-XXXX-XXXX` géré automatiquement au démarrage dans `AppShell.tsx`.
  - Ajout de packs de démarrage 1-clic QC dans `FavoritesView.tsx` (6 grandes bannières + 6 essentiels avec prix cibles).
  - Ajout du workflow GitHub Actions `.github/workflows/sync-flyers.yml` pour la collecte hebdomadaire automatique.
  - Documentation de 10 idées d'améliorations structurées dans `PASSATION.md`.
