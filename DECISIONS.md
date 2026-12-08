# Décisions : CirculaireQC

Une ligne par décision, la plus récente en bas : `- AAAA-MM-JJ — décision — pourquoi`.
Ne jamais effacer une ligne : si une décision change, ajoute une nouvelle ligne qui la remplace.

- 2026-12-07 — Kit IA installé (v1.0.1) — mêmes règles et mêmes goûts dans tous mes projets.
- 2026-12-07 — Les décisions d'avant le kit restent valables : voir `PASSATION.md` (archive gelée) et `ROADMAP_V3.md` — pour ne pas les perdre.
- 2026-12-07 — Nouvelle façon de travailler (kit IA) : tout dans `main`, publication de chaque étape prête sans demander, bilan en 6 titres — choix du propriétaire au questionnaire du 7 déc.
- 2026-12-07 — `PASSATION.md` gelé ; l'état va dans `ETAT.md`, la suite du journal dans `docs/JOURNAL.md` — un seul endroit à jour, plus rapide à lire.
- 2026-12-07 — Scanner code-barres multi-moteurs (ZXing-C++ WebAssembly auto-hébergé dans `public/wasm/zxing_reader.wasm` + décodeur 1D pur TypeScript + secours photo natif) — `window.BarcodeDetector` n'existe pas sur iPhone (iOS Safari/PWA) ni Firefox ; auto-héberger le moteur évite toute dépendance externe et fonctionne hors ligne en magasin.
- 2026-12-07 — Vérification promo par niveau de correspondance (exact / autre variété / équivalent) + affichage du produit même sans prix — évite de confondre deux promos d'une même marque en rayon (ex. Filets Flamingo 10,88 $ vs Languettes 6,88 $) et permet d'ajouter ou suivre un article même hors circulaire.
- 2026-12-07 — Correctifs de l'audit du 7 déc. poussés sur la branche `claude/affectionate-cori-bfrtgf`, pas sur `main` — consigne de la séance dans le nuage : on ne pousse que sur cette branche ; la mise en ligne attend ton accord.
- 2026-12-07 — Aubaines : seulement les offres en direct des circulaires, jamais l'historique ; réponse gardée en cache (serveur et CDN) seulement si elle est complète — même résultat à chaque chargement (§3.1).
- 2026-12-07 — Un échec de chargement n'est jamais gardé comme « 0 résultat » ; un résultat incomplet est dit et réessayé — §3.1 et PERF-6.
- 2026-12-07 — Historique des prix : seulement les relevés d'avant minuit (heure de Montréal) — une même journée donne toujours la même moyenne et le même « meilleur prix ».
- 2026-12-07 — Compteurs vérifiables par addition : « Toutes (N) » des Aubaines = nombre d'aubaines ; pastilles de l'accueil = nombre de circulaires de la vue ; pastilles du Comparer sans les offres expirées (Tous = En cours + Semaine prochaine) — §3.2.
- 2026-12-07 — « Points & éclair » inclut les prix membres (la vue était toujours vide) ; texte « 30 à 60+ aubaines » remplacé par « jusqu'à 65 par enseigne » — §3.3.
- 2026-12-07 — Halal = seulement les produits marqués halal, badge 🌙 sur les cartes des Aubaines ; « Sans pièges » retire prix membre, multi-achat et prix à vérifier — §7.2, §7.3.
- 2026-12-07 — Costco : un rabais instantané n'est plus jamais affiché comme prix (« -5,00 $ ») ; 2 vérifications du test Costco changées en « Voir circulaire » + « Rabais de 5,00 $ à la caisse » — §4.1 (l'ancien test validait le faux prix négatif).
- 2026-12-07 — Recherche : Flipp ne renvoie que 150 offres par mot ; on l'écrit à l'écran quand c'est coupé — aller au-delà demanderait un index local des circulaires (choix d'architecture à te soumettre).
- 2026-12-07 — Circulaire : une page où Flipp n'a repéré aucune offre est signalée (« Sans offre repérée »), on n'invente pas d'articles — §8.1.
- 2026-12-07 — Bandeaux « Vedettes » et « Records » : on relit la fiche détaillée de Flipp des articles retenus (2 × le nombre affiché) avant de trier — la base ne garde que la liste sommaire (sans prix membre ni « 3 pour »), donc ces bandeaux montraient des prix et des rabais faux (§4.2, §4.3, §4.4, §4.6).
- 2026-12-07 — Prix au poids : un rabais de plus de 75 % est une erreur d'unité ; un régulier sans unité est lu au kg, à la lb ou au 100 g (la lecture la plus prudente), sinon pas de régulier — §4.3 étendu aux prix « le 100 g ».
- 2026-12-07 — Historique des prix déjà enregistré : pas remplacé par la fiche détaillée sans ton accord (ce serait changer des données enregistrées) — décision à prendre.
- 2026-12-07 — Formats écrits seulement sur l'image du circulaire : les lire demanderait de la lecture d'image (OCR ou IA de vision), un choix d'architecture en attente de ton accord — §4.6.
- 2026-12-07 — Une seule note /10 par offre : la fiche, l'inspecteur, les favoris, les Aubaines, le Comparer et l'aperçu rapide reprennent la note de la carte ; une offre moins chère ailleurs est dite en mots, elle ne baisse plus la note — §6.1 (avant : jusqu'à −3 points dans la fiche, ex. poitrines Maxi 7,9 → 2,6).
- 2026-12-07 — La page 1 ne donne plus de note plancher (7,9) : la note ne dépend que de l'offre ; la page 1 reste un signal à part dans les Aubaines (« ⭐ Vedette Page 1 » et sélection des vedettes) — le Comparer ne connaît pas la page (263 offres sur 5 368 avaient deux notes). Autre option, si préférée : garder le plancher et lire la page de chaque offre dans le Comparer (plus lent).
- 2026-12-07 — 5 anciens tests remplacés (V3.5 « [P0-6] Note unifiée » × 4, V3.6.1 « retest 6 ») : ils imposaient la 2e note de la fiche (bonus et pénalités selon les autres magasins) que le rapport rejette ; remplacés par des tests de la règle « une seule note » (dont 20 offres par la vraie route) — §6.1.
