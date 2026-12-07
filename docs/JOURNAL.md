# Journal : CirculaireQC

On ajoute en bas. On ne relit jamais ce fichier en entier : on cherche un mot précis ou on lit la fin.
Une entrée : `## AAAA-MM-JJ HH:MM — titre`, puis 2 à 5 lignes.

## 2026-12-07 01:00 — V4.4 : Correctif complet du scanner code-barres (iPhone + universel) & vérification promo en rayon
- Cause trouvée : l'ancien scanner s'arrêtait sans rien dire dès que `window.BarcodeDetector` manquait (tous les iPhone et Firefox), et `<video>` caché avant `play()` pouvait geler la caméra iOS.
- Refonte complète : moteur 3 niveaux (`zxing-wasm` auto-hébergé dans `public/wasm/zxing_reader.wasm` + décodeur 1D pur TypeScript + `BarcodeDetector` quand présent), caméra HD avec lampe/zoom/lentille, secours « Prendre une photo » et « Image », cascade multi-bases (Open Food Facts Canada/World, Open Products/Beauty Facts, UPCitemdb), verdict promo clair (exact / autre variété à ne pas confondre / équivalent / pas en promo), affichage du produit même sans prix avec `+ Ma liste (sans prix)`, croisement en direct avec `Ma liste`, et Service Worker `v4.4.0` qui précâche le moteur hors ligne.
- Preuves : `npm run lint` (0/0), `npm test` (274/274 dont 16 nouveaux tests V4.4), `npm run build` OK, 18/18 tests Playwright E2E (iPhone 390×844 sans `BarcodeDetector` avec flux caméra réel, secours sans WASM, photos floues/reflets/inversées, sans prix, alerte mauvaise variante liste, bureau) + captures clair/sombre à 320, 375×812, 390×844 et 1280 px.
