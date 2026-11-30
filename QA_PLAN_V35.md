# QA_PLAN_V35.md — Audit QA complet & Plan de correction V3.5

> **Statut** : ✅ **Lots 1 à 7 exécutés et en production (30 nov. 2026)** — voir le *Suivi d'exécution* ci-dessous.  
> **Source** : Compte rendu QA complet (Partie 1 Bureau + Partie 2 Mobile) réalisé le **30 novembre 2026** sur https://circulaire-qc.vercel.app/.  
> **Règle multi-IA** : Ne jamais supprimer d'item de ce plan ; cocher chaque point `[x]` au fur et à mesure de sa correction avec commit + tests unitaires + vérification navigateur (bureau & mobile).

---

## 0. Suivi d'exécution (cases cochées au fil des commits)

### Lot 1 — Crash P0, Unités `$/lb ↔ $/100g` & Moteur Anti-Faux-Appariements
- [x] `[P0-1]` `/api/barcode/[code]` renvoie toujours `found:false, code, offers: []` sur tous les chemins d'erreur (400/404/502/504/500) + recherche de secours par nom (`?hint=Nutella`) quand Open Food Facts est lent/injoignable.
- [x] `[P0-1]` `BarcodeScannerModal` : normalisation défensive (`src/lib/barcode-lookup.ts`), migration `createPortal(..., document.fullscreenElement ?? document.body)`, `aria-label` du bouton Fermer.
- [x] `[P0-1]` Coupe-circuit `ErrorBoundary` (`src/components/ErrorBoundary.tsx`) autour des onglets, de la fiche produit et du scanneur + `src/app/error.tsx` + `src/app/global-error.tsx` (bouton « Réessayer »).
- [x] `[P0-4]` `parseNormalizedUnit` : `post_price_text = "LB"/"LBS"` sans `/`, `"LB - 6,28 $/kg"` et arbitrage par la valeur (`/kg ≈ prix × 2,2046` ⇒ prix à la livre). Invariant `perLb / per100g ≈ 4,5359` verrouillé par test.
- [x] `[P0-4]` Piège `per_100g_illusion` : jamais sur le non-alimentaire / boissons, `severity: "info"`, formulation « Prix au 100 g : … équivaut à … $/lb ».
- [x] `[P0-3]` Garde centrale `src/lib/food-guard.ts` (`isNonFoodProductOrStore`, `isNonFoodMerchant`, `isNonFoodProductText`, `isNonFoodQuery`) + famille `non_food` dans `classifyProductIdentity` (+ `bread_sliced` enfin assigné, `crackers_buttery` / `crackers_wholegrain` / `crackers_other`).
- [x] `[P0-3]` `inferStandardQuebecUnitInfo` ne fabrique plus `454 g` sur Revlon / savon / porc au beurre de pomme / babeurre / guitare.
- [x] `[P0-3]` Nouveau moteur `src/lib/query-relevance.ts` (`isStrictlyRelevantToQuery`, `passesFoodGuard`, `matchesQueryIntent`) : « beurre » → `dairy_butter`, « lait » → `milk_dairy`, « pain » → `bread_sliced`, « café » → `coffee_*`, « poulet » → familles poulet. Branché dans `CompareView` (garde non alimentaire toujours active + Précision stricte), `analytics.ts` (comparables + historique) et `ai-tools.ts` (3 chemins de recherche).
- [x] `[P0-2]` `src/lib/compare-sort.ts` : tri « Prix croissant » au `$/lb` pour le vendu au poids, tri « Prix au 100 g / 100 ml » groupé par dimension (poids → volume → unité → sans format), **nouveau tri « Meilleure note (/10) »**, bandeau « Formats mélangés → Trier au 100 g (recommandé) ».
- [x] Tests : `src/lib/__tests__/v35-lot1.test.ts` (25 tests) — `npm test` 110/110, lint 0/0, build OK.

### Lot 2 — Fiabilité Planificateur & Harmonisation des Scores
- [x] `[P0-5]` Planificateur fiable — nouveau moteur pur `src/lib/planner-engine.ts` : garde alimentaire + intention « souple » (`detectQueryIntentLoose` : « poulet halal » → poulet, « Lait 2 L / 4 L » → lait, « fromage cheddar » → cheddar requis), exclusions vérifiées en direct (lait de coco, lait frappé/aromatisé, babeurre, pain de suif Home Hardware, gobelets & crémier à café, burgers, beurre à l'ail 125 g), classement par dimension (`$/lb` ou `$/100 ml` dès que ≥ 2 offres l'exposent, sinon prix net), enrichissement Flipp des 5 meilleures candidates, coût de ligne au `$/lb × livres estimées`, libellé d'unité explicite (`unitNote`), messages « semaine prochaine » sur la même base (`/lb`), `Économie : +X $`, bandeau « avant-premières mardi soir / mercredi », aperçu à cocher + confirmation avant l'envoi groupé, total de points fidélité réellement déduits (`loyaltySavingsApplied`).
- [x] `[P0-6]` Note unifiée `src/lib/deal-score.ts` (`computeUnifiedDealScore`) branchée dans `analytics.ts` : part de la note `/10` de la grille, bonus prix régulier / médiane / StatCan, pénalité proportionnelle au surcoût (Lactantia 4,97 $ vs IGA 4,77 $ → « Très bon prix » 8,4 + « 0,20 $ moins cher chez IGA — idéal Imbattable »). Podium/Top trié par `quickScore10` affiché (départage `surpriseScore`), Duel = moyenne des aubaines qualifiées, encadré « Comment c'est classé » reformulé (plus de « zéro faux prix », « au plus 3 offres », bannières alimentaires détectées).
- [x] Tests : `src/lib/__tests__/v35-lot2.test.ts` (11 tests) — `npm test` 121/121, lint 0/0, build OK ; rejeu live du Pack Classique (`/api/planner`) : poulet 3,99 $/lb Adonis, bœuf haché 4,97 $/lb, plus aucun non-alimentaire.

### Lot 3 — Rayons, Prix Unitaires Multipacks & Déduplication
- [x] `[P1-7]` Déduplication centralisée `src/lib/dedupe.ts` : `searchFlyerItems` canonise les bannières (Shoppers Drug Mart → Pharmaprix, Wholesale Club → Club Entrepôt — vérifié en direct) + retire les doublons stricts ; grille du lecteur dédupliquée (zones cliquables intactes) ; `SplitFlyerView` affiche `bannière — titre traduit (dates) [Avant-première]` et déduplique ; favoris dédupliqués par bannière canonique (`mergeProfileDefaults`, `handleToggleFavoriteMerchant`, `FavoritesView`) → fini le double Costco. `CompareView` compare favoris/listes par clé canonique.
- [x] `[P1-8]` `classifyAisle` réécrit (`normalizeSearchText` donc `œ → oe`) : non-alimentaire → boissons glacées → surgelés → beurre → garde-manger → boissons → laitiers → boulangerie → viandes → fruits & légumes (16 cas QA verrouillés par tests). `buildRefinementSteps` : questions viande (préparation / os / peau) seulement si ≥ 60 % de viandes.
- [x] `[P1-9]` Multipacks (`24 x 355 ml`, `24 canettes de 355 ml`, `12 bout. 341 ml`, `24/355 ml`, `caisse de 24 (355 ml)`) + garde de vraisemblance (> 15 $/100 ml sur bière refusé) ; `NON_FOOD_UNIT_GUARD` : zéro `$/100g`/`$/100ml` sur friteuse, poêle, papier hygiénique, gobelets, cosmétiques (seul `$/u.` comptable conservé). Grille du lecteur : tris prix/unité alignés sur `compare-sort.ts`.
- [x] Tests : `src/lib/__tests__/v35-lot3.test.ts` (28 tests) — `npm test` 149/149, lint 0/0, build OK.

### Lot 4 — Listes, Compteurs, Signes Économies, Halal & Alertes
- [x] `[P1-10]` Règles uniques `src/lib/item-actions.ts` (`isUnpricedItem`, `isPriceMatchEligible`, `priceMatchUnavailableReason`, `addToListLabel`) : sans prix ou rabais par paquet → `+ Rappel` (infobulle « Prix à vérifier en magasin ») + pastille grisée « Prix à vérifier » au lieu d'Imbattable (`CompareView`, `ProductModal`, `BarcodeScannerModal`) ; `AppShell.handleAddToList` refuse tout Imbattable non admissible ; dans la liste, « Prix à vérifier » remplace `—` et les boutons Imbattable / Preuve caisse sont masqués.
- [x] `[P1-11]` `formatSavings()` (`+4,02 $`, vert forêt) dans `ShoppingListView` (ventilation circulaires / coupons en infobulle), `BudgetView` et `PlannerView` ; pastilles de listes `restants/total` avec infobulle ; Budget : bascule **Liste active (nom) / Toutes mes listes**, « Panier en cours (Ma liste principale) », KPI renommé **Preuves Imbattable** (liste + archivées) ; Aubaines : « X affichées sur Y aubaines vérifiées » + bouton **Voir tout** (`allGreatDeals`) ; Réglages → Données : « Bannières dans l'historique ».
- [x] `[P1-12]` `CompareView` : filtres diététiques ON/OFF au reclic (`aria-pressed`), remis à « Tous » à chaque nouvelle recherche (sauf requête « halal »), bandeau « Filtre 🌙 Halal actif — X sur Y — Effacer ». Alertes : `src/lib/alert-matching.ts` (`parseAlertInput` : « Beurre test QA ≤ 4,99 $ » → requête « beurre » + cible 4,99 $ + libellé conservé ; `selectAlertMatches` : garde + intention + tri par dimension), affichage « Recherche : « … » », vignettes `SafeThumb` avec repli emoji (`onError`).
- [x] Tests : `src/lib/__tests__/v35-lot4.test.ts` (9 tests) — `npm test` 158/158, lint 0/0, build OK.

