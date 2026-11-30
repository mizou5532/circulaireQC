# ROADMAP_V3.md — Cahier des charges détaillé V3 (CirculaireQC)

> **À l'attention de la prochaine IA** : L'utilisateur a explicitement validé et sélectionné les **11 fonctionnalités ci-dessous (`#1` à `#11`)** pour la version **V3**.
> **Exigence forte de l'utilisateur** : Chaque point doit être **approfondi, soigné visuellement, robuste sur les cas limites et validé par des tests** (lint, build, tests unitaires/logiques et vérification en direct des routes API et du rendu).
>
> **Règles transversales obligatoires (ne jamais déroger)** :
> - **Design System** : Fond papier chaud `#F7F5F0`, cartes `#FFFFFF`, bordures `#E5DFD3`, vert forêt `#114B3C`, terracotta érable `#D94E28`, ambre `#B87A14`. Pas de thèmes néon/violet génériques.
> - **Langue** : Français québécois naturel (`circulaire`, `aubaine`, `bannière`, `Imbattable`, `4,99 $`, `$/lb`, `$/100g`).
> - **Dual-UX** : Ordinateur = préparation confortable, analyse, plein écran, multi-comparaison ; Téléphone = ultra-rapide « En magasin » à une main et à la caisse.
> - **React 19 strict ESLint** : Jamais de `setState` synchrone dans un `useEffect` (lire le cache synchrone au rendu, mettre à jour l'état uniquement dans un callback asynchrone `.then()` ou événement).
> - **Persistance Cloud** : Toute nouvelle donnée utilisateur doit être stockée dans `UserProfileState`, synchronisée via `localStorage` + `PUT /api/profile` dans `extras_json` (SQLite `src/lib/db.ts` ET Supabase `src/lib/storage.ts` — aucune migration SQL destructive requise grâce à la colonne JSONB `extras_json`).
> - **Portails plein écran** : Tout modal ou feuille ouvrable depuis la visionneuse circulaire doit utiliser `createPortal(..., document.fullscreenElement ?? document.body)`.
> - **Logos HD** : Pour toute nouvelle bannière québécoise, fournir un logo vectoriel net dans `public/icons/logos/<nom>.svg` et l'enregistrer dans `resolveHighResBannerLogo()` (`src/lib/search-taxonomy.ts`).

---

## Vue d'ensemble des 11 chantiers V3 (ordre d'exécution recommandé)

| # | Fonctionnalité | Inspiration | Priorité UX | Statut |
|---|---|---|---|---|
| **#1** | Mode « Encerclage rapide » sur le circulaire | Flipp / Reebee | Desktop & Mobile | ✅ Fait (Lot 1) |
| **#2** | Filtre « Vraies aubaines / Halal » sur le circulaire & tri par note `/10` | Glouton | Desktop | ✅ Fait (Lot 1) |
| **#3** | Recherche instantanée DANS le circulaire ouvert avec saut de page | Flipp | Desktop & Mobile | ✅ Fait (Lot 1) |
| **#4** | Comparaison côte à côte de 2 circulaires (écran large) | Exclusif Desktop | Desktop | ✅ Fait (Lot 1) |
| **#5** | Détecteur de « Pièges de circulaire » québécois | ECOON | Desktop & Mobile | ✅ Fait (Lot 2) |
| **#6** | Section « Raretés & Records de la semaine » (Supabase) | Glouton / Keepa | Desktop | ✅ Fait (Lot 2) |
| **#7** | Conseiller « Stockage & Congélation » sur grosses aubaines | ECOON | Desktop & Mobile | ✅ Fait (Lot 3) |
| **#8** | Calendrier saisonnier des meilleurs prix au Québec | Keepa / QC | Desktop | ✅ Fait (Lot 3) |
| **#9** | Portefeuille de cartes de fidélité (codes-barres plein écran caisse) | Flipp / Reebee | Mobile (Caisse) | ✅ Fait (Lot 4) |
| **#10** | Cumul de rabais (« Calculateur Couponing ») | Couponing r/Quebec | Desktop & Mobile | ✅ Fait (Lot 4) |
| **#11** | Ordre personnalisé des rayons selon TON magasin | Bring! / AnyList | Mobile (En magasin) | ✅ Fait (Lot 4) |

---

## Spécifications détaillées par fonctionnalité

### #1 — Mode « Encerclage rapide » sur le circulaire (1 clic = ajouté à la liste)
- **Problème résolu** : En feuilletant un circulaire de 25 pages le mercredi, ouvrir la fiche complète à chaque produit ralentit la préparation de la liste.
- **Comportement attendu** :
  - Ajouter un interrupteur **`✏️ Encerclage rapide`** dans la barre d'outils normale ET dans la pilule flottante plein écran de `src/components/FlyerViewer.tsx`.
  - Quand le mode est **OFF** (défaut) : clic sur un produit → ouvre `ProductModal` (comportement actuel).
  - Quand le mode est **ON** :
    - Un clic sur n'importe quelle zone produit l'**encercle visuellement** (animation cercle/bordure vert forêt `#114B3C` + micro-vibration sonore/haptique si mobile `navigator.vibrate?.(15)` + badge `✓ Dans ma liste`) et l'ajoute immédiatement à la liste active (recliquer dessus le retire de la liste).
    - Sur la pilule de survol, afficher un bouton secondaire compact `📊 Fiche` permettant d'ouvrir `ProductModal` si l'utilisateur veut voir l'historique d'un produit précis sans quitter le mode rapide.
    - Afficher un mini compteur flottant en bas : *« X articles encerclés sur ce circulaire »* (cliquable pour voir/ouvrir la liste).
- **Fichiers touchés** : `src/components/FlyerViewer.tsx`, `src/components/AppShell.tsx` (callback `onRemoveFromListByFlyerItemId(flyerItemId)` pour permettre de décocher en recliquant).
- **Tests & critères d'acceptation** :
  - Cliquer en mode rapide ajoute l'article sans ouvrir `ProductModal` ; recliquer le retire proprement.
  - Fonctionne aussi bien en vue normale qu'en mode plein écran (sans conflit avec le glisser-déposer `dragRef.current.moved`).
  - L'état encerclé reste synchronisé avec la barre latérale « Mes Listes » en temps réel.

---

### #2 — Filtre « Vraies aubaines / Halal » directement sur le circulaire & tri par note `/10`
- **Problème résolu** : Repérer en 2 secondes les vraies aubaines d'une page chargée de 30 produits, ou isoler immédiatement les produits Halal d'un circulaire.
- **Comportement attendu** :
  - Créer un estimateur rapide côté client/serveur `estimateQuickDealScore10(item: FlyerItem): number` dans `src/lib/pricing.ts` (basé sur `discountPercent`, `originalPrice` vs `price`, présence d'un prix choc connu, et unité `$/100g` ou `$/lb` par catégorie — ex. poitrine de poulet désossée ≤ 4,99 $/lb → `9.0/10`, beurre 454 g ≤ 4,99 $ → `9.2/10`) afin de noter **instantanément (0 ms)** les 300+ articles d'un circulaire sans faire 300 appels API.
  - Dans `src/components/FlyerViewer.tsx` :
    - Ajouter 3 filtres rapides dans la barre (normal & plein écran) : **`Tous`**, **`🔥 Aubaines 8/10+`**, **`🌙 Halal`**.
    - En **vue Circulaire visuelle** : lorsqu'un filtre est actif, les articles correspondants sont mis en valeur par un halo lumineux doré/vert + badge de note (`9,2/10` ou `🌙 Halal`) et les autres zones restent discrètes.
    - En **vue Grille & Prix** : ajouter l'option de tri **`⭐ Meilleure note d'aubaine (/10)`** et afficher la pastille note `/10` sur chaque carte.
- **Fichiers touchés** : `src/lib/pricing.ts`, `src/components/FlyerViewer.tsx`.
- **Tests & critères d'acceptation** :
  - Tests unitaires sur `estimateQuickDealScore10()` couvrant : rabais ≥ 40 % vs prix régulier, rabais modeste 5 %, prix sans `originalPrice`, produits phares QC (beurre, poulet, fromage, œufs, fraises).
  - Bascule instantanée (0 ms) sans re-fetch réseau ; aucun blocage du zoom/pan en plein écran.

---

### #3 — Recherche instantanée DANS le circulaire ouvert avec saut de page
- **Problème résolu** : Trouver rapidement où se cache « saumon » ou « beurre » dans un circulaire de 25 pages sans passer en vue Grille.
- **Comportement attendu** :
  - Ajouter un champ compact **`🔍 Chercher dans ce circulaire…`** accessible en vue Circulaire visuelle (et via un bouton loupe ouvrant un mini champ flottant en plein écran + raccourci clavier `/`).
  - Dès la saisie (insensible aux accents), filtre `detail.items` et affiche une barre compacte :
    - Nombre de résultats trouvés (ex. *« 4 résultats · Pages 1, 6, 14 »*).
    - Pilules cliquables par page correspondante + boutons **`◀ Précédent`** / **`▶ Suivant`** pour sauter d'un résultat à l'autre.
    - En arrivant sur la page, le ou les produits correspondants sont **mis en surbrillance pulsante** (contour ambre/or) et la caméra se centre automatiquement sur le produit si le zoom > 1.
- **Fichiers touchés** : `src/components/FlyerViewer.tsx`.
- **Tests & critères d'acceptation** :
  - Recherche accent-insensible (`boeuf` trouve `BŒUF`, `creme` trouve `Crème`).
  - Sauter au résultat sur la page 14 met à jour `currentPageIdx` et surligne la bonne zone produit.
  - Raccourci `/` ouvre la recherche et `Échap` la referme sans quitter le plein écran si possible.

---

### #4 — Comparaison côte à côte de 2 circulaires (Mode Desktop écran large)
- **Problème résolu** : Sur ordinateur, comparer visuellement la page 1 de Maxi à gauche et Super C à droite sans faire d'allers-retours.
- **Comportement attendu** :
  - Bouton **`🆚 Comparer 2 circulaires`** visible sur grand écran (`lg:inline-flex`) dans la barre supérieure de `FlyerViewer.tsx` (et sur la page d'accueil `FlyerGrid.tsx`).
  - Ouvre une vue split-screen (`grid-cols-2 gap-3 h-[84vh]`) dans un composant dédié `src/components/SplitFlyerView.tsx` :
    - Panneau gauche : circulaire A (avec sélecteur déroulant de bannière, navigation pages indépendante, zoom indépendant, clic produit ouvrant `ProductModal`).
    - Panneau droit : circulaire B (ex. par défaut le 2e favori de l'utilisateur, changeable en 1 clic).
    - Option **`🔗 Zoom synchronisé`** optionnelle.
    - Utilise le même moteur de tuiles Ultra-HD TMS natif (factoriser le canvas de rendu TMS dans un sous-composant réutilisable `src/components/FlyerPageCanvas.tsx` pour éviter toute duplication de code !).
- **Fichiers créés / touchés** : `src/components/FlyerPageCanvas.tsx` (refactor propre depuis `FlyerViewer.tsx`), `src/components/SplitFlyerView.tsx`, `src/components/FlyerViewer.tsx`, `src/components/AppShell.tsx`.
- **Tests & critères d'acceptation** :
  - Aucune régression sur le lecteur simple (zoom molette, clic-glisser, plein écran, portail modal).
  - Les deux panneaux chargent depuis `client-cache.ts` sans re-fetch si déjà visités.
  - Cliquer un article à gauche ou à droite ouvre `ProductModal` et permet d'ajouter à la liste active.

---

### #5 — Détecteur de « Pièges de circulaire » québécois
- **Problème résolu** : Les circulaires du Québec utilisent des formulations qui induisent en erreur (ex. « 2/9 \$ ou 5,49 \$ ch. », « Prix membre Moi/Scène+ seulement », « Limite de 2 », « vendu au /100g vs /lb »).
- **Comportement attendu** :
  - Créer `detectFlyerTraps(item: FlyerItem | EnrichedItemDetail): FlyerTrapWarning[]` dans `src/lib/pricing.ts` et ajouter `trapWarnings?: FlyerTrapWarning[]` sur `FlyerItem` (`src/lib/types.ts`).
  - Types de pièges détectés automatiquement à partir de `prePriceText`, `postPriceText`, `saleStory`, `description`, `disclaimerText` :
    1. `multi_buy_required` (`⚠️ Achat multiple`) : ex. `2 pour 8 $`, `3/10 $`, `à l'achat de 2` → précise si le prix unitaire exige d'en acheter plusieurs.
    2. `member_only` (`💳 Carte membre requise`) : détecte `prix membre`, `carte moi`, `scène+`, `pc optimum requis`, `avec la carte`, `membre seulement`.
    3. `quantity_limit` (`✋ Limite par client`) : extrait la limite exacte (`Limite de 2`, `max 4`, `lim. 3`).
    4. `short_duration` (`⏱️ Offre très courte`) : détecte `vendredi fou`, `1 jour seulement`, `3 jours`, `vendredi au dimanche`, ou `validTo - validFrom <= 3 jours`.
    5. `per_100g_illusion` (`⚖️ Prix au 100 g`) : avertit quand un prix semble très bas (ex. `2,99 $/100g`) mais équivaut en réalité à `13,56 $/lb` (`29,90 $/kg`) !
  - Afficher des badges clairs et non-intrusifs sur les cartes dans `CompareView.tsx` et un encadré explicatif détaillé dans `ProductModal.tsx`.
- **Fichiers touchés** : `src/lib/types.ts`, `src/lib/pricing.ts`, `src/lib/flipp.ts`, `src/components/CompareView.tsx`, `src/components/ProductModal.tsx`.
- **Tests & critères d'acceptation** :
  - Suite de tests unitaires couvrant les 5 types de pièges avec de vrais intitulés québécois (Maxi, IGA, Metro, Super C, Walmart).
  - Vérifier qu'il n'y a pas de faux positifs sur un spécial simple normal (ex. `Beurre Lactantia 454 g — 4,97 $`).

---

### #6 — Section « Raretés & Records de la semaine » (Supabase)
- **Problème résolu** : Savoir immédiatement quels produits cette semaine sont à leur **plus bas prix historique** enregistré dans la base Supabase (ou avec un rabais exceptionnel ≥ 35 %) sans chercher produit par produit.
- **Comportement attendu** :
  - Créer l'endpoint `GET /api/records?postalCode=...&halal=0|1&merchants=...` (`src/app/api/records/route.ts`) + requête dédiée dans `src/lib/storage.ts` & `src/lib/db.ts` :
    - Compare les offres actives de la semaine (`valid_to >= now`) à l'historique archivé par `normalized_key` (en réutilisant les règles strictes anti-aberrations de `analytics.ts` : clôture ONS `0.48×`–`2.15×`, même produit).
    - Classe les trouvailles en 2 catégories :
      1. **`🏆 Plus bas historique`** (quand 2+ semaines d'historique existent et que le prix actuel ≤ min historique).
      2. **`💎 Rabais rares & chocs`** (rabais vérifié ≥ 35 % vs prix régulier ou prix exceptionnel dans la catégorie).
  - Intégrer un onglet / bandeau visuel dédié **`🏆 Records & Raretés`** dans la page d'accueil (ou onglet dédié / sous-onglet dans `TopDealsStrip.tsx`) avec filtres **`🌙 Halal`** et **`❤️ Mes favoris`** + bouton `+ Liste`.
- **Fichiers créés / touchés** : `src/app/api/records/route.ts`, `src/lib/storage.ts`, `src/lib/db.ts`, `src/components/RecordsStrip.tsx` (ou intégration dans `TopDealsStrip.tsx`), `src/components/AppShell.tsx`.
- **Tests & critères d'acceptation** :
  - Tester `GET /api/records?postalCode=H1G2T4` sur SQLite local ET Supabase production : doit répondre en < 1,5 s, sans aucun prix aberrant (`0 $`, `59,99 $` mal apparié).
  - Vérifier que le filtre `halal=1` exclut strictement le porc/alcool et privilégie les produits Halal.

---

### #7 — Conseiller « Stockage & Congélation » sur les grosses aubaines
- **Problème résolu** : Aider l'utilisateur à décider s'il doit acheter 1 seul paquet ou faire des réserves quand un aliment est à un prix exceptionnel.
- **Comportement attendu** :
  - Créer une base de connaissances culinaire québécoise fiable `src/lib/storage-guide.ts` couvrant ~35 grandes familles alimentaires (poulet cru, bœuf haché, steaks, saumon/poisson, beurre, fromage cheddar/mozzarella en bloc, pain/bagels, petits fruits, légumes, café en grains/moulu, œufs, lait, huile, pâtes, riz, etc.) :
    - `freezable: boolean`
    - `fridgeDays: string` (ex. `2 à 3 jours`)
    - `freezerMonths: string | null` (ex. `6 à 9 mois`)
    - `pantryMonths: string | null`
    - `stockUpTip: string` (conseil pratique concret en français QC, ex. *« Emballe les poitrines individuellement sous vide ou en sac congélation pour décongeler juste ce qu'il faut. »*)
  - Dans `ProductModal.tsx`, afficher une carte élégante **« ❄️ Conseiller Réserve & Congélation »** (particulièrement mise en avant quand `dealScore >= 75` : *« Excellente aubaine pour stocker ! Se congèle 6 à 9 mois »*).
- **Fichiers créés / touchés** : `src/lib/storage-guide.ts`, `src/components/ProductModal.tsx`.
- **Tests & critères d'acceptation** :
  - Tests unitaires sur `getStorageAdvice(name, aisle)` : vérifie les correspondances clés (poulet, beurre, cheddar, fraises, café, pain) et retourne `null` proprement pour le non-alimentaire (papier hygiénique, détergent, électronique Costco).

---

### #8 — Calendrier saisonnier des meilleurs prix au Québec
- **Problème résolu** : Comprendre les cycles saisonniers du Québec (quand les fraises, bleuets, pommes, maïs, courges, agneau, dinde, BBQ, rentrée, Fêtes sont au plus bas).
- **Comportement attendu** :
  - Créer `src/lib/seasonality-qc.ts` cartographiant les 12 mois de l'année au Québec :
    - Par produit (`getProductSeasonality(name, currentMonth)`): retourne `status: "peak_season" | "good_season" | "off_season"`, `bestMonths: string[]`, et un message court (*« 🌱 En saison au Québec (juin–juillet) : les meilleurs prix de l'année approchent ! »* ou *« ❄️ Hors saison au Québec : privilégie le surgelé ou attends le pic de juin »*).
    - Par mois courant (`getMonthlyQcHighlights(month)`): top 6–8 aliments les plus avantageux ce mois-ci au Québec (cliquables pour lancer la recherche directe dans **Comparer** !).
  - Intégrer :
    1. Un badge saisonnier discret dans `ProductModal.tsx` (section Analyse de prix).
    2. Un widget compact **« 📅 En saison ce mois-ci au Québec »** dans `CompareView.tsx` ou `PlannerView.tsx` permettant de cliquer un aliment de saison pour comparer tous les magasins en 1 clic.
- **Fichiers créés / touchés** : `src/lib/seasonality-qc.ts`, `src/components/ProductModal.tsx`, `src/components/CompareView.tsx`.
- **Tests & critères d'acceptation** :
  - Tests unitaires vérifiant les 12 mois et les produits saisonniers majeurs (fraises en juillet = `peak_season`, en janvier = `off_season` ; pommes en septembre/octobre = `peak_season`).

---

### #9 — Portefeuille de cartes de fidélité (Codes-barres plein écran à la caisse)
- **Problème résolu** : À la caisse (téléphone en mode *En magasin*), éviter de jongler entre 4 applications (PC Optimum, Scène+, Moi, Costco, Jean Coutu, Adonis) pour scanner sa carte de points.
- **Comportement attendu** :
  - Étendre `UserProfileState` (`src/lib/types.ts`, `db.ts`, `storage.ts`, `api/profile/route.ts`) avec :
    ```ts
    export interface LoyaltyWalletCard {
      id: string;
      programId: "pc_optimum" | "scene_plus" | "moi" | "costco" | "air_miles" | "custom";
      label: string;
      cardNumber: string;
      barcodeFormat: "CODE128" | "EAN13" | "QR";
      color: string;
      createdAt: string;
    }
    ```
  - Créer `src/components/LoyaltyWalletModal.tsx` (accessible en 1 tap depuis l'en-tête de `ShoppingListView.tsx` en mode *En magasin* ET depuis la barre mobile/desktop) :
    - Liste visuelle des cartes enregistrées (style Apple Wallet / Google Wallet avec couleurs officielles des programmes QC).
    - **Ajout rapide** : saisie du numéro OU scan direct du code-barres de la carte physique via la caméra (`BarcodeDetector` déjà maîtrisé dans `BarcodeScannerModal.tsx` !).
    - **Affichage plein écran ultra-lumineux** (`bg-white`, fond blanc pur, code-barres vectoriel SVG généré proprement via `jsbarcode` ou générateur Code128 SVG léger sans dépendance lourde, + `qrcode` déjà installé pour le format QR) prêt à être scanné instantanément par la caissière.
    - Utiliser `createPortal` si ouvert depuis un contexte modal/plein écran.
- **Fichiers créés / touchés** : `src/lib/types.ts`, `src/lib/barcode-svg.ts` (générateur SVG Code128 pur TypeScript, 0 dépendance externe fragile, ou `bwip-js`/`jsbarcode` vérifié), `src/components/LoyaltyWalletModal.tsx`, `src/components/ShoppingListView.tsx`, `src/components/AppShell.tsx`, `src/lib/db.ts`, `src/lib/storage.ts`, `src/app/api/profile/route.ts`.
- **Tests & critères d'acceptation** :
  - Tests unitaires sur l'encodage Code128 SVG (vérifier qu'un numéro typique 16 chiffres génère un SVG valide avec barres start/checksum/stop).
  - Sauvegarde & chargement vérifiés via `PUT`/`GET /api/profile` (Supabase + SQLite).
  - Affichage net et lisible sur mobile (360 px de large) avec numéro espacé lisible sous le code-barres.

---

### #10 — Cumul de rabais (« Calculateur Couponing » sur la liste d'achats)
- **Problème résolu** : Au Québec, les économies maximales viennent du cumul : *Prix circulaire + Coupon papier/Websaver + Remise Checkout 51 / Caddle / Eclipsa + Offre perso PC Optimum / Moi / Scène+*.
- **Comportement attendu** :
  - Étendre `ShoppingListItem` (`src/lib/types.ts`) avec des champs optionnels rétrocompatibles :
    ```ts
    couponDiscount?: number | null;       // ex. 1.00 ($) coupon papier / Websaver
    cashbackDiscount?: number | null;     // ex. 1.25 ($) Checkout 51 / Caddle / Eclipsa
    loyaltyBonusDollars?: number | null;  // ex. 2.00 ($) offre perso 2000 pts PC
    couponNote?: string | null;           // ex. "Checkout 51 + coupon 1$"
    ```
  - Dans `ShoppingListView.tsx` :
    - Sur chaque article de la liste, ajouter un bouton discret **`🎟️ + Coupon`** ouvrant un mini-tiroir inline permettant d'entrer rapidement un coupon `$`, une remise app `$` ou des points perso `$` (avec préréglages rapides `+0,50 $`, `+1,00 $`, `+2,00 $`).
    - Afficher clairement : prix circulaire barré → **Prix net réel** (ex. `5,77 $` → **`3,52 $ net`**) et badge `🎟️ -2,25 $ cumulés`.
    - Mettre à jour automatiquement le **Total estimé net** de la liste et le **cumul d'économies archivé dans Budget (`BudgetView.tsx`)** !
- **Fichiers touchés** : `src/lib/types.ts`, `src/components/ShoppingListView.tsx`, `src/components/AppShell.tsx`.
- **Tests & critères d'acceptation** :
  - Vérifier que le prix net d'un article ne descend jamais sous `0,00 $` (`Math.max(0, ...)`).
  - Vérifier le calcul du total de liste et de `totalSavings` avec quantités `> 1` (ex. `qty = 2`, coupon par unité).
  - Rétrocompatibilité totale avec les listes existantes dans Supabase (où ces champs sont `undefined`).

---

### #11 — Ordre personnalisé des rayons selon TON magasin
- **Problème résolu** : En magasin, l'ordre alphabétique des rayons fait faire des allers-retours. Chaque Maxi, Super C ou Adonis a son propre parcours (ex. *Fruits & légumes → Boulangerie → Viandes → Laitiers → Garde-manger → Surgelés → Boissons → Pharmacie*).
- **Comportement attendu** :
  - Étendre `UserProfileState` (`src/lib/types.ts`, `db.ts`, `storage.ts`, `api/profile/route.ts`) avec :
    ```ts
    customAisleOrder?: GroceryAisle[];
    aisleOrderByStore?: Record<string, GroceryAisle[]>; // optionnel : ordre par bannière!
    ```
  - Dans `ShoppingListView.tsx` (lorsque le tri **« Par rayon »** est actif) :
    - Bouton **`↕️ Ordre des rayons`** ouvrant un petit éditeur tactile (boutons `↑` / `↓` fiables sur téléphone ET glisser-déposer sur ordinateur) + **Modèles de parcours rapides** (*Parcours classique QC*, *Parcours Maxi / Super C*, *Parcours Costco*).
    - Sauvegarde automatique dans le profil (localStorage + Supabase) et application immédiate sur la liste active en mode *En magasin*.
- **Fichiers touchés** : `src/lib/types.ts`, `src/components/ShoppingListView.tsx`, `src/components/AppShell.tsx`, `src/lib/db.ts`, `src/lib/storage.ts`, `src/app/api/profile/route.ts`.
- **Tests & critères d'acceptation** :
  - Déplacer « Surgelés » en dernier et « Fruits & légumes » en premier réordonne instantanément les groupes de la liste.
  - Si un nouveau rayon apparaît qui n'était pas dans `customAisleOrder`, il s'ajoute proprement à la fin sans crash ni duplication.
  - Persistance vérifiée après rafraîchissement complet de la page et via synchro QR téléphone.

---

## Protocole de tests obligatoire pour la V3

L'utilisateur exige que **chaque chantier soit testé proprement avant commit/push** :
1. **Tests unitaires automatisés (`node --test` ou `vitest`)** :
   - Ajouter un script `"test"` dans `package.json` (Node 22 supporte nativement `node --test` ou `tsx --test` sans lourdeur) couvrant :
     - `pricing.ts` (`estimateQuickDealScore10`, `detectFlyerTraps`, `formatPriceDisplay`, `parseNormalizedUnit`, `detectShrinkflation`)
     - `search-taxonomy.ts` (`classifyItemAttributes`, `buildRefinementSteps`, `resolveHighResBannerLogo`, `resolveStoreProductUrl`)
     - `storage-guide.ts` & `seasonality-qc.ts`
     - `barcode-svg.ts` (Code128 checksum & rendu SVG)
     - `analytics.ts` (filtrage anti-aberrations ONS)
2. **Qualité statique** : `npm run lint` (0 erreur, 0 avertissement) + `npm run build` (TypeScript + Turbopack strict).
3. **Tests d'intégration API en direct** :
   - Tester les routes `/api/health`, `/api/flyers`, `/api/records`, `/api/search`, `/api/analytics`, `/api/profile` (`PUT` + `GET` roundtrip) contre le serveur de production local puis après déploiement sur `https://circulaire-qc.vercel.app/`.
4. **Passation** : Toujours mettre à jour `PASSATION.md` et cocher les points complétés ici au fur et à mesure.
