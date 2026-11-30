# PASSATION.md — CirculaireQC

> **CONSIGNE OBLIGATOIRE POUR TOUTE INTELLIGENCE ARTIFICIELLE (Antigravity, Claude, ChatGPT, Cursor, Copilot, Gemini, etc.)**
> 1. **En début de session** : Lis ce fichier en entier avant de modifier du code.
> 2. **En fin de session / avant chaque commit** : Mets à jour les sections *Ce qui est fait*, *En cours*, *À faire*, *Pièges connus* et ajoute une entrée dans le *Journal des sessions* avec la date et un résumé précis des fichiers touchés.
> 3. **Ne jamais supprimer l'historique des décisions** sans raison explicite — ajoute plutôt une nouvelle décision qui remplace l'ancienne.

---

## 1. Vision & Ergonomie cible (validée avec l'utilisateur)

**CirculaireQC** est une application web progressive (**PWA**) québécoise avec **deux modes d'usage complémentaires** :

1. **Ordinateur (usage principal — préparation & analyse)** :
   - Navigation fluide des circulaires du Québec par code postal avec **lecteur plein écran** (vrai circulaire tuilé haute résolution + zoom + zones cliquables sur chaque produit + mode Grille & Prix).
   - **Panneau latéral permanent « Ma Liste »** à droite (`xl`) pour voir sa liste et le total estimé se construire en direct pendant la consultation.
   - **Comparateur multi-magasins** avec normalisation automatique `$/100g`, `$/lb`, `$/100ml`, `$/u.`.
   - **Fiche Statistiques Produit** : historique de prix sélectionnable (`30 j`, `3 mois`, `6 mois`, `1 an`), **Indice « Vraie Aubaine » (0–100)**, prix min/médiane/max, cycle promo estimé et liste des offres concurrentes en direct.
2. **Téléphone (usage en magasin — rapidité & caisse)** :
   - Ouverture automatique sur l'onglet **« En magasin » (Liste)** sur petit écran (`< 768px`) dès que la liste contient au moins un article.
   - Grandes cases à cocher au pouce, barre de progression du panier, tri **Par magasin / Par rayon / Imbattables**.
   - **Preuve Imbattable (Price Match) plein écran** en 1 tap pour montrer le prix concurrent + image + dates de validité à la caisse (Maxi, Walmart).
   - **Mode hors-ligne** (Service Worker `public/sw.js` + persistance `localStorage`) pour les allées où le signal cellulaire est faible.
   - **Synchronisation Ordinateur ↔ Téléphone** via un **Code de synchro** (`QC-XXXX-XXXX`) persisté côté serveur dans SQLite (`/api/profile`).

---

## 2. Architecture technique (implémentée)

- **Framework** : Next.js `16.4.6` (App Router, React `19.3.0`, TypeScript) + Tailwind CSS `v4` (`@tailwindcss/turbopack`)
- **Icônes** : `lucide-react`
- **Base de données** : SQLite natif Node.js 22 (`node:sqlite` / `DatabaseSync`) — **aucune compilation native (`node-gyp`) requise**. Fichier `data/circulaireqc.db` (ignoré par Git, auto-créé et migré dans `src/lib/db.ts`).
- **Source des données** : API Flipp/Wishabi Canada (`https://backflipp.wishabi.com/flipp/...`, `locale=fr-ca`) proxifiée par les Route Handlers Next.js (`/api/*`), avec cache mémoire 15 min, normalisation HTTPS des images Wishabi et enregistrement automatique des relevés de prix (`price_snapshots`).

### Inventaire des fichiers clés
```text
circulaireQC/
├── PASSATION.md                       # CE FICHIER — source de vérité multi-IA
├── AGENTS.md / CLAUDE.md              # Directives agents pointant vers PASSATION.md
├── README.md                          # Présentation et démarrage rapide
├── next.config.ts                     # images.unoptimized=true, Tailwind Turbopack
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
    │       ├── search/route.ts        # GET ?q=&postalCode= -> recherche multi-magasins + snapshot
    │       ├── analytics/route.ts     # GET ?name=&price=&merchant=&postalCode=&range= -> stats & comparables
    │       ├── sync-flyers/route.ts   # POST {postalCode, limit} -> collecte batch des bannières QC majeures
    │       └── profile/route.ts       # GET ?code= / PUT -> synchro cloud profil/liste/favoris
    ├── lib/
    │   ├── types.ts                   # Types TypeScript complets
    │   ├── pricing.ts                 # Parseur $/100g, $/lb, $/100ml, $/u., classification rayons, formatCAD
    │   ├── db.ts                      # SQLite (price_snapshots + user_profiles)
    │   ├── flipp.ts                   # Client Flipp/Wishabi + statuts preview/new/ending_soon
    │   └── analytics.ts               # Indice Vraie Aubaine + historique réel/hybride + comparables
    └── components/
        ├── PwaRegister.tsx            # Enregistrement Service Worker
        ├── AppShell.tsx               # Shell principal (Desktop sidebar + Mobile En magasin + sync)
        ├── FlyerGrid.tsx              # Catalogue des circulaires (Avant-première, Favoris, Filtres)
        ├── FlyerViewer.tsx            # Lecteur plein écran (tuiles Wishabi zoomables + hotspots + Grille)
        ├── CompareView.tsx            # Comparateur multi-magasins triable par prix, $/100g, rabais %
        ├── ProductModal.tsx           # Fiche produit, score Vraie Aubaine, comparables & alertes
        ├── PriceChart.tsx             # Graphique SVG interactif d'évolution des prix + ligne médiane
        ├── ShoppingListView.tsx       # Liste intelligente, optimiseur d'arrêts, regroupement magasin/rayon
        ├── PriceMatchSheet.tsx        # Preuve plein écran haute lisibilité pour caisse (Imbattable)
        ├── FavoritesView.tsx          # Bannières favorites + produits suivis avec alertes prix cible
        └── SyncModal.tsx              # Synchro code ordi↔téléphone, code postal QC, collecte batch SQLite
```

