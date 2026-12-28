# Journal : CirculaireQC

On ajoute en bas. On ne relit jamais ce fichier en entier : on cherche un mot précis ou on lit la fin.
Une entrée : `## AAAA-MM-JJ HH:MM — titre`, puis 2 à 5 lignes.

## 2026-12-07 01:00 — V4.4 : Correctif complet du scanner code-barres (iPhone + universel) & vérification promo en rayon
- Cause trouvée : l'ancien scanner s'arrêtait sans rien dire dès que `window.BarcodeDetector` manquait (tous les iPhone et Firefox), et `<video>` caché avant `play()` pouvait geler la caméra iOS.
- Refonte complète : moteur 3 niveaux (`zxing-wasm` auto-hébergé dans `public/wasm/zxing_reader.wasm` + décodeur 1D pur TypeScript + `BarcodeDetector` quand présent), caméra HD avec lampe/zoom/lentille, secours « Prendre une photo » et « Image », cascade multi-bases (Open Food Facts Canada/World, Open Products/Beauty Facts, UPCitemdb), verdict promo clair (exact / autre variété à ne pas confondre / équivalent / pas en promo), affichage du produit même sans prix avec `+ Ma liste (sans prix)`, croisement en direct avec `Ma liste`, et Service Worker `v4.4.0` qui précâche le moteur hors ligne.
- Preuves : `npm run lint` (0/0), `npm test` (274/274 dont 16 nouveaux tests V4.4), `npm run build` OK, 18/18 tests Playwright E2E (iPhone 390×844 sans `BarcodeDetector` avec flux caméra réel, secours sans WASM, photos floues/reflets/inversées, sans prix, alerte mauvaise variante liste, bureau) + captures clair/sombre à 320, 375×812, 390×844 et 1280 px.

