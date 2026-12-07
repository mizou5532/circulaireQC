# Décisions : CirculaireQC

Une ligne par décision, la plus récente en bas : `- AAAA-MM-JJ — décision — pourquoi`.
Ne jamais effacer une ligne : si une décision change, ajoute une nouvelle ligne qui la remplace.

- 2026-12-07 — Kit IA installé (v1.0.1) — mêmes règles et mêmes goûts dans tous mes projets.
- 2026-12-07 — Les décisions d'avant le kit restent valables : voir `PASSATION.md` (archive gelée) et `ROADMAP_V3.md` — pour ne pas les perdre.
- 2026-12-07 — Nouvelle façon de travailler (kit IA) : tout dans `main`, publication de chaque étape prête sans demander, bilan en 6 titres — choix du propriétaire au questionnaire du 7 déc.
- 2026-12-07 — `PASSATION.md` gelé ; l'état va dans `ETAT.md`, la suite du journal dans `docs/JOURNAL.md` — un seul endroit à jour, plus rapide à lire.
- 2026-12-07 — Scanner code-barres multi-moteurs (ZXing-C++ WebAssembly auto-hébergé dans `public/wasm/zxing_reader.wasm` + décodeur 1D pur TypeScript + secours photo natif) — `window.BarcodeDetector` n'existe pas sur iPhone (iOS Safari/PWA) ni Firefox ; auto-héberger le moteur évite toute dépendance externe et fonctionne hors ligne en magasin.
- 2026-12-07 — Vérification promo par niveau de correspondance (exact / autre variété / équivalent) + affichage du produit même sans prix — évite de confondre deux promos d'une même marque en rayon (ex. Filets Flamingo 10,88 $ vs Languettes 6,88 $) et permet d'ajouter ou suivre un article même hors circulaire.