---

## 3. État d'avancement

### ✅ Fait (V1 complète)
- [x] Système de passation multi-IA (`PASSATION.md`, `AGENTS.md`, `CLAUDE.md`, `README.md`).
- [x] Scaffolding Next.js 16 + TypeScript + Tailwind CSS v4 + icônes PWA générées (`192` & `512`).
- [x] Base SQLite native (`node:sqlite`) avec tables `price_snapshots` (historique hebdomadaire dédupliqué par `flyer_item_id` + `observed_week`) et `user_profiles` (synchro par `sync_code`).
- [x] Client Flipp/Wishabi Québec (`locale=fr-ca`) avec détection **Avant-première** (`valid_from > now`), **Nouveau** (`available_from < 36h`), **Finit bientôt**, priorisation des grandes bannières québécoises (Maxi, Super C, IGA, Metro, Provigo, Walmart, Adonis, Costco, Jean Coutu, Pharmaprix, Avril, etc.) et normalisation HTTPS.
- [x] Moteur de normalisation d'unités québécoises (`$/100g`, `$/lb`, `$/100ml`, `$/u.`) + classificateur automatique de rayons.
- [x] **Visionneuse plein écran** (`FlyerViewer`) avec rendu réel par tuiles 256×256 (`https://f.wishabi.net/<path><zoomIndex>_<col>_<row>.jpg`), raccourcis clavier (`←`/`→`, `+`/`-`, `F`), zones cliquables sur les produits et bascule instantanée vers le mode Grille & Prix.
- [x] **Fiche Statistiques Produit** (`ProductModal` + `PriceChart`) : Indice « Vraie Aubaine » (0–100), plages `30 j / 3 mois / 6 mois / 1 an`, comparateur en direct dans les autres magasins et création d'alertes de prix cible.
- [x] **Liste d'achats intelligente & Mode En magasin** (`ShoppingListView` + `PriceMatchSheet`) : panneau latéral desktop, mode mobile « En magasin », optimiseur 1 arrêt via Imbattable, preuve plein écran pour la caisse.
- [x] **Favoris & Alertes** (`FavoritesView`) + **Modale Synchro & Réglages** (`SyncModal`) avec collecte batch SQLite en 1 clic.
- [x] Validation live des endpoints API (`/`, `/api/flyers`, `/api/flyers/[id]`, `/api/search`, `/api/analytics`, `/api/profile`), ESLint (0 erreur / 0 avertissement) et build production Next.js 16.

### 🚧 En cours
- [ ] Aucune tâche bloquée — la V1 est prête à être testée et itérée selon tes retours.

### 📋 À faire (Backlog priorisé pour les prochaines sessions)