### Lot 5 — Lecteur Circulaire, Fiche Produit & Ergonomie Mobile
- [x] `[P1-13]` Lecteur : boîte d'ajustement mesurée en direct (`ResizeObserver` + `computeFlyerFitBox`, page Maxi p.1 bureau 310 px → 720 px de large, vérifié en Chrome headless 1440×920 & 390×844), zoom CONSERVÉ au changement de page (nouvelle page alignée en haut via `requestAnimationFrame`), préchargement silencieux des tuiles P+1 (`computePageTileUrls`, après 1,2 s), fond `#E9E4DA` au lieu du flash blanc, repère discret en pointillé sur les zones cliquables, recherche du lecteur sur sa propre ligne pleine largeur sur mobile (`A1`), indicateur `X / Y` + dégradé de défilement + défilement auto de la pastille active (`A4`), pourcentage non cliquable + bouton dédié `↺ 100 %` (`A5`). **Aucun changement** au moteur de gestes V3.4 (pincement seulement, pan 2 doigts, `overscroll-none`, `res = 1.0` + `translate3d`).
- [x] `[P1-15]` Imbattable non autoréférentiel (`item-actions.ts`, Lot 4), `RANGE_TO_MONTHS` exporté (`90d = 3`, `180d = 6`) + mention « N derniers mois publiés par StatCan (mois → mois) », cycle promo honnête (`estimatePromoCycleWeeks` : `null` → « cycle en cours d'observation » sous 4 semaines réelles), plages de poids `isEstimated` (Lot 3), Ritz ≠ Triscuit (Lot 1), statistiques « Plus bas / Médiane / Plus haut » suffixées `/lb` pour le vendu à la livre (le bandeau « Moins cher ailleurs » utilisait déjà `priceDisplay`).
- [x] `[P1-M1]` Mobile Complet : `Panier` → **`Tournée`** + bouton **`Plus`** (Favoris & alertes, Budget, Cartes, Scanner, Connexion IA) ; feuille « Plus » : « Tournée ».
- [x] `[P1-M2]` Dégradés de défilement sur les onglets `SettingsModal` (`A7`), les bannières `PromosView` (`A6`) et la pagination du lecteur (`A4`) ; bloc « Largeur de l'interface / Position du panneau » masqué sur mobile avec étiquette « Ordinateur uniquement » (`A12`).
- [x] `[P1-M3]` `FavoritesView` : « Chargement des circulaires… » au lieu de « En attente » (`A8`) ; `FlyerGrid` : `(…)` pendant le chargement et `Toutes (N bannières · M circulaires)` (`A13`) ; `/api/deals` (Vedettes) : aliments d'épiceries seulement (garde non alimentaire + reclassement rayon) triés par note `/10`, texte `TopDealsStrip` honnête (`B22`) ; `SplitFlyerView` : 2 épiceries alimentaires par défaut (Lot 3) ; nouveau `StoreListsManager.tsx` « Mes listes de magasins favoris » (créer / modifier / supprimer avec confirmation) dans Favoris, handlers partagés avec Comparer.
- [x] Tests : `src/lib/__tests__/v35-lot5.test.ts` (8 tests) — `npm test` 166/166, lint 0/0, build OK, 0 exception JS (Chrome headless bureau + mobile).

### Lot 6 — Langue, Typographie, Confirmations, Synchro & Accessibilité
- [x] `[P1-14]` `formatCAD` → `4,77\u00A0$` (+ `costco.ts`, pièges multi-achat, prix barrés `PromosView` repassés par `formatCAD`) ; `flyer-title.ts` appliqué à la source (`fetchFlyersByPostalCode`) ET à l'affichage (`FlyerGrid`, `FlyerViewer`, `FavoritesView`, `SplitFlyerView`) ; audit automatisé des collures JSX (script de scan texte↔élément : seuls des pluriels `{n > 1 ? "s" : ""}` et des expressions à espace initiale restent, aucune collure réelle) + `whitespace-nowrap` sur les montants ajoutés ; « au plus 3 offres » ; `FlyerGrid` : filtre « Nouveaux » (avant-premières) existant + **sélecteur de tri Pertinence / A–Z / Nouveaux d'abord** + regroupement & favoris par bannière canonique.
- [x] `[P1-16]` Confirmations en 2 étapes : suppression d'une liste (active ou masquée, « Supprimer définitivement « Nom » (12 articles) ? [Oui, supprimer] [Annuler] »), « Retirer cochés », suppression d'une tournée du Budget (+ mention « Chaque tournée enregistrée peut être supprimée à tout moment »), suppression d'une liste de magasins (`StoreListsManager`).
- [x] `[P1-17]` Nouveau champ `syncLinkedAt` (double persistance `extras_json` Supabase + SQLite, `/api/profile` PUT) posé lors d'un lien `?sync=`, d'une saisie manuelle de code ou d'une modification reçue d'un autre appareil ; Réglages : « Profil Cloud prêt · Code à partager » tant qu'aucun appareil n'est lié, puis « Synchronisé multi-appareils ✓ » ; portefeuille : « Enregistré dans ton profil (lie ton téléphone…) » au lieu de « Synchronisé sur tous tes appareils » ; « Montréal (H2X1Y4 · défaut) » tant que le code postal par défaut est utilisé.
- [x] `[P1-18]` `aria-label` français sur ~45 boutons icônes (fermetures X, zoom, navigation résultats, favoris, couleurs de liste `aria-pressed`, emojis, ajout rapide Records/Vedettes, Imbattable…) avec test de non-régression (tout bouton `X` doit avoir un `aria-label`) ; « Expert Keepa » → **« Expert (Courbe escalier) »** (Réglages, toasts, fiche « Expert (escalier) ») ; fidélité transparente au Planificateur (Lot 2 : « Points fidélité déduits : X $ » / « 0,00 $ de points applicables »).
- [x] Tests : `src/lib/__tests__/v35-lot6.test.ts` (7 tests) — `npm test` 173/173, lint 0/0, build OK.

### Lot 7 — Validation E2E & Production
- [x] Rejeu E2E Chrome headless (Playwright) **Bureau 1440×920 + Mobile iPhone 13** sur le build de production local : Nutella 725g, Comparer « poulet » & « beurre », Planificateur Pack Classique & Halal, lecteur & grille Maxi, Aubaines, Favoris (+ accès mobile via « Plus »), Budget, Réglages — **47/47 vérifications OK, 0 exception JavaScript** (après correctifs ci-dessous).
- [x] Constats corrigés pendant le rejeu (commit `235e4ce`) : (1) un profil neuf affichait « Synchronisé multi-appareils » car l'écho de sa propre sauvegarde était pris pour une modification distante → empreinte de contenu ; (2) « Subway » restait proposé dans le filtre de bannières du Comparateur → bannières non alimentaires retirées des filtres ; (3) **débordement horizontal mobile** (page 481 px sur un écran 390 px) causé par la barre d'outils de `FlyerGrid` → `flex-wrap`, 0 débordement vérifié sur les 8 onglets à 390 px.
- [x] Vérification en ligne sur https://circulaire-qc.vercel.app/ (déploiement Vercel `READY` du commit `235e4ce`) — voir *Journal* de `PASSATION.md`.

---

## 1. Synthèse de l'audit QA reçu

| Catégorie | Nb de points | Priorité |
|---|---:|---|
| **Partie 1 (Bureau) — CRITIQUE** (`#1` à `#6`) | 6 | **P0 — Bloquant / Fiabilité des prix** |
| **Partie 1 (Bureau) — MAJEUR** (`#7` à `#18`) | 12 | **P1 — Cohérence, UX & Précision** |
| **Partie 1 (Bureau) — MOYEN / MINEUR** (`#19` à `#22`) | 4 | **P2 — Ergonomie & Performance** |
| **Partie 2 (Mobile) — Propres au mobile** (`A1` à `A13`) | 13 | **P1 — Mobile « En magasin »** |
| **Partie 2 (Mobile) — Données & logique** (`B14` à `B25`) | 12 | **P0/P1 — Consolidés avec Bureau** |
| **Partie 2 (Mobile) — Constats env. de test** (`C`) | 5 | **Vérification modaux + ErrorBoundary** |

---

## 2. Inventaire exhaustif des constats & causes racines vérifiées dans le code

### A. Partie 1 — CRITIQUE (`#1` à `#6`)

#### `[P0-1]` Plantage complet de l'application — Scanneur de codes-barres (« Nutella 725g »)
- **Constat QA** : Menu `Plus → Scanner code-barres → bouton de test « Nutella 725g »` démonte toute l'application et affiche *« This page couldn't load »* (seul un rechargement récupère l'appli).
- **Cause racine vérifiée** :
  1. `src/app/api/barcode/[code]/route.ts:46-50,104-107` : lorsque Open Food Facts retourne une erreur (`502`) ou expire (`500`), la réponse JSON est `{ error: "..." }` **sans le champ `offers: []`**.
  2. `src/components/BarcodeScannerModal.tsx:85,326` : le composant fait `setResult(data)` sans normaliser `offers: Array.isArray(data?.offers) ? data.offers : []`, puis exécute `result.offers.length > 0` au rendu → **`TypeError: Cannot read properties of undefined (reading 'length')`**.
  3. Absence de `ErrorBoundary` React global (`src/app/error.tsx` / composant `ErrorBoundary`), donc la moindre exception client démonte toute l'application.
  4. `BarcodeScannerModal` n'utilise pas `createPortal(..., document.fullscreenElement ?? document.body)` contrairement aux autres modaux.
- **Correction prévue (Lot 1)** :
  - Toujours renvoyer `found: false, code, offers: []` dans tous les chemins d'erreur de `/api/barcode/[code]/route.ts`.
  - Normaliser la réponse + fallback sûr dans `BarcodeScannerModal.tsx` (`Array.isArray(data?.offers) ? data.offers : []`) + vérifier que les 3 codes-barres de test (Nutella, Kraft, Coca-Cola) fonctionnent et ont un fallback propre même si Open Food Facts est lent.
  - Ajouter un `ErrorBoundary` global + `src/app/error.tsx` avec bouton « Réessayer » sans jamais planter l'application.
  - Migrer `BarcodeScannerModal` sur `createPortal`.

#### `[P0-2]` Tri du comparateur faux (unités mélangées) & absence de tri par note
- **Constat QA** (Bureau `#2` + Mobile `B18`) :
  - Tri **Prix croissant** : un simili-poulet à `1,99 $/100 g` (`= 9,03 $/lb`) est classé avant des poitrines à `2,09 $/lb` ; les formats vrac (Club Entrepôt `58,00 $` pour `4 kg = 1,45 $/100g`) sont pénalisés.
  - Tri **Prix au 100 g** : un pilon à `2,63 $/lb` (`= 0,58 $/100 g`) ou Aurès `5,44 $/lb` est relégué après des offres à `2,20 $/100 g`.
  - Absence d'option de tri par **Note d'aubaine (`/10`)** dans le comparateur.
- **Cause racine vérifiée** :
  - `src/components/CompareView.tsx:329-346` :
    - Le tri `"price"` compare `a.price - b.price` sans convertir ni séparer les prix au `/100g`, `/lb` et à l'emballage.
    - Le tri `"unit"` utilise `per100g ?? per100ml ?? perUnit ?? 99999` :
      1. Dès qu'un article `/lb` a raté `parseNormalizedUnit` (voir `[P0-4]`), son `per100g` vaut `null` → `99999` (relégué à la toute fin !).
      2. Il compare aussi sur une même échelle des `$/100g`, des `$/100ml` et des `$/unité` incompatibles.
    - `sortBy` n'accepte que `"price" | "unit" | "discount"` (pas `"score"`).
- **Correction prévue (Lot 1)** :
  - Corriger d'abord la normalisation `$/100g` & `$/lb` (`[P0-4]`) pour que **100 % des articles `/lb`, `/kg` et `/100g` aient toujours un `per100g` et un `perLb` exacts**.
  - Dans `CompareView.tsx` :
    - Ajouter **`Meilleure note (/10)` (`"score"`)** dans le sélecteur de tri.
    - En tri **Prix au 100 g / 100 ml (`"unit"`)** : regrouper prioritairement les offres ayant une métrique comparable dans la même dimension (poids `per100g` d'abord, puis `per100ml`, puis `perUnit`, puis sans format) et afficher clairement l'équivalent `$/100g` + `$/lb` sur chaque carte.
    - En tri **Prix affiché (`"price"`)** : lorsque les résultats mélangent `/100g` et `/lb` sur une viande/fromage, normaliser les articles vendus au poids sur la même base (`perLb` / `per100g`) ou proposer un indicateur clair *"Tri par prix unitaire recommandé (formats mélangés)"* et ne jamais classer `1,99 $/100g` (`9,03 $/lb`) comme « moins cher » que `2,09 $/lb` !

#### `[P0-3]` Faux appariements de produits en série (Comparateur, Fiche produit, Planificateur, Alertes)
- **Constat QA** (Bureau `#3` + Mobile `B15`, `B23`, `B24`) :
  - **« beurre »** : rouge à lèvres **REVLON / RIMMEL** à `8,99 $` chez Pharmaprix compté comme beurre `454 g` (pollue la médiane `4,99 $` et le plus haut `8,99 $` de la fiche Lactantia) ; **savon au beurre de karité** ; **guitare Gibson Les Paul « crème au beurre » à `5 499 $`** (Long & McQuade, classée `Produits laitiers & œufs` !) ; **filet de porc au beurre de pomme** ; **lait de beurre (babeurre)** Neilson vendu comme beurre.
  - **« poulet »** : **plumeur de poulets à `989,99 $`**, **aliments pour poulet**, **sandwichs Subway**, **soupe**.
  - **Planificateur** : **lait de coco à `0,89 $`** comme « Lait 2 L / 4 L », **pain de suif pour oiseaux (Home Hardware, `1,47 $`)** comme « Pain », **gobelets en papier** comme « Café », **burger** comme « Bœuf haché », **beurre à l'ail 125 g (`2,49 $`)** comme « Beurre 454 g ».
  - **Mode « Précision stricte ON »** ne filtre rien de tout cela.
- **Causes racines vérifiées (4 points distincts)** :
  1. `src/lib/product-matcher.ts:390` (`classifyProductIdentity`) : aucune garde globale **non-alimentaire** (cosmétiques `revlon/rimmel/levres/baume/lotion/creme mains/savon/shampoing`, instruments `guitare/les paul/gibson/ampli`, quincaillerie/ferme `plumeur/suif/oiseaux/mangeoire/gobelets/tasse/machine/moulin`, bannières non alimentaires `Long & McQuade`, `Home Hardware`, `Princess Auto`, `Rona`, `Home Depot`, `Best Buy`, `Bureau en Gros`, `Canadian Tire` hors alimentation).
  2. `src/lib/pricing.ts:301` (`inferStandardQuebecUnitInfo`) : infère `454 g` sur tout titre contenant `beurre` avec `price` entre `3,00 $` et `9,99 $` sans exclure cosmétiques/savons/babeurre/porc/guitare — d'où le « `454 g` » fabriqué sur le rouge à lèvres Revlon `8,99 $` !
  3. `src/lib/search-taxonomy.ts:838` (`isStrictlyRelevantToQuery`, qui alimente **Précision stricte ON**) : vérifie seulement si ≥ 60 % des mots apparaissent en sous-chaîne + exclut croquettes chat/chien. Pour une recherche d'un seul mot (`"beurre"`, `"poulet"`, `"pain"`, `"lait"`, `"café"`), tout article non alimentaire ou dérivé qui contient ce mot passe `1/1 = 100 %` !
  4. `src/app/api/planner/route.ts:68-81` et `src/components/FavoritesView.tsx:96-119` : aucun appel à `product-matcher` ni filtre de bannières alimentaires / non-food ; prennent simplement le prix numérique le plus bas !
- **Correction prévue (Lot 1)** :
  - Créer une garde centrale **`isNonFoodProductOrStore(item)`** + registre de bannières non alimentaires (`Home Hardware`, `Princess Auto`, `Long & McQuade`, `Rona`, `Home Depot`, `Best Buy`, `Canadian Tire` non-food, `Pharmaprix/Jean Coutu` cosmétiques, `Subway`/restauration rapide).
  - Durcir `classifyProductIdentity` (`product-matcher.ts`) et `inferStandardQuebecUnitInfo` (`pricing.ts`) : exclure cosmétiques (`revlon`, `rimmel`, `lèvres`, `baume`, `lotion`, `karité`, `savon`), instruments, quincaillerie, nourriture animale (`suif`, `oiseaux`, `volaille` moulee), plats préparés (`porc au beurre`, `sandwich`, `burger`), boissons (`lait de coco`, `lait de beurre`, `babeurre`).
  - Reconstruire **`isStrictlyRelevantToQuery`** (`search-taxonomy.ts`) sur `classifyProductIdentity` + `isNonFoodProductOrStore` + exclusions par intention (ex. recherche `"beurre"` → uniquement `dairy_butter` en mode strict, excluant babeurre, beurre à l'ail, beurre d'arachide, cosmétiques, guitares ; recherche `"lait"` → `milk_dairy`, excluant lait de coco / lait corporel ; recherche `"pain"` → `bread_sliced` / boulangerie, excluant pain de suif / pain de savon / pain de viande ; recherche `"café"` → `coffee_*`, excluant gobelets / moulins / cafetières ; recherche `"poulet"` → viandes/volaille alimentaires, excluant plumeur / aliments pour volaille / soupe / Subway).
  - Brancher ce même moteur strict dans **`CompareView`**, **`/api/planner`**, **`/api/analytics`**, **`FavoritesView`** et **`ai-tools.ts`** !

#### `[P0-4]` Prix `$/lb` et `$/100 g` contradictoires (facteur ~2,2×) & faux piège `$/100g` sur le savon
- **Constat QA** (Bureau `#4` + Mobile `B14`) :
  - Super C : poulet entier affiché `2,85 $/lb` mais `0,29 $/100 g` (`= 1,29 $/lb`).
  - Walmart : poitrine `3,62 $/lb` mais `0,36 $/100 g` (`= 1,64 $/lb`).
  - Mobile : poulet entier frais `2,44 $/lb` affiché `0,24 $/100g · 1,11 $/lb`.
  - « beurre » : avertissement sur un savon : *« Affiché à 3,00 $/100 g, ce produit coûte en réalité 13,61 $/lb (30,00 $/kg) »* — c'est la même valeur mathématique, formulée comme une erreur et appliquée à du savon !
- **Causes racines vérifiées** :
  1. **`src/lib/pricing.ts:116 vs 132`** (`parseNormalizedUnit`) :
     - La ligne 116 exige un `/` ou `par`/`per` avant `lb` (`/(?:\/|\bpar\b|\bper\b)\s*(?:lb|livre|livres)\b/`), alors que Flipp envoie souvent `postPriceText = "LB"` ou `"LBS"` (sans `/`), tandis que la `description` contient l'équivalent légal québécois `"(6,28 $/kg)"`.
     - La ligne 116 échoue donc, le code tombe sur la ligne 132 (`\/kg`) et **divise le prix à la livre (`2,85 $`) par `10` comme s'il s'agissait d'un prix au kilogramme** (`2,85 ÷ 10 = 0,29 $/100 g`, `2,85 × 0,4536 = 1,29 $/lb` — facteur exact `2,20462×` !).
     - Même bug à `2,44 $/lb → 0,24 $/100g · 1,11 $/lb` et `3,62 $/lb → 0,36 $/100g` !
  2. **`src/lib/pricing.ts:1020-1036`** (`detectFlyerTraps` → `per_100g_illusion`) : se déclenche aussi sur les articles non alimentaires (savon, cosmétiques) et sa formulation (*« coûte en réalité… »*) donne l'impression d'une incohérence plutôt qu'une conversion éducative pour viandes/charcuteries/fromages vendus au 100 g.
- **Correction prévue (Lot 1)** :
  - Dans `parseNormalizedUnit` (`pricing.ts`), inspecter **en priorité le `postPriceText` seul** (ou séparer `postPriceText` des autres champs texte) : reconnaître `^/?\s*(lb|lbs|livre|livres)\b` (même sans `/`, y compris `"LB - 6,28 $/kg"` où `LB` précède `/kg` !) **avant** toute mention secondaire `/kg` dans `description`.
  - Ajouter un **invariant mathématique** vérifié par tests unitaires : pour tout article avec `perLb` et `per100g`, `Math.abs(perLb / per100g - 4.5359) < 0.08` TOUJOURS !
  - Restreindre `per_100g_illusion` (`detectFlyerTraps`) aux aliments (viandes, poissons, charcuteries, fromages, noix/vrac — jamais savons/non-alimentaire) et reformuler clairement : *« Prix au 100 g : équivaut à 13,61 $/lb (30,00 $/kg) »* (`severity: "info"`).

#### `[P0-5]` Planificateur : économies annoncées non fiables & comparaison « Semaine prochaine » absente
- **Constat QA** (Bureau `#5` + Mobile `B17`, `B24`) :
  - « Meilleurs prix » basés sur les faux appariements (`[P0-3]`), dont poulet `2,29 $/100g = 10,39 $/lb` présenté comme meilleur prix et conseil *« 23,50 $ moins cher cette semaine »* portant sur des gobelets !
  - Quantités/unités implicites (`1` = `1 lb` pour le poulet à `3,99 $/lb`, non précisé).
  - Économies affichées en négatif (`-12,95 $`, `-19,25 $`) en vert.
  - Titre promettant *« compare cette semaine vs semaine prochaine »* alors qu'aucune comparaison semaine prochaine n'apparaît quand aucun circulaire en avant-première n'est publié (lundi–mardi).
  - « Tout envoyer dans Ma Liste » envoie aveuglément des articles Home Hardware / Club Entrepôt dans la liste.
- **Cause racine vérifiée** :
  - `src/app/api/planner/route.ts:68-105` : trie les offres brutes par `effectivePrice` (prix affiché brut) sans filtrer par famille alimentaire (`product-matcher`), sans exclure les bannières non alimentaires, et sans comparer au `$/100g` pour les viandes/produits au poids !
  - `src/components/PlannerView.tsx:144,373` : affiche `-{formatCAD(sim.savingsVsWorst)}` et annonce toujours « cette semaine vs semaine prochaine » même si `hasPreviewFlyers === false`.
- **Correction prévue (Lot 2)** :
  - Filtrer strictement chaque essentiel du Planificateur via le moteur de pertinence alimentaire + bannières d'épicerie QC réelles (exclure Home Hardware, Princess Auto, Long & McQuade, etc.).
  - Pour les viandes/fromages/beurre, comparer sur le vrai prix unitaire normalisé (`perLb` / `per100g`) afin qu'un poulet à `2,29 $/100g` (`10,39 $/lb`) ne batte JAMAIS une poitrine à `4,49 $/lb` !
  - Afficher l'unité/format explicitement sur chaque ligne (`ex. prix au /lb · estimé 1 lb` ou `454 g`).
  - Afficher **`Économie : 12,95 $`** (au lieu de `-12,95 $`) + bandeau transparent quand les avant-premières ne sont pas encore publiées (*« Avant-premières disponibles dès mardi soir / mercredi »*).
  - Ajouter un aperçu / confirmation avant « Tout envoyer dans Ma Liste » (avec possibilité de décocher un article).

#### `[P0-6]` Scores contradictoires & affirmations inexactes (« zéro faux prix », Podium inversé, moyennes `5,4/10`)
- **Constat QA** (Bureau `#6` + Mobile `B16`) :
  - Beurre Lactantia : `9,2/10` dans la grille Maxi, mais `39/100 « Peu avantageux »` dans sa fiche (tandis que Beurre Compliments IGA à `4,77 $`, seulement `0,20 $` de moins, obtient `92/100 « Aubaine exceptionnelle »` !).
  - Podium Aubaines : framboises `9,4/10` classées 2e derrière Pepsi `8,5/10`.
  - Moyennes identiques `5,4/10` pour presque toutes les bannières (Duel, grille Maxi).
  - L'affirmation *« zéro faux prix »* dans « Comment c'est classé » est contredite par les points 3 et 4.
- **Causes racines vérifiées** :
  1. `src/lib/pricing.ts:690` (`estimateQuickDealScore10`) attribue `5.4` par défaut à tout article sans `originalPrice` et sans règle staple → la quasi-totalité des articles non-vedettes vaut exactement `5.4`, donc la moyenne de chaque bannière converge vers `5,4/10` !
  2. `src/lib/analytics.ts:699-723` (`buildProductAnalytics`) utilise une **formule totalement différente** de `estimateQuickDealScore10` : elle ignore les seuils d'aubaines québécois (beurre `4,97 $` !) et pénalise violemment (`-6` à `-32`) dès qu'un concurrent est moins cher de `0,20 $` (`56 - 17 = 39/100` « Peu avantageux » !) même si le prix est `25 %` sous le prix régulier ou sous la moyenne StatCan QC !
  3. `src/lib/promos-engine.ts` trie le Podium selon un `surpriseScore` interne alors que les cartes affichent le badge `quickScore10` (`8,5/10` devant `9,4/10` !).
- **Correction prévue (Lot 2)** :
  - **Unifier la cohérence des scores** : `analytics.ts` doit tenir compte du prix régulier, du repère StatCan QC ET du `estimateQuickDealScore10` (beurre `4,97 $` avec un concurrent à `4,77 $` doit être un **« Très bon prix » ~7,8–8,4/10**, et simplement signaler `0,20 $ moins cher chez IGA — idéal Imbattable`, JAMAIS `39/100 Peu avantageux` !).
  - Dans `PromosView` / `promos-engine.ts` : aligner le tri du Podium avec la note `/10` affichée (ou afficher clairement la métrique de classement unique : note `/10` en primaire, départage par `surpriseScore`), afin que `#1` ait toujours une note `>= #2 >= #3`.
  - Dans le Duel bannières : calculer la moyenne sur les **aubaines qualifiées** (ou le % d'aubaines ≥ 7,5/10 + meilleure offre) plutôt qu'une moyenne plate tirée à `5,4/10` par les articles sans prix barré.
  - Reformuler honnêtement l'encadré *« Comment c'est classé »* (supprimer « zéro faux prix », corriger « max 3 offres par bannière », ajuster la phrase « 7 grandes épiceries » pour préciser qu'elle couvre les grandes épiceries + rabais alimentaires vérifiés comme Tigre Géant/Adonis).

---

### B. Partie 1 — MAJEUR (`#7` à `#18`)

#### `[P1-7]` Doublons et prix contradictoires pour un même produit / circulaires en double
- **Constat QA** (Bureau `#7` + Mobile `B19`) :
  - Maxi : Bavette Houston `7,99 $` et `5,47 $`, Mini-concombres `1,99 $` et `0,50 $`, Pain La Récolte 3× identique.
  - Comparer « beurre » : Gay Lea 2×, Revlon 2× (Pharmaprix / Shoppers), St. Ives 2×.
  - Comparer 2 circulaires (`SplitFlyerView`) : Super C, Princess Auto et Jean Coutu apparaissent 2–3× avec des titres identiques impossibles à distinguer.
  - Favoris mobile : Costco présent 2× (11 favoris pour 10 bannières uniques : un « En attente » + un « Actif »).
- **Causes racines vérifiées** :
  - `src/lib/flipp.ts` : ne déduplique pas les articles identiques (`normalizedKey` + `price` + `merchant`) dans une même circulaire ni les bannières bilingues (`Shoppers Drug Mart` / `Pharmaprix`, `Giant Tiger` / `Tigre Géant`) dans `searchFlyerItems` !
  - `src/components/SplitFlyerView.tsx:198` : les `<option>` n'affichent pas les dates de validité (`26 nov. – 2 déc.`) ni le statut (`Avant-première` / `Actif`), ni ne dédupliquent les circulaires identiques.
  - `src/components/FavoritesView.tsx` & `AppShell.tsx` : Costco pouvait être sauvegardé avec deux `merchantId` différents (Flipp vs `990000001`).
- **Correction prévue (Lot 3)** :
  - Canoniser `merchant` dès `searchFlyerItems` (`canonicalizeQuebecMerchant`) et dédupliquer intelligemment les résultats identiques par `(canonicalMerchant, normalizedKey, price)` (et en cas de doublon dans un même circulaire à deux prix différents — ex. format différent ou offre membre vs standard — afficher distinctement la `saleStory` / format ou fusionner les vrais doublons stricts).
  - Dans `SplitFlyerView.tsx` : afficher `{merchant} — {titre traduit} ({dates}) [Avant-première]` et dédupliquer les doublons exacts.
  - Dans `AppShell.tsx` (`mergeProfileDefaults` + `handleToggleFavoriteMerchant`) et `FavoritesView.tsx` : dédupliquer `favoriteMerchants` par `merchantCanonicalKey(merchantName)` et résoudre les circulaires favoris par nom canonique (pas seulement `merchantId`) pour éliminer le double Costco !

#### `[P1-8]` Catégories (rayons) fausses & question « Avec os ou désossée ? » sur le beurre
- **Constat QA** (Bureau `#8` + Mobile `B20`) :
  - Maxi : pizza Ristorante, ketchup, chaussettes, sauce St-Hubert, barres granola, Play-Doh en `Fruits & légumes` ; jus Oasis et café glacé en `Surgelés` ; moulin à café en `Boissons` ; Lego Duplo en `Boulangerie` ; beurre à l'ail en `Fruits & légumes` ; œufs en `Autres` ; gobelets en `Boissons`.
  - Filtre Affiner demande `« Avec os ou désossée ? »` pour une recherche « beurre ».
- **Causes racines vérifiées** :
  - `src/lib/pricing.ts:373-436` (`classifyAisle`) :
    1. Ne convertit pas `œ → oe` (contrairement à `normalizeSearchText`), donc `Œufs` ne matche jamais `oeufs?` → tombe dans `Autres` !
    2. Teste `Fruits & légumes` EN PREMIER (`ail`, `tomates`, `pommes`, `oranges`), capturant pizza aux tomates, ketchup aux tomates, beurre à l'ail, chaussettes orange, sauce aux pommes !
    3. Teste `Surgelés` (`glace`) AVANT `Boissons` (capturant café glacé, thé glacé, boisson glacée) et ne teste `Pharmacie & maison` / non-alimentaire qu'à la fin !
  - `src/lib/search-taxonomy.ts:661-710` (`buildRefinementSteps`) : `boneStyle` et `skinStyle` ne vérifient PAS que la majorité des résultats sont `isMeatOrPoultry` (un seul article parasite contenant « filet » ou « entier » fait surgir « Avec os ou désossée ? » sur du beurre !).
- **Correction prévue (Lot 3)** :
  - Réécrire `classifyAisle` avec `normalizeSearchText` (`œ → oe`) et un **ordre de priorité rigoureux** :
    1. **Non-alimentaire / Maison & pharmacie** en premier (jouets Lego/Play-Doh, vêtements/chaussettes, appareils/moulins/poêles/friteuses, gobelets, papier, hygiène, cosmétiques, quincaillerie, instruments).
    2. **Surgelés explicites** (pizza surgelée, crème glacée, frites, légumes surgelés — en excluant `café glacé` / `thé glacé` / `jus`).
    3. **Garde-manger / sauces / condiments** (ketchup, sauce, soupe, pâtes, barres granola, beurre d'arachide, croustilles).
    4. **Boissons** (jus Oasis, café glacé, thé glacé, café, soda, bière, vin — en excluant moulin/cafetière/gobelets).
    5. **Produits laitiers & œufs** (œufs, beurre y compris beurre à l'ail, lait, fromage, yogourt).
    6. **Boulangerie** (pain, bagel, croissant — excluant jouets/gobelets).
    7. **Viandes & poissons** (excluant soupes/sauces/aliments animaux).
    8. **Fruits & légumes** (produits frais uniquement, excluant sauces/jus/pizzas/beurres/savons/couleurs).
  - Dans `buildRefinementSteps` (`search-taxonomy.ts`) : n'afficher `prepForm`, `boneStyle` et `skinStyle` QUE lorsque `>= 60 %` des articles filtrés sont `isMeatOrPoultry` !

#### `[P1-9]` Prix unitaires absurdes (bières, électroménager, non-alimentaire)
- **Constat QA** (Bureau `#9` + Mobile `B14`) :
  - Bière Budweiser `20,70 $/100 ml`, Corona `8,64 $/100 ml` (volume de la caisse de 12/24 ignoré).
  - Friteuse à air `2,40 $/100 ml`, poêle `0,35 $/100 ml`, papier hygiénique `0,58 $/100 g`, gobelets `0,44 $/100 g`.
- **Cause racine vérifiée** :
  - `src/lib/pricing.ts:103-213` (`parseNormalizedUnit`) :
    1. Ne détecte pas les formulations de caisses/multipacks comme `"24 canettes de 355 ml"`, `"12 x 355 ml"`, `"24/355 ml"`, `"caisse de 24 (355 ml)"`, `"12 bout. 341 ml"` → divise le prix d'une caisse de 24 par `355 ml` (24× trop cher !).
    2. Applique des calculs `$/100ml` / `$/100g` aux produits non alimentaires (capacité en litres d'une friteuse/poêle, grammage du papier/gobelets).
- **Correction prévue (Lot 3)** :
  - Ne jamais calculer de `$/100g` ni `$/100ml` pour les articles non alimentaires / électroménager / quincaillerie / vaisselle (garder uniquement `$/u.` pour les articles comptables comme `12 rouleaux`, `50 gobelets`, `40 capsules`).
  - Étendre la détection multipack dans `parseNormalizedUnit` : `(\d+)\s*(?:x|×|\/|canettes?|bouteilles?|bout\.?|pk|pack|un\.?|emballages?|sachets?|bo[îi]tes?)\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(ml|l|g|kg|oz)\b` + garde de vraisemblance (`$/100ml` > 15 $ sur une bière/boisson → rejeté).

#### `[P1-10]` Articles sans prix (« Voir circulaire ») avec boutons Ajouter & Imbattable actifs
- **Constat QA** (Bureau `#10`) : Beaucoup d'articles sans prix affichent « Voir circulaire », mais les boutons **Ajouter** et **Imbattable** restent actifs.
- **Correction prévue (Lot 4)** :
  - **Bouton Imbattable** : désactivé (ou masqué avec infobulle *« Prix requis pour une preuve Imbattable »*) dès que `price === null || isRebateOnly`.
  - **Bouton + Liste** : autoriser l'ajout comme rappel (« À vérifier en magasin ») avec libellé explicite **`+ Rappel`** / badge *« Prix à vérifier »* (et jamais compter un article sans prix comme Imbattable ni fausser le total).

#### `[P1-11]` Compteurs, totaux et signe d'économies incohérents
- **Constat QA** (Bureau `#11` + Mobile `B17`) :
  - Pastilles de listes : « Ma liste principale (1) » (non cochés), « QA Test (12) » (total non cochés), « Ma liste 12 » (liste active) — même format `(n)` ambigu.
  - Aubaines : « 19 aubaines vérifiées » en en-tête vs 13 affichées (podium 3 + 10).
  - Maxi : 237 offres dans la grille vs 238 dans le Duel.
  - « 27 bannières suivies » (Données) vs « 21 bannières » (Aubaines) vs « Toutes (98) » (Circulaires).
  - Signe d'économies : `« Économies totales : -4,02 $ »` en rouge dans la liste, `« -19,25 $ »` en vert dans le Planificateur, vs `« Économies cumulées 4,02 $ »` au Budget sans ventilation.
  - Budget : « Imbattables utilisés 10 » (venait du planificateur) et ignore les autres listes visibles.
- **Correction prévue (Lot 4)** :
  - **Uniformiser le signe d'économies partout** : **`Économies : +4,02 $`** (ou `4,02 $ économisés`) en **vert forêt** `#114B3C` dans `ShoppingListView`, `PlannerView` et `BudgetView`, avec mini-ventilation (`Circulaires : X $ · Coupons : Y $`).
  - **Clarifier les compteurs de listes** : afficher `restants/total` ou `(n)` = **articles restants à prendre** partout de façon uniforme avec infobulle claire (`3 restants sur 5`), et badge de navigation indiquant le total restant de la liste active.
  - **Aligner Aubaines** : afficher le vrai nombre d'offres dans l'onglet actif (`ex. 13 affichées sur 19 aubaines vérifiées`, avec bouton « Voir tout » pour afficher les 19 !).
  - **Budget** : clarifier que l'indicateur « Panier en cours » porte sur la liste active (en affichant son nom `« Panier en cours (Ma liste principale) »`) avec option de bascule **Liste active / Toutes mes listes**, et renommer « Imbattables utilisés » en **« Preuves Imbattable (liste active + archivées) »**.
  - **Clarifier les compteurs de bannières/circulaires** : distinguer `98 circulaires` vs `50 bannières` dans `FlyerGrid`, et préciser `27 bannières dans l'historique` dans `SettingsModal → Données`.

#### `[P1-12]` Filtre Halal (persistance + non-désactivation au reclic) & Alertes de prix
- **Constat QA** (Bureau `#12` + Mobile `A9`, `B23`) :
  - Dans `Comparer` : recliquer sur **« Halal »** quand il est actif ne le désactive pas (contrairement à `Aubaines`) ; il persiste silencieusement sur la recherche suivante (`beurre` ne retourne plus qu'1 offre de babeurre !).
  - Alerte créée avec libellé libre *« Beurre test QA ≤ 4,99 $ »* → 0 match (le nom personnel est utilisé comme requête Flipp !).
  - Alerte rapide *« Beurre ≤ 4,99 $ »* → *« Objectif atteint ! »* sur du beurre à l'ail 125 g et du lait de beurre, et vignettes carrées blanches (images non chargées).
- **Causes racines vérifiées** :
  - `src/components/CompareView.tsx`: le bouton filtre diététique fait `setDietaryFilter(f.id)` au lieu de `setDietaryFilter(dietaryFilter === f.id ? "all" : f.id)` ; `handleRunQuery` ne réinitialise pas `dietaryFilter` et aucun bandeau visible en haut ne signale qu'un filtre diététique masque les résultats.
  - `src/components/FavoritesView.tsx`: un seul champ sert à la fois de libellé et de mot-clé de recherche ; les résultats ne passent pas par `isStrictlyRelevantToQuery` / `product-matcher` ; `img` sans `onError` fallback laisse un carré blanc si le CDN Flipp bloque/échoue.
- **Correction prévue (Lot 4)** :
  - Dans `CompareView.tsx` : rendre tous les filtres diététiques **bascule ON/OFF au reclic** (cohérent avec `Aubaines`), réinitialiser le filtre diététique lorsqu'une nouvelle recherche est lancée (sauf si la requête contient « halal » ou que la préférence globale Halal est active), et afficher un badge/bandeau explicite **« Filtre Halal actif — Effacer »** au-dessus des résultats.
  - Dans `FavoritesView.tsx` :
    - Filtrer les correspondances d'alertes avec le nouveau `isStrictlyRelevantToQuery` + `product-matcher` (fini le beurre à l'ail 125 g / babeurre sur une alerte `Beurre` !).
    - Permettre de saisir un **produit recherché** + optionnellement un **nom personnalisé** (ou nettoyer automatiquement les mots non-produit / afficher la requête utilisée).
    - Ajouter un `onError` fallback propre (icône/emoji aliment) sur toutes les vignettes d'alertes pour éliminer les carrés blancs.

#### `[P1-13]` Lecteur de circulaire (taille bureau, zoom au changement de page, flash blanc, zones cliquables invisibles)
- **Constat QA** (Bureau `#13` + Mobile `A1`, `A4`, `A5`) :
  - Sur bureau : l'image de la page est petite et centrée avec d'immenses marges noires.
  - Le zoom se réinitialise à `100 %` au changement de page.
  - Grand rectangle blanc temporaire lors du passage à la page 2.
  - 27 zones cliquables totalement invisibles sur la page 1 sans repère visuel.
  - Mobile (`A1`) : barre de recherche dans le lecteur écrasée à une pastille `"C"`.
  - Mobile (`A4`, `A5`) : pagination `P.1..P.25` tronquée sans indice de défilement ; à 150 % zoom le bouton `150 %` a l'infobulle confuse « Réinitialiser le zoom (0) ».
- **Causes racines vérifiées** :
  - `src/components/FlyerViewer.tsx:1116` : `baseFitW={isFullscreen ? 1120 : 840}` et `baseFitH={isFullscreen ? 840 : 680}` sont codés en dur au lieu de s'adapter à la largeur/hauteur réelle du conteneur (`ResizeObserver`) !
  - `FlyerViewer.tsx:289` : `goToPage` remet `zoom` à `1` et `key={...activePage.id}` détruit/recrée tout le DOM des tuiles sans préchargement de la page suivante (`P+1`).
  - `FlyerPageCanvas.tsx:418` : les hotspots ont `ringClasses = "hover:ring-2 ..."` (totalement transparents hors survol).
  - `FlyerViewer.tsx:643-692` : les filtres visuels et l'input de recherche partagent la même rangée flex sans `flex-col sm:flex-row` / largeur dédiée sur mobile.
- **Correction prévue (Lot 5)** :
  - Mesurer dynamiquement la taille du viewport avec `ResizeObserver` dans `FlyerPageCanvas` / `FlyerViewer` pour remplir confortablement l'écran sur bureau (fini les énormes marges noires !).
  - Ajouter une **option « Conserver le zoom »** (ou conserver le zoom par défaut tout en recentrant le pan en haut de la nouvelle page) + **préchargement silencieux des tuiles de la page suivante** (`P+1`) et fond subtil pendant le chargement pour supprimer le flash blanc.
  - Quand `Zones prix` est activé : afficher un **repère visuel discret** (fin contour pointillé doux ou pastille de coin légère au repos) sur les zones cliquables pour rendre immédiatement évident que les articles sont cliquables.
  - **Mobile (`A1`, `A4`, `A5`)** : placer la barre de recherche du lecteur sur sa propre ligne pleine largeur sur `< sm` ; ajouter un indicateur `Page X / Y` + flèches/dégradé de défilement sur la barre de pages ; afficher un bouton dédié `↺ 100 %` distinct de l'indicateur de pourcentage.

#### `[P1-14]` Dates, libellés, langue, traduction des titres de circulaires & espaces manquants
- **Constat QA** (Bureau `#14` + Mobile `A3`, `A11`, `A13`, `B25`) :
  - Titres Flipp en anglais non traduits/tronqués : *« Weekly Flyer - Valid Thursday… »*, *« Flyer »*, *« Indexed »*, *« Sante »*, *« Holiday Insiders Report »*, *« quand c'est simple c'est encore mmmeilleur »*.
  - « Nouveaux (9) » devient « (8) » après Actualiser sans explication ; pas de filtre « Avant-première » ni de tri sur la page des circulaires ; ambiguïté `Toutes (98)` (circulaires) vs `50 bannières`.
  - **Espaces manquants & coupures `$`** : `4,77` / `$` sur deux lignes en mobile (`A3`), `Montréal(H2X1Y4)`, collures dans certains spans JSX (`budget hebdomadaire`, `Imbattables utilisés`, `4,97 $ chez Maxi`, `jusqu'au 2 déc.`, `rég. 6,49 $`, `Sur 0 tournée archivée`, etc.), faute `max 3 offre`.
- **Causes racines vérifiées** :
  - `formatCAD` (`pricing.ts:18`) retourne `${...} $` avec un **espace ordinaire** au lieu d'un **espace insécable `\u00A0`** (`4,77\u00A0$`) → provoque le retour à la ligne du symbole `$` dans les cartes étroites mobiles !
  - `flipp.ts:178` conserve le titre anglais brut de Flipp sans helper de nettoyage/traduction (`normalizeQuebecFlyerTitle`).
  - Plusieurs balises JSX adjacentes manquaient d'un `{" "}` explicite ou de `whitespace-nowrap`.
- **Correction prévue (Lot 6)** :
  - Passer `formatCAD` à l'**espace insécable `\u00A0`** (`4,77\u00A0$`) + `whitespace-nowrap` sur tous les montants (`ProductModal`, `BudgetView`, `PromosView`, `ShoppingListView`).
  - Créer `formatQuebecFlyerTitle(rawName)` dans `flipp.ts` : traduit proprement `Weekly Flyer` → `Circulaire de la semaine`, `Flyer` → `Circulaire`, `Indexed` → `Catalogue complet`, `Sante` → `Santé`, `Holiday Insiders Report` → `Guide des Fêtes`, nettoie les dates anglaises redondantes (déjà affichées en français juste en dessous !).
  - Ajouter le filtre **`Avant-première`** + sélecteur de tri (**Pertinence / A–Z / Nouveaux d'abord**) sur `FlyerGrid`, et afficher clairement `50 bannières (98 circulaires)`.
  - Auditer et corriger **toutes** les collures d'espaces JSX (`Montréal (H2X1Y4)`, `PromosView`, `BudgetView`, `ShoppingListView`, `PlannerView`, `ProductModal`, `FavoritesView`) + faute `max 3 offres`.

#### `[P1-15]` Fiche produit / analyse (StatCan 6 mois sur « 3 mois », cycle inventé, Ritz vs Triscuit, preuve Imbattable autoréférentielle)
- **Constat QA** (Bureau `#15` + Mobile `B21`) :
  - Historique « 3 mois » du beurre affiche mai à septembre (5–6 mois) ; cycle `~4 sem.` affiché alors qu'il n'y a que 2 relevés.
  - Ritz `162–212 g` : prix unitaire calculé sur `187 g` (point milieu inventé) et comparé à des **Triscuit** (produit différent).
  - « Meilleur prix : 2,63 $ » affiché sans `/lb` sur un article vendu à la livre.
  - **Preuve caisse Imbattable** sur un article Maxi indique **`Circulaire concurrent : Maxi`** (le concurrent, c'est lui-même !).
- **Causes racines vérifiées** :
  - `src/lib/statcan-qc.ts:677-681` : `RANGE_TO_MONTHS["90d"] = 5` (retourne 5 mois StatCan pour un onglet nommé « 3 mois »).
  - `src/lib/analytics.ts` : renvoie `estimatedPromoCycleWeeks = 4` par défaut même avec `< 4` semaines réelles.
  - `src/lib/product-matcher.ts` : pas de sous-famille pour les craquelins (`ritz` vs `triscuit` vs `breton` tombent dans `other` et se mélangent).
  - `src/components/ProductModal.tsx` : le bouton « Preuve caisse (Imbattable) » reste proposé sur la carte du produit lui-même même quand `item.merchant === priceMatchStore` !
- **Correction prévue (Lot 5)** :
  - Dans `ProductModal.tsx` & `PriceMatchSheet.tsx` : **ne JAMAIS proposer « Preuve Imbattable chez Maxi » pour un article qui est déjà chez Maxi** (afficher plutôt *« Déjà en spécial chez Maxi — aucune preuve Imbattable requise »*, et garder le bouton Imbattable uniquement pour les **vrais concurrents** moins chers !).
  - Dans `analytics.ts` : n'afficher un cycle promo (`~X sem.`) QUE lorsqu'au moins 4 semaines de vrais relevés existent (sinon afficher *« En cours d'observation »*).
  - Dans `statcan-qc.ts` : ajuster `RANGE_TO_MONTHS` (`30d: 3`, `90d: 3`, `180d: 6`, `365d: 12`) et préciser clairement la période officielle StatCan publiée (ex. *« 3 derniers mois publiés par StatCan »*).
  - Dans `pricing.ts` (`parseNormalizedUnit`) : marquer `isEstimated: true` sur les plages de poids (`162–212 g → ~187 g`) avec affichage `~` transparent.
  - Dans `product-matcher.ts` : ajouter des familles/sous-familles dédiées (`crackers_buttery` Ritz vs `crackers_wholegrain` Triscuit, `cereal`, `soft_drinks`, `chips`, etc.).
  - Afficher systématiquement `priceDisplay` (`2,63 $/lb` et non `2,63 $`) dans « Meilleur prix » de la fiche produit.

#### `[P1-16]` Actions destructrices sans confirmation (suppression de liste & historique Budget)
- **Constat QA** (Bureau `#16`) : Supprimer la liste « QA Test » (12 articles) se fait en 1 clic sans confirmation ; « Enregistrer mon panier actuel » (Budget) ne montre pas d'avance qu'on peut supprimer une entrée de l'historique.
- **Correction prévue (Lot 6)** :
  - Ajouter une **confirmation explicite en 2 étapes** (inline « Confirmer la suppression de « Nom » (12 articles) ? [Oui, supprimer] [Annuler] ») avant toute suppression de liste ou vidage complet dans `ShoppingListView.tsx`, ainsi qu'une confirmation avant suppression d'une entrée dans `BudgetView.tsx`.
  - Ajouter une mention discrète dans `BudgetView` (*« Chaque tournée enregistrée peut être supprimée à tout moment »*).

#### `[P1-17]` Synchro affichée « active / synchronisée » sur un profil neuf
- **Constat QA** (Bureau `#17`) : Sur un profil neuf sans code saisi, les Réglages affichent `SYNCHRO ACTIVE QC-...`, le code postal `H2X1Y4` est prérempli sans mention « par défaut », et le portefeuille de cartes affirme « Synchronisé sur tous tes appareils ».
- **Correction prévue (Lot 6)** :
  - Remplacer « Synchro active » / « Synchronisé sur tous tes appareils » par un état **honnête** :
    - Profil local nouvellement créé (aucun autre appareil lié) → **« Profil Cloud prêt · Code à partager »** (*« Scanne ce code QR sur ton autre appareil pour activer la synchro multi-appareils »*).
    - Après liaison (`?sync=...` ou saisie manuelle d'un code) → **« Synchronisé multi-appareils ✓ »** (persisté dans `profile`).
  - Indiquer clairement `Montréal (H2X1Y4 · défaut)` tant que l'utilisateur n'a pas encore défini son propre code postal.

#### `[P1-18]` Accessibilité (`aria-label`) & libellés techniques (« Expert Keepa », cartes fidélité)
- **Constat QA** (Bureau `#18`) :
  - Boutons icônes sans `aria-label` (`+`, cases « Cocher comme pris », pastilles de couleur de liste, boutons de fermeture).
  - « Expert Keepa » fait référence à un outil Amazon inconnu du grand public.
  - Cartes fidélité toutes cochées par défaut dans le planificateur sans montrer l'impact réel sur le total.
- **Correction prévue (Lot 6)** :
  - Ajouter des `aria-label` français précis sur tous les boutons icônes (`ShoppingListView`, `CompareView`, `FlyerViewer`, `PromosView`, `FavoritesView`, `SettingsModal`, `ProductModal`, `BarcodeScannerModal`).
  - Renommer **« Expert Keepa »** → **« Expert (Courbe escalier) »** partout (`SettingsModal`, `ProductModal`, `AppShell`).
  - Dans `PlannerView` : afficher explicitement le total de points/dollars fidélité effectivement déduits (`ex. 0,00 $ de points applicables cette semaine` ou `-2,00 $ en points PC Optimum`) afin que le « net après points » soit 100 % vérifiable.

---

### C. Partie 1 — MOYEN / MINEUR (`#19` à `#22`) & Partie 2 — SPÉCIFIQUES MOBILE (`A1` à `A13`, `B22`)

#### `[P1-M1]` Navigation mobile : Favoris & Alertes inaccessibles en mode Complet + libellé « Panier » trompeur (`Mobile A2, A10`)
- **Constat QA** : En mode `Complet` sur mobile (`AppShell.tsx:1883-1892`), la barre inférieure affiche `Listes / Circul. / Promos / Comparer / Panier / Budget` → **`Favoris` est totalement absent** (aucun bouton ni menu !), et `Panier` ouvre le Planificateur au lieu d'un panier.
- **Correction prévue (Lot 5)** :
  - Renommer `Panier` → **`Tournée`** (ou `Planif.`).
  - En mode `Complet` mobile : intégrer un bouton **`Plus`** (ou passer la barre à 5 boutons + `Plus` incluant `Favoris`, `Planificateur`, `Budget`, `Cartes`, `Scanner`, `Connexion IA`, ou ajouter un accès rapide `❤️ Favoris` dans l'en-tête mobile) afin que **Favoris & Alertes soient TOUJOURS accessibles en 1 tap** quel que soit le mode (`Épuré` ou `Complet`) !

#### `[P1-M2]` Débordements horizontaux & réglages bureau en mobile (`Mobile A4, A5, A6, A7, A12`)
- **Constat QA** :
  - Rangée bannières dans `Aubaines` (`A6`), onglets dans `Réglages` (`A7`), pagination `P.1..P.25` (`A4`) coupés à droite sans indicateur visuel de défilement horizontal.
  - Réglages exclusivement bureau (`Largeur de l'interface (Ordinateur)`, `Position du panneau Mes Listes sur grand écran`) affichés sur mobile (`A12`).
- **Correction prévue (Lot 5)** :
  - Ajouter des indices visuels de défilement (dégradé subtil à droite + boutons flèches ou `flex-wrap` adapté) sur les onglets `SettingsModal`, les bannières `PromosView` et la pagination `FlyerViewer`.
  - Masquer sur mobile (`hidden lg:block`) ou regrouper sous un encadré `Ordinateur uniquement` les options qui n'ont d'effet que sur grand écran.

#### `[P1-M3]` États de chargement trompeurs & « Vedettes de la semaine » non alimentaires (`Mobile A8, A13, B22` + Bureau Moyen)
- **Constat QA** :
  - `FavoritesView` affiche « En attente du prochain circulaire » pendant que `flyers` charge (`A8`), puis passe à « Actif cette semaine ».
  - Compteurs `Nouveaux (0) → (7) → (8)` / `Toutes (0)` pendant le chargement (`A13`) et chargement initial lent avec 112 images en attente au changement de page.
  - `TopDealsStrip` (« Vedettes de la semaine ») affiche une chaîne zinguée Princess Auto à `0,99 $` tout en affirmant *"chez Maxi, Super C, IGA, Metro, Provigo et Walmart"* (`B22`).
  - `SplitFlyerView` s'ouvre par défaut sur **Princess Auto (127 pages)** contre Super C (non alimentaire !).
  - Création de **listes personnalisées de magasins favoris** introuvable dans `FavoritesView` (uniquement présente dans `CompareView` et l'API IA).
- **Correction prévue (Lot 5 & Lot 7)** :
  - Passer `flyersLoading` à `FavoritesView` et `FlyerGrid` : afficher des squelettes / « Chargement… » tant que `flyersLoading === true` (jamais « En attente » ni `(0)` trompeur !).
  - Filtrer `/api/deals` (`TopDealsStrip`) exclusivement sur les **vraies épiceries alimentaires québécoises** + produits alimentaires triés par score d'aubaine (plus jamais de chaîne Princess Auto à `0,99 $` !).
  - Dans `SplitFlyerView.tsx` : choisir par défaut **2 grandes épiceries alimentaires QC** (`isMajorQuebecGrocery` + hors quincaillerie, ex. `Maxi` vs `Super C` ou les 2 premières bannières favorites) au lieu de `flyers[0]` (qui pouvait être Princess Auto en avant-première !).
  - Exposer un bloc **« Mes listes de magasins favoris »** (création/modification/suppression) directement dans **`FavoritesView.tsx`** en plus de `CompareView.tsx` !
  - Limiter le chargement d'images inutiles dans `FlyerViewer` (`loading="lazy"` sur les vignettes hors page, chargement uniquement des tuiles de la page courante + préchargement léger de la page suivante).

---

## 3. Plan d'exécution structuré en 7 Lots (avec critères d'acceptation)

| Lot | Périmètre & Points couverts | Fichiers principaux ciblés | Validation requise |
|---|---|---|---|
| **Lot 1 — Crash P0, Unités `$/lb ↔ $/100g` & Moteur Anti-Faux-Appariements** | `#1` (crash Nutella), `#2` (tri comparateur + tri note `/10`), `#3` & `B15` (faux appariements, non-food, Précision stricte ON), `#4` & `B14` (`2,85 $/lb` vs `0,29 $/100g` + piège savon) | `BarcodeScannerModal.tsx`, `/api/barcode/[code]/route.ts`, `src/app/error.tsx`, `pricing.ts`, `product-matcher.ts`, `search-taxonomy.ts`, `CompareView.tsx` | Tests unitaires dédiés (`pricing`, `product-matcher`, `search-taxonomy`) + test live Nutella 725g + vérif « beurre » & « poulet » zéro non-food |
| **Lot 2 — Fiabilité Planificateur & Harmonisation des Scores** | `#5` & `B24` (Planificateur fiable, unités explicites, confirmation envoi liste), `#6` & `B16` (scores cohérents grille vs fiche vs Podium, Duel bannières, encadré « Comment c'est classé ») | `/api/planner/route.ts`, `PlannerView.tsx`, `analytics.ts`, `pricing.ts`, `promos-engine.ts`, `PromosView.tsx` | Tests unitaires `analytics` & `promos-engine` + vérif Beurre Lactantia Maxi vs IGA + vérif Podium ordre décroissant |
| **Lot 3 — Rayons, Prix Unitaires Multipacks & Déduplication** | `#7` & `B19` (doublons Maxi/Shoppers/Costco/SplitFlyer), `#8` & `B20` (rayons `classifyAisle` + `Œufs` + « Avec os » sur beurre), `#9` & `B14` (bières multipacks + zéro `$/100ml` non-food) | `pricing.ts`, `flipp.ts`, `search-taxonomy.ts`, `SplitFlyerView.tsx`, `FavoritesView.tsx`, `AppShell.tsx` | Tests unitaires `classifyAisle` (pizza, ketchup, œufs, Oasis, Lego, Play-Doh, beurre à l'ail) + multipacks bière `24x355ml` + dédup Shoppers/Costco |
| **Lot 4 — Listes, Compteurs, Signes Économies, Halal & Alertes** | `#10` (articles sans prix), `#11` & `B17` (compteurs cohérents, signe `+4,02 $` vert, ventilation, Budget multi-listes), `#12` & `A9`/`B23` (Halal bascule ON/OFF + reset + alertes pertinentes + fallback images) | `ShoppingListView.tsx`, `BudgetView.tsx`, `CompareView.tsx`, `FavoritesView.tsx`, `PromosView.tsx`, `AppShell.tsx` | Tests unitaires + vérif Chrome : toggle Halal ON/OFF, alerte « Beurre test QA », zéro `-4,02 $` rouge |
| **Lot 5 — Lecteur Circulaire, Fiche Produit & Ergonomie Mobile** | `#13`, `A1`, `A4`, `A5` (taille lecteur bureau `ResizeObserver`, conservation zoom, préchargement P+1, repère zones, recherche mobile), `#15` & `B21` (Imbattable autoréférentiel, StatCan fenêtre, cycle honnête, Ritz vs Triscuit), `A2`, `A6`, `A7`, `A8`, `A10`, `A12`, `B22` (nav mobile Favoris + renommage Panier, vedettes alimentaires, SplitFlyer alimentaire, listes magasins dans Favoris) | `FlyerPageCanvas.tsx`, `FlyerViewer.tsx`, `ProductModal.tsx`, `PriceMatchSheet.tsx`, `statcan-qc.ts`, `AppShell.tsx`, `SettingsModal.tsx`, `TopDealsStrip.tsx`, `/api/deals/route.ts`, `FavoritesView.tsx` | Audit Chrome Desktop (`1440×920`) + Mobile (`390×844` & `524×1117`) sur tous les onglets |
| **Lot 6 — Langue, Typographie (`\u00A0$`), Confirmations, Synchro Honnête & Accessibilité** | `#14`, `A3`, `A11`, `A13`, `B25` (traduction titres Flipp, espaces insécables `\u00A0$`, collures JSX, filtre Avant-première + tri), `#16` (confirmations suppression), `#17` (statut synchro honnête), `#18` (`aria-label`, « Expert (Escalier) », fidélité transparente) | `pricing.ts`, `flipp.ts`, `FlyerGrid.tsx`, `ShoppingListView.tsx`, `BudgetView.tsx`, `SettingsModal.tsx`, `LoyaltyWalletModal.tsx`, `AppShell.tsx` | Audit complet textes/espaces + `npm test` + `npm run lint` + `npm run build` |
| **Lot 7 — Campagne de validation E2E finale & Mise en production** | Rejouer intégralement les scénarios QA Bureau + Mobile (incluant Nutella 725g, « poulet », « beurre », Planificateur Pack Classique & Halal, Maxi lecteur + grille, Aubaines, Favoris mobile, Budget, Réglages) + mise à jour `PASSATION.md` | Script E2E Chrome (Bureau + Mobile) + vérification live `https://circulaire-qc.vercel.app/` | 100 % tests unitaires verts, 0 erreur ESLint, 0 exception JS Chrome Bureau & Mobile |

---

## 4. Questions / validations avant de lancer le Lot 1

Tout est clair et directement actionnable. Deux choix de préférence mineurs à confirmer si tu veux ajuster notre approche par défaut :
1. **Ordre d'exécution** : Souhaites-tu qu'on exécute **tous les lots de 1 à 7 d'un bloc** (avec commits propres lot par lot et vérification finale complète), ou préfères-tu valider entre deux étapes (ex. Lot 1–3 d'abord, puis Lot 4–7) ?
2. **Zones cliquables du lecteur (`#13`)** : Par défaut quand « Zones prix » est actif, préfères-tu un **cadre très discret** sur les produits (pour voir immédiatement qu'on peut cliquer) ou juste une **pastille discrète / indicateur au chargement** pour garder le visuel du circulaire papier intact ?