## 2026-12-07 14:00 — Audit du 7 déc. : §3 terminé (stabilité et compteurs)
- Aubaines, Comparer, Favoris : même résultat à chaque chargement (regroupement des doublons indépendant de l'ordre de Flipp, cache seulement si complet, échec jamais pris pour « 0 résultat », nouvel essai automatique).
- Compteurs : modules partagés `promos-view.ts`, `compare-view.ts`, `flyer-pages.ts` ; vérifié dans Chromium : Aubaines 480 = somme des 19 bannières = Duel ; Comparer « poulet » 125 × 5 identiques ; accueil 133 + 2 = 135 ; Metro festif 32 = somme des pages.
- Cause des totaux de circulaires faux : les pages comptaient les articles bruts (doublons FR/EN), le total les articles uniques. Pages sans offre de Flipp signalées.
- Preuves : lint 0/0, 328/328 tests, construction OK. Rien n'est encore sur `main`.

## 2026-12-07 15:35 — Audit §4 : bandeaux de l'accueil fidèles aux fiches, rabais au poids « le 100 g »
- Cause : « Vedettes » et « Records » lisaient la base, qui ne garde que la liste sommaire de Flipp (pas de prix membre, pas de « 3 pour », régulier d'une autre unité). Ils relisent maintenant la fiche détaillée des articles retenus (`src/lib/weekly-strips.ts`, 0,46 s à froid, 0,03 s ensuite).
- Rabais au poids : > 75 % = erreur d'unité ; régulier sans unité lu au kg, à la lb ou au 100 g ; « reg. 13.79/lb - 16.95/kg » = deux options. 16 rabais corrigés sur 5 494 fiches, aucun autre changé.
- Longs prix (« 4,44 $ (membre) / 4,99 $ ») : passent à la ligne au lieu d'être coupés dans les cartes des bandeaux.
- Preuves : lint 0/0, types OK, 393/393 tests, construction OK, captures clair et sombre à 320, 375, 390 et 1280 (0 prix coupé).

## 2026-12-07 19:30 — Audit §6.1 : une seule note /10 par offre
- Causes : la fiche et l'inspecteur recalculaient une 2e note (pénalité jusqu'à −30/100 quand une offre, parfois mal appariée, était moins chère ailleurs) ; plancher de 7,9 pour la page 1, inconnu du Comparer ; tri « par note » des Aubaines jamais appliqué avant un clic. Aussi : l'inspecteur et les favoris envoyaient `flyerItemId` (jamais lu) au lieu d'`itemId`.
- Correctifs : `offerScore10` (`offer-score.ts`), même demande et clé de cache `analytics:v4` partout (`analytics-request.ts`, la note de la carte est envoyée et reprise), `resolveOfferVerdict` (note, verdict, résumé), comparateur partagé `comparePromoDealsByScore`, page 1 gardée comme signal à part dans les Aubaines.
- Preuves : lint 0/0, types OK, 404/404 tests, construction OK ; Chromium : Aubaines → fiche 10/10, circulaire → inspecteur 10/10 (notes de 4,9 à 9,4), Aubaines triées dès l'ouverture (32 notes) ; 376 offres vues dans un circulaire et dans le Comparer : même note 376/376.

## 2026-12-08 00:00 — Audit §5.1 à 5.3 : comparer des produits de même nature
- Causes : familles trop larges (bac de crème glacée = barres, fromage en bloc = à la crème, œufs = œufs de caille), lots « A ou B » comparés à un seul produit, porc mêlé au bœuf, teneur en gras ignorée. Classement souvent fait sur la description plutôt que sur le titre.
- Correctifs : familles fines, titre d'abord, règle des lots, règle des sortes, garde « porc », règle du gras + puces et choix « Non précisé » (`product-matcher.ts`, `statcan-qc.ts`, `compare-view.ts`, `CompareView.tsx`, `search-taxonomy.ts`, `query-relevance.ts`, `analytics.ts`, `favorite-filters.ts`, `globals.css`).
- Balayage de toutes les paires (données réelles en local) : 60 639 → 51 544 paires ; les 12 125 retirées et 3 030 ajoutées relues par groupe ; 58 intrus avant, 0 après.
- Preuves : lint 0/0, types OK, 444/444 tests, construction OK ; Chromium : « bœuf haché » 10 cartes sans porc, gras sur 9/10, choix du gras 3+1+4+2 = 10 ; « poulet » 116 cartes sans porc ; fiche œufs Maxi : 7 offres, aucun intrus ; captures clair et sombre 320, 375, 390, 1280.
- Reste vu : en-tête trop large à 320 et 375 px (déjà là avant), quelques familles encore larges (tartinades, mélange à purée Betty Crocker) — §5.4.

## 2026-12-08 00:40 — Affichage : plus rien ne dépasse de l'écran
- Cause : en-tête de 378 px de contenu (mot « CirculaireQC » + 4 boutons) sur des écrans de 320 et 375 px ; mode Complet : 7 onglets écrits trop larges sous 1440 px ; rangée de boutons des cartes du Comparer trop large à 320 px.
- Correctifs : `AppShell.tsx` (mot caché sous 390 px, onglets inactifs en icône sous 1440 px en mode Complet), `CompareView.tsx` (rangée qui passe à la ligne sous 360 px), `globals.css` (encadrés ambre en sombre).
- Preuves : Chromium, largeur de page = largeur d'écran dans les 5 onglets à 320, 375, 1024 et 1280 px, et en mode Complet à 1024, 1280 et 1440 px ; captures vues en clair et en sombre ; lint 0/0, types OK, 444/444 tests.

## 2026-12-08 01:40 — Audit §6.2 : « Meilleur prix » au prix unitaire
- Cause : l'en-tête prenait le prix total le plus bas du format majoritaire ; le tri « Prix croissant » comparait des $/lb à des prix à la pièce ; la pastille « #1 Meilleur » suivait la 1re carte de n'importe quel tri.
- Correctif : `compare-sort.ts` (tri « Meilleur prix unitaire », offres au choix détectées, sections), `CompareView.tsx` (en-tête = 1re carte, intertitres, pastille), `SettingsModal.tsx` (libellé).
- Preuves : 19 tests nouveaux (vraies offres de la semaine) ; Chromium, 8 recherches de référence : en-tête = carte nº 1 pour 8/8 (beurre Metro 0,98 $/100 g, lait MarchesTAU 0,42 $/100 ml, Red Bull Walmart 0,85 $/100 ml, poulet 1,68 $/lb, poulet halal 1,95 $/lb) ; captures 320, 390, 1280 clair et sombre ; lint 0/0, types OK, 463/463 tests.

## 2026-12-08 00:41 — Audit §6.3 : badges et « moins cher chez » d'après la liste affichée
- Cause : le serveur calculait « Bas », médiane et « moins cher chez » sur un ensemble (historique, Statistique Canada, offres expirées, 30 offres) différent de la liste affichée (18 offres actives).
- Correctif : nouveau `listed-offers.ts` (statistiques, offre moins chère, phrase), `analytics.ts` (offres expirées retirées, offre citée renvoyée), `FlyerInspectorPanel.tsx`, `ProductModal.tsx`, `FavoritesView.tsx` ; `food-guard.ts` (vaisselle à vin) ; prix longs qui passent à la ligne dans les listes d'offres.
- Preuves : 14 tests nouveaux ; 115 fiches via l'API : 67 « moins cher chez », 0 cite une offre absente ; Chromium, 20 produits de l'inspecteur en clair et en sombre : 0 défaut ; lint 0/0, types OK, 477/477 tests.

## 2026-12-08 00:54 — Audit §7.5 et §7.1 : Halal du Planificateur et « halal » tapé
- Causes : en Mode Halal, une viande sans offre halal retombait sur la recherche normale (bœuf haché Mayrand) ; le lait et les œufs ne changent pas (halal par nature) mais rien ne le disait ; changer le mode ne relançait pas le calcul. Flipp ne cherche « halal » que dans le nom (bœuf haché Adonis badgé sans le mot).
- Correctif : `planner-engine.ts` (portée certifiée / par nature, mention), `api/planner`, `ai-tools.ts`, `PlannerView.tsx` (mention, recalcul), `query-relevance.ts` + `api/search` (halal = filtre) ; `globals.css` (encadré « En saison » en sombre).
- Preuves : 8 tests nouveaux ; Chromium à 1280 clair et 390 sombre : lait + œufs + bœuf haché, Mode Halal activé → bœuf haché Adonis halal au lieu de Mayrand, 3 lignes sur 3 avec 🌙 ; « bœuf haché halal » → bœuf haché Adonis ; lint 0/0, types OK, 486/486 tests.

## 2026-12-08 01:00 — Audit §7.4 : pertinence et couverture de la recherche
- Causes : Flipp ne renvoie les laits Natrel / PurFiltre qu'avec « milk » ; lot « lait … ou au chocolat » classé « autre » ; œuf mystère EB Games pris pour des œufs ; « filtré » déclenchait l'étiquette café « Moulu ».
- Correctif : `query-relevance.ts` (recherches complémentaires par produit), `api/search`, `product-matcher.ts` (lots de lait), `food-guard.ts` (œufs-jouets, EB Games), `search-taxonomy.ts` (étiquettes de café).
- Preuves : 7 tests nouveaux ; Chromium 1280 clair et 375 sombre : « œufs » 0 jouet, nº 1 = vrais œufs ; « lait » 12 offres (4 Natrel, 3 PurFiltre) ; menus de bannières = cartes affichées pour 6 recherches ; en-tête = carte nº 1 pour 8/8 ; lint 0/0, types OK, 493/493 tests.

## 2026-12-08 01:02 — Audit §7.6 : « Précision stricte » gardée
- Cause : l'état démarrait toujours à ON.
- Correctif : nouveau `compare-prefs.ts` (lecture / écriture sur l'appareil), `CompareView.tsx`.
- Preuves : 3 tests nouveaux ; Chromium : OFF (22 offres) → rechargement → toujours OFF (22 offres) → ON → rechargement → ON (12 offres, -10) ; lint 0/0, types OK, 496/496 tests.

## 2026-12-08 01:09 — Audit §9.4 : offres expirées dans la liste
- Cause : l'ajout ne vérifiait pas la date de fin ; `computeListMetrics` additionnait tout.
- Correctif : `shopping-helpers.ts` (`isExpiredListItem`, `expiredCount`, expirés exclus des totaux), `AppShell.tsx` (confirmation), `ShoppingListView.tsx` (sous-totaux, note rouge, « Hors total », optimiseur, « 1 preuve » au singulier), `ai-tools.ts` (`confirmExpired`), `globals.css` (ligne expirée lisible en sombre).
- Preuves : 4 tests nouveaux ; Chromium 1280 clair et 375 sombre : refus → rien ajouté ; accord → ajouté ; total 4,44 $ (beurre seul), piles Duracell 21,59 $ « Hors total », note « 1 article … pas compté » ; lint 0, types OK, 500/500.

## 2026-12-08 01:12 — Recherche par mots entiers (hors rapport)
- Cause : `isStrictlyRelevantToQuery` (`search-taxonomy.ts`) cherchait le mot n'importe où dans le nom (« eau » dans « couteaux »).
- Correctif : le mot doit commencer un mot du nom ; « Mc » + mot accepté.
- Preuves : 3 tests nouveaux ; 35 recherches réelles comparées avant / après : seuls couteaux, fauteuil, escabeau, traîneau, rouleaux, cadeaux, carrousel, menthes (« thé ») et Anthon Berg (« thon ») disparaissent ; Chromium « eau » 60 offres, 0 intrus ; 503/503.

## 2026-12-08 01:19 — PERF-1 : onglets gardés en mémoire
- Cause : `AppShell.tsx` détruisait la vue à chaque changement d'onglet (`{activeTab === … && <Vue/>}`).
- Correctif : `TabPanel` (`<Activity>` + garde d'erreur par onglet) pour Aubaines, Comparer, Planificateur, Ma liste, Favoris, Budget ; défilement mémorisé par onglet ; `use-resettable-state.ts` (réglages par défaut toujours appliqués) ; FavoritesView suit le favori ciblé.
- Preuves : Chromium 1280 clair et 375 sombre : retour aux Aubaines 0 squelette, filtre « poulet » et défilement (810 / 1500 px) conservés ; Comparer garde « beurre » (12 offres) ; 1re visite d'un onglet en haut de page ; tour des onglets ×2 sans erreur ; anciens parcours (§9.4, §7.6, §7.5, §6.2, §6.3) OK ; 503/503.

## 2026-12-08 01:30 — PERF-3 : données gardées sur l'appareil
- Cause : `client-cache.ts` = mémoire seulement, vidée à chaque rechargement.
- Correctif : `client-cache.ts` (IndexedDB, `getStaleClientCache`, `hydrateClientCacheWithin`), `AppShell.tsx` (relecture avant les onglets, liste des circulaires périmée affichée pendant la mise à jour), PromosView, CompareView, RecordsStrip, TopDealsStrip, FavoritesView (dernier résultat connu affiché).
- Preuves : 4 tests nouveaux ; Chromium (service worker bloqué, `/api/promos` et `/api/flyers` ralentis à 10 s au rechargement) : Aubaines affichées en 0,8 s sans squelette, à 1280 clair et 375 sombre ; données fraîches → 0 appel réseau ; horloge +20 min → affichage immédiat puis 1 appel de mise à jour ; anciens parcours OK ; 507/507.

## 2026-12-08 01:36 — PERF-2 : service worker
- Cause : `public/sw.js` ignorait les images Flipp (le CDN des images de produits n'envoie aucune consigne de cache) et redemandait chaque API au réseau ; hors ligne, une adresse avec « ?tab=… » échouait.
- Correctif : `public/sw.js` (`classifyRequest`, cache d'images borné, API servie si < 60 s, repli hors ligne sur la page gardée).
- Preuves : 3 tests nouveaux (règles évaluées dans un bac à sable) ; Chromium 1280 clair et 375 sombre : 11-12 images gardées, 2e appel d'API en 4 ms depuis le cache, rechargement HORS LIGNE du Comparer : 12 offres et toutes les images affichées ; 510/510.

## 2026-12-08 01:40 — PERF-4 : Aubaines à froid
- Mesure : rapport à froid 4,9 s sur le serveur local (1,3 Mo, 143 Ko compressés), puis 0,03 s.
- Correctif : `promos-prefetch.ts` (demande partagée, préchargement), `PromosView.tsx`, `AppShell.tsx` (préchargement au repos).
- Preuves : 4 tests nouveaux ; serveur redémarré + navigateur neuf : Aubaines touchées 7 s après l'accueil → affichées en 1,0 s sans squelette (1 seul appel) ; touchées après 1,5 s → 2,9 s de squelette (1 seul appel partagé) ; 514/514.

## 2026-12-08 01:45 — §8.3 : dates Costco
- Cause : `costco.ts` inventait la fin du circulaire (publication + 7 j) et gardait la date « EXPIRES ON » de chaque article, parfois avant la publication (dates inversées) ou d'une autre année.
- Correctif : `parseCostcoTitlePeriod`, `reconcileCostcoItemDates` dans `costco.ts`.
- Preuves : 3 tests nouveaux ; vraies données : Black Friday 30 nov. → 6 déc. (titre) avec 336 articles tous dans la période (avant : fins au 20 déc., 3 janv., 2023-08-13…) ; balayage de 40 recherches (3 072 offres) : 0 date inversée (avant : 8) ; 517/517.

## 2026-12-08 01:51 — §9.1 et §9.2 : Radar et cible des favoris
- Cause 9.1 : Bas/Haut du Radar venaient d'un autre ensemble que les offres listées (ex. Haut 6,99 $ alors que la plus chère listée était 4,99 $).
- Cause 9.2 : trois règles de cible selon l'endroit (prix, prix × 0,95, aucune).
- Correctif : `listedPriceRange`, `gaugePercentInRange` (listed-offers.ts) ; `defaultFavoriteTarget` (item-actions.ts) branché aux 6 points d'ajout.
- Preuves : 8 tests nouveaux (dont un balayage du code qui interdit « * 0.95 ») ; navigateur : Bas/Haut = min/max des offres listées pour bleuets, framboises, lait, beurre, souvlaki ; 525/525.

## 2026-12-08 05:02 — §9.3 : appariement et signaux des favoris
- Causes : correspondance par simple mot (« framboise » dans « Bûche pistache framboise ») ; « Fais le plein ! » décidé par la note seule, sans regarder la cible ; aucun état « en recherche » (les lignes sans réponse tombaient dans « Hors circulaire ») ; jauge de ligne à valeurs fixes (14/18/46/78).
- Correctif : `isOnlyMentionedIn` (alert-matching.ts) ; nouveau `favorite-signal.ts` ; FavoritesView (état « Recherche… », filtre « Cible atteinte », jauge sur les offres listées) ; messages d'ajout/retrait (AppShell).
- Représentant : déjà déterministe (tri prix → note → numéro) ; prouvé par un test (ordre inversé = même gagnant) et dans le navigateur (retrait d'un autre favori : Sheng Tai 1,68 $/lb reste en tête).
- Preuves : 18 tests nouveaux ; balayage de 50 recherches réelles (146/2 623 écartées, relues) ; navigateur 1280 px : framboises 13 offres sans bûche ni eau ni thé, « Bon rabais » au-dessus de la cible 1,88 $, « Recherche… » pendant 5 s de latence, pas de « (0) ».

## 2026-12-08 05:19 — §9.5 interface et §5.4 rayons, doublons
- §9.5 : bouton de sortie du Mode Complet (AppShell), « Plan du site » au pied de page, texte de l'optimiseur juste (`tripOptimizerProofText`). Écran partagé : non reproduit, preuve dans DECISIONS.
- §5.4 : `classifyAisle` (pricing.ts) ; `buildSelectableBanners` (dedupe.ts) ; `promoChainKey` (promos-engine.ts) ; garde non alimentaire (food-guard.ts) ; suffixe de prix nettoyé et `cleanFlyerBrand` (flyer-title.ts).
- Preuves : 570/570 ; balayage des rayons 168/2 784 relus ; navigateur 1024/1280/1440 : bouton de sortie visible sans débordement, message, 7 liens au pied, 1 seule Club Entrepôt sur 94 bannières, aucun doublon, pas de figurines dans les Aubaines.

## 2026-12-08 05:32 — PERF-5, 7, 8, 9 et prix « CH. » à la livre
- PERF-5 : `singleFlight` + `cacheHeadersFor` sur /api/records et /api/deals (test qui balaie les 5 routes publiques).
- PERF-7 : next/dynamic dans AppShell (6 composants), préchargement au repos, `useLatched` ; 412 → 334 Ko gzip au démarrage.
- PERF-8 : `useProgressiveList` (lib/progressive-list.ts) dans PromosView ; loading="lazy" sur 32 images.
- PERF-9 : `familySyncIntervalMs`, `profileChangedSince` (profile-sync.ts), paramètre `since` de /api/profile.
- Preuves : 584/584 ; navigateur 1280 et 375 sombre : réglages, portefeuille, scanneur, lecteur, fiche produit s'ouvrent ; catalogue 63 cartes au départ puis 303 en défilant, compteur « 477 offres » ; profil inchangé = 90 octets.

## 2026-12-08 05:39 — Hors rapport : Club Entrepôt, rabais « jusqu'à », familles
- Club Entrepôt : ouvert dans le navigateur, 18 pages ; logo refusé (United Seafood) → initiales (FlyerGrid, `failedLogos`).
- `upToCeiling` et `FLIPP_ONLY_MAX_PCT` (offer-pricing.ts) : 9/5 494 rabais changent, relus.
- product-matcher.ts : exclusions « purée », « goût de beurre », Miracle Whip → condiments ; 2/5 494 familles changent.
- Preuves : 591/591, lint 0, types OK.

## 2026-12-08 05:53 — Batterie §13, relecture, captures
- Batterie §13 : 14/14 (scripts dans le bloc-notes de séance : battery/api.mjs, pages.mts, run-ui.sh).
- Relecture deuxième IA : detectMultiBuy (prix unitaire + histoire « N pour X $ »), parsePositiveAmount (« 1,299.99 »), no-store sur /api/profile. Test : audit-2026-12-review-fixes.
- Captures 56 (clair/sombre × 320/375/390/1280) : PromosView (barre période à 320, en-têtes Vedettes à 1280), FavoritesView (barre période à 320).
- Preuves : 595/595, lint 0, types OK, construction OK.
- 2026-12-08 06:00 : mode sombre, beige #F4F1EA (pastilles) ajouté au tableau des couleurs sombres ; test audit-2026-12-dark-beige ; 596/596.
- 2026-12-08 06:05 : Favoris, ligne de produit : prix long qui passe à la ligne (FavoritesView) ; mesuré à 4 tailles.
- 2026-12-08 06:20 : prix membre longs qui passent à la ligne (PromosView, FavoritesView, CompareView) ; balayage 76 prix, 0 chevauchement, 0 coupé.
- 2026-12-08 10:09 : mise en ligne (main 27156f1) ; vérification en lecture seule du site en ligne : 0 erreur, Aubaines 2,4–2,8 s sur appareil neuf, réseau Vercel « HIT ».

## 2026-12-09 16:17 — Jauge « Position du prix » normalisée & unité au poids uniforme ($/100g ↔ $/lb)
- Causes : (1) `listedPriceRange` dans `FavoritesView` comparait les prix bruts sur des formats mélangés (sac 1,36 kg à 2,88 $ vs 1,88 $/lb → point jaune à 47 % au lieu de vert à 4 %) ; (2) `parseNormalizedUnit` mettait `$/lb` dans `displayBadge` pour les articles vendus `/lb` et `$/100g` pour les formats pesés, rendant les comparaisons incohérentes entre magasins.
- Correctifs : `listedComparableRange` (`listed-offers.ts`), `formatUnitBadge` / `formatSecondaryUnitBadge` / `convertWeightBadgeText` / `adaptWeightTextInSentence` (`pricing.ts`), `appearance.weightUnit` (`appearance.ts`), `WeightUnitToggle.tsx`, et branchement complet sur les 15 composants + `globals.css` (`hover:text-[#181C1A]` sombre, `qc-keep-light` sur les points de jauge).
- Relecture critique par une 2e IA : 5 cas limites corrigés avant envoi (`%/lb` bloqué sur les liquides dans `FlyerInspectorPanel`, phrases de verdict mixtes unifiées dans `summaryForShownOffers`, faux positif 1 kg / 100 g retiré, seuil formats différents abaissé à 3 % pour la réduflation 400 g vs 454 g, repli `mode: "price"` isolé des `/lb`, textes serveur Aubaines/Planificateur adaptés).
- Preuves : 620/620 tests (2 passes consécutives, 24 nouveaux tests TDD), `npm run lint` 0 erreur/0 avertissement, `tsc --noEmit` OK, `npm run build` OK, Playwright sur Chromium (×2), Firefox et WebKit (0 erreur console/page), 12 captures inspectées (clair + sombre × 320, 375×812, 390×844, 1280 px, 0 px de débordement horizontal, jauge à 4 % vert).

## 2026-12-09 21:45 — Options A, B, C et D : historique complet des prix & agent serveur maison
- Option A : `CIRCULAIREQC_URL` activé dans les variables GitHub Actions ; `sync-flyers.ts`, `/api/sync-flyers/route.ts` et `.github/workflows/sync-flyers.yml` améliorés (4 passages/sem., jusqu'à 24 circulaires distincts par enseigne, enrichissement des formats/prix réguliers, Bearer optionnel `SYNC_FLYERS_SECRET`).
- Options B & C : nouveau moteur pur `src/lib/price-history.ts` branché dans `analytics.ts`, `/api/search/route.ts`, `PriceChart.tsx`, `ProductModal.tsx`, `FavoritesView.tsx` et `CompareView.tsx` — courbes et statistiques normalisées `$/100g ↔ $/lb` et `$/100ml`, chronologie garantie (prix actuel toujours dernier), pastilles de verdict historique (`🏆 Plus bas`, `📉 Déjà vu à …`, `⚠️ Prix régulier en rayon`).
- Option D : `src/lib/regular-prices.ts`, routes authentifiées niveau 3 `GET/POST /api/regular-prices` et `GET /api/regular-prices/targets`, stockage sans migration (`flyer_id = 0`, isolé de tous les compteurs et aubaines SQLite & Supabase), carte d'état dans `SettingsModal.tsx`, agent autonome `tools/home-server/regular-price-agent.mjs` (zéro dépendance, pause polie, zéro contournement CAPTCHA) + installeur macOS `LaunchAgent` `tools/home-server/install-macos.sh`.
- Relecture critique par une 2e IA + correctifs hors demande : isolation `flyer_id > 0` ajoutée aux compteurs de résumé et de seeding par code postal, upsert pour enrichissements/mises à jour intra-semaine, filtre strict `< currentWeekKey` (exclut `W+1`), formatage liquides `$/100ml`, durcissement validation (booléens, dates futures, XML `install-macos.sh`, HTTPS obligatoire), garde-fou anti-promo JSON-LD, contraste mode sombre (`globals.css` : `#0D3D30`, `#B83B19`, `#EFF7E8`, `#2F6A1E`, `bg-white/80` + courbes SVG thématisées) et correction du débordement 320 px dans `ProductModal`.
- Preuves : 637/637 tests (2 passes consécutives), `npm run lint` 0 erreur, `tsc --noEmit` OK, `npm run build` OK, test réel local API + agent serveur maison (401 sans clé, 200 avec clé, enregistrement + compteur live), Playwright sur Chromium (×2), Firefox et WebKit, 14 captures inspectées (clair + sombre × 320, 375×812, 390×844, 1280 px, 0 px de débordement).

## 2026-12-10 01:20 — Sélecteur de design dans Réglages : Éditorial QC, Verre Liquide (B) & Marché Frais (G)
- Ajout du choix `designStyle` (`"editorial" | "liquid_glass" | "fresh_market"`) dans `src/lib/appearance.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `src/components/AppShell.tsx`, `src/components/FlyerGrid.tsx`, `src/components/PromosView.tsx` et `src/components/SettingsModal.tsx` (stocké automatiquement dans `localStorage` et `extras_json.appearance` sans migration de base de données).
- **Verre Liquide (B)** : barre latérale gauche translucide flottante (`qc-liquid-glass`, `@layer components` + `prefers-reduced-transparency`), barre mobile flottante en pilule respectant la zone sûre iPhone (`env(safe-area-inset-bottom)`), cartes solides 22 px, bleu Apple (`#0066CC` clair / `#0B66C3` et `#5CB0FF` sombre), pastille cliquable vers Ma liste et tiroir droit réservé à `>= 1440 px`.
- **Marché Frais (G)** : en-tête lumineux avec pilules de navigation, grande barre de recherche en pilule + ruban de rayons visuels (`qc-no-scrollbar`) qui ouvre directement `PromosView` sur le rayon choisi (réinitialisation dérivée compatible React 19), vert basilic (`#147546` / `#4AD88D`) et corail doux (`#BD3827` / `#F68574`).
- Relecture critique par une 2e IA + inspections visuelles : 9 points corrigés avant envoi (barre de navigation sombre Marché Frais `bg-[#F4F1EA]` sans `/80`, garde d'hydratation anti-flash F5, réinitialisation des encres d'accent dans `.qc-keep-light` pour les preuves Imbattable en mode sombre, zone sûre iPhone, `@layer components`, contrastes WCAG AA >= 4,5:1 vérifiés sur 26 paires dans `design-styles.test.ts`, libellés adaptatifs de surface « Clair Apple » / « Blanc marché », `aria-current`, et suppression de la barre de défilement sous les rayons mobile).
- Preuves : `npm run lint` (0 erreur / 0 avertissement), `npx tsc --noEmit` OK, `npm test` × 2 passes consécutives (641/641 tests, 0 échec), `npm run build` OK après `rm -rf .next`, parcours complet vérifié dans Google Chrome réel (bascule des 3 designs, persistance F5, clic rayon → Aubaines, clic pastille liste, fond sombre vérifié par style calculé) + 13 captures clair/sombre inspectées à 320, 375×812, 390×844 et 1280 px (0 erreur console, 0 px de débordement horizontal).


## 2026-12-18 — Liste d'idées A + B + F (choix du propriétaire : A B E F)
- A : plafond de la mise à jour auto 24 → 30 circulaires par région (≈ 8 s par région, sous la limite de 55 s). Simulation sur la vraie liste du 18 déc. (50 bannières) : Maxi, Super C, IGA, Metro, Provigo, Walmart, Adonis, Costco, Jean Coutu, Pharmaprix passent en premier.
- A : `selectFlyersForHistorySync` trie par importance de bannière (`getBannerRank` sur le nom officiel) avant la date ; Familiprix et ses bannières sœurs = une seule place (`merchantChainKey`, partagé avec `promoChainKey`). Avant : tri par numéro, plafond de 24 toujours atteint, IGA, Costco et Pharmaprix absents de la mise à jour auto.
- B : `snapshot-merchants.ts` ; les prix sont enregistrés et relus sous le nom officiel du magasin (Supabase et SQLite) ; filtre des magasins favoris et compteurs par nom officiel ; Halal en direct des Records aussi. Aucune ligne de la base modifiée.
- F : Next 16.5.3, React 19.3.1, Tailwind 4.3.5, supabase-js 2.120.1, lucide 1.94.0, minimatch (faille faible) corrigé. zxing-wasm reste à 3.1.8 exact : `public/wasm/zxing_reader.wasm` doit être le même fichier que la bibliothèque (le test du lecteur de code-barres échoue sinon).
- Preuves : 766/766 tests, lint 0, types OK, construction OK, captures clair/sombre à 320, 375, 390, 1280 px (0 débordement, 0 erreur), relecture 2e IA (4 points mineurs corrigés).


## 2026-12-28 — Style Vitrine, étapes 1 et 2 (branche `claude/project-thread-x37cz9`, rien en ligne)
- Étape 1 : style `vitrine` par défaut (`designRev` : chaque ancien profil passe une seule fois à Vitrine, puis son choix est respecté), `vitrine.css`, menu à gauche et barre flottante. Tests `design-styles` et `appearance` adaptés au nouveau style par défaut (aucun retiré).
- Étape 2 : écrans dans `src/components/vitrine/` et `vitrine-pages.css`. La logique est sortie des anciens composants vers des hooks partagés (`useFlyerBanners`, `useWeeklyStrips`, `usePromosModel`, `useProductSheet`, `useQuickLook`) : les quatre styles font les mêmes calculs.
- Bogues d'avant corrigés : « Enregistrer l'alerte » retirait un produit déjà suivi ; l'étoile pouvait ajouter un doublon ; l'attente sans fin quand l'analyse d'un prix échoue ; « Circulaire régulier » → « régulière ».
- Preuves : 817/817 tests, types, lint et construction OK ; parcours cliqué de 14 étapes ; style Éditorial comparé avant/après sur 7 pages (ordi clair, téléphone sombre) : seuls deux textes corrigés changent ; code de départ 350,5 ko (349,4 avant), styles 29,4 ko (19,1 avant), aucune police préchargée (2 avant).

## 2026-12-28 10:15 — Style Vitrine, étape 3 sur 5 : Lecteur, Comparer, Planificateur, Recherche
- Calculs sortis des écrans et partagés par les quatre styles : `useFlyerReader`, `useCompareModel`, `compare-columns.ts`, `planner-trips.ts`, `site-search.ts`. Page « Recherche » nouvelle (`?tab=recherche`, touche « / » ou Ctrl+K), propre à Vitrine.
- Bogues trouvés en chemin et corrigés : colorant à café, boisson protéinée et champignons « café » comptés comme du café ; un circulaire qui ne charge pas n'avait pas de bouton pour réessayer ; fermer une circulaire ouverte depuis Aubaines ramenait à l'accueil ; le message du Planificateur comptait des articles déjà dans la liste.
- Piège : une classe `.vt-*` définie dans deux feuilles grisait les pages après l'ouverture du lecteur. Un test l'interdit maintenant (`vitrine.test.ts`).
- Preuves : lint 0/0, types OK, 870/870 tests, construction OK ; parcours cliqués dans Chromium à 1280 (clair) et 390 (sombre) : Comparer 23, Planificateur 15, Recherche 19 ; captures 320, 375, 390, 768 et 1280 ; anciens styles comparés image par image (seul écart voulu : le pied de page et le favori « Café »).

## 2026-12-28 11:30 — Style Vitrine, étape 4 sur 5 : Ma liste, En magasin, Imbattable, Budget, Cartes, Favoris
- Calculs partagés avec les anciens styles : `useFavoriteWatch`, `favorite-watch.ts`, `useReferenceImage` ; un écran à la fois avec le bouton Retour (`back-layers.ts`).
- Bogues d'avant corrigés : café froid ($/100 ml) classé devant le café moulu ($/100 g) dans un favori ; ajouter un favori remettait tous les autres en recherche ; la caméra des cartes ne faisait rien dans Safari ; le message « Déplacé vers… » n'apparaissait jamais ; « beurre 3,99 » sans signe de dollar n'était pas compris.
- Bogue de la branche corrigé : le bouton « preuve » des offres portait la classe de l'écran Imbattable et s'affichait dans un coin. Un test interdit maintenant de donner la classe d'un écran entier à un bouton.
- Preuves : 907/907 tests, lint 0, types OK, construction OK ; parcours cliqués dans Chromium : liste 24, budget 6, cartes 19, favoris 28, Retour 7, fiche produit 14, de 320 à 1280 px, en clair et en sombre ; anciens styles comparés image par image (écarts voulus : pied de page, « régulière », favori « Café »). Code de départ 293,8 ko (349,4 avant).

## 2026-12-28 14:31 — Refonte Vitrine en pause
- Le propriétaire n'aime pas l'aperçu : design actuel gardé, travail rangé sur la branche, rien en ligne.
- Rangé en dernier : page Aide (vérifiée dans Chromium de 320 à 1280 px) et logique partagée du choix de photo (non essayée dans un navigateur).
- 924/924 tests, lint 0, construction OK.