#### Priorité 1 — Automatisation & Production Cloud
- [ ] **Déploiement cloud & base distante** : Remplacer ou abstraire `src/lib/db.ts` (SQLite fichier local) vers **Turso (LibSQL)** ou **Supabase (PostgreSQL)** pour que la synchro Ordinateur ↔ Téléphone fonctionne sur Internet (ex. déploiement Vercel) et que l'historique SQLite persiste entre déploiements.
- [ ] **Cron de collecte automatique** : Ajouter un workflow GitHub Actions ou Vercel Cron appelant `POST /api/sync-flyers` chaque **mardi 20h, mercredi 8h et jeudi 8h (heure de l'Est)** pour accumuler automatiquement un historique 100 % réel sur tous les circulaires majeurs dès leur sortie.
- [ ] **Améliorer l'ergonomie tactile du zoom sur mobile dans `FlyerViewer`** (pinch-to-zoom / glisser-déposer fluide à un doigt en mode circulaire visuel).

#### Priorité 2 — Enrichissement fonctionnel
- [ ] **Notifications Web Push réelles (VAPID)** sur téléphone quand un produit favori passe sous son prix cible ou qu'un circulaire favori sort en avant-première.
- [ ] **Détail d'article enrichi (`/flipp/items/{id}`)** : Appeler l'endpoint détail Flipp dans `ProductModal` pour récupérer systématiquement le champ `description` (ex. `454 g`, `Excepté bâtonnets`, `sku`) afin d'affiner encore la normalisation `$/100g` et `$/lb`.
- [ ] **Comparaison normalisée des produits en lot** : Meilleure détection des multi-achats québécois complexes (ex. `2 pour 7 $ ou 3,99 $ ch.`, `À l'achat de 2`).
- [ ] **Export / Partage de liste** : Bouton pour partager un lien direct pré-rempli avec le `syncCode` (QR code dans `SyncModal` pour scanner directement avec le téléphone et lier les deux appareils en 2 secondes !).

#### Priorité 3 — Idées bonus
- [ ] **Scanner code-barres caméra sur mobile** (en magasin, scanner un produit pour voir s'il est en circulaire ailleurs cette semaine).
- [ ] **Programmes de fidélité QC** (Scène+, Moi, PC Optimum) : calcul du prix net après points.
- [ ] **Idées de soupers de la semaine** basées sur les aubaines dans la liste d'achats.

---

## 4. Conventions & Pièges connus

### Conventions
- **Langue** : 100 % français québécois naturel (*circulaire*, *rabais*, *spécial*, *aubaine*, *bannière*, *Imbattable*, format monétaire `4,99 $`).
- **Direction visuelle** : Éditorial papier chaud `#F7F5F0`, cartes `#FFFFFF`, vert forêt `#114B3C`, terracotta érable `#D94E28`, ambre `#B87A14`.
- **Transparence analytique** : Tant que `price_snapshots` contient `< 3` semaines réelles distinctes pour un produit, `analytics.ts` affiche `dataSourceMode: "hybrid"` et un bandeau explicatif transparent. Dès `>= 3` semaines réelles, il passe automatiquement en `dataSourceMode: "verified"`.

### Pièges connus
1. **`node:sqlite` (Node 22+)** : Utilisé à la place de `better-sqlite3` pour éviter toute dépendance native bloquée en environnement restreint. Émet un `ExperimentalWarning` bénin dans la console Node. Nécessite Node.js `>= 22.5`.
2. **Next.js 16 & React 19 ESLint (`react-hooks/set-state-in-effect`)** : ESLint bloque tout `setState` synchrone dans le corps d'un `useEffect`. Toujours dériver l'état `loading` via une clé de requête (`fetchedKey !== requestKey`) ou exécuter dans un callback asynchrone.
3. **URLs HTTP Wishabi** : L'API Flipp renvoie parfois `http://f.wishabi.net/...` ou `http://images.wishabi.net/...`. Toujours passer par `normalizeHttpsUrl()` (`src/lib/pricing.ts`).
4. **Tuiles Wishabi** : Format vérifié `https://f.wishabi.net/<flyer.path><zoomIndex>_<col>_<row>.jpg` (tuiles `256×256`, `zoomIndex` = index dans `flyer.resolutions`, coordonnées `top`/`bottom` négatives vers le bas).
5. **`cacheComponents` dans `next.config.ts`** : Retiré du `next.config.ts` généré par Next 16 afin de permettre l'usage classique de `export const dynamic = "force-dynamic"` sur nos API routes temps réel.

---

## 5. Commandes utiles

```bash
# Installer les dépendances
npm install

# Lancer le serveur de développement (http://localhost:3000)
npm run dev

# Vérifier ESLint
npm run lint

# Vérifier TypeScript et build production
npm run build
```

---

## 6. Journal des sessions

### 2026-11-29 — Antigravity (Session 1 — Conception, Architecture & Construction complète V1)
- **Demandes utilisateur** : Navigateur de circulaires QC (plein écran, liste d'achats, mobile + ordinateur, favoris, dès la sortie, statistiques produit avec comparaison autres magasins & plage de temps, Imbattable, normalisation `$/100g`/`$/lb`), usage principal ordinateur + mode compagnon en magasin sur téléphone, et mise en place d'un fichier `PASSATION.md` pour collaboration multi-IA.
- **Réalisations** :
  - Exploration et validation live des endpoints Flipp/Wishabi `fr-ca` (circulaires, pages, tuiles 256×256, recherche).
  - Création de `PASSATION.md`, `AGENTS.md`, `CLAUDE.md`, `README.md`.
  - Scaffolding Next.js 16 + Tailwind v4 + PWA (`manifest.json`, `sw.js`, icônes générées).
  - Implémentation complète du backend (`src/lib/db.ts`, `flipp.ts`, `pricing.ts`, `analytics.ts` + 6 routes API `/api/*`).
  - Implémentation complète de l'interface (`AppShell`, `FlyerGrid`, `FlyerViewer`, `CompareView`, `ProductModal`, `PriceChart`, `ShoppingListView`, `PriceMatchSheet`, `FavoritesView`, `SyncModal`).
  - Correction de toutes les règles strictes React 19 ESLint (`react-hooks/set-state-in-effect`).
