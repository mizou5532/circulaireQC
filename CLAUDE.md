# Instructions pour les agents IA — CirculaireQC

Avant toute action dans ce dépôt :
1. **Lis obligatoirement `PASSATION.md`** ET **`ROADMAP_V3.md`** à la racine du projet pour connaître l'architecture, ce qui est déjà en ligne, le cahier des charges détaillé V3 (`#1` à `#11`) et les pièges connus.
2. Respecte les conventions décrites dans `PASSATION.md` et `ROADMAP_V3.md` (français québécois, design éditorial `#F7F5F0` / `#114B3C` / `#D94E28`, double persistance Supabase `extras_json` + fallback SQLite, logos vectoriels HD dans `public/icons/logos/`, portail plein écran `createPortal`, tests obligatoires).
3. **À la fin de chaque tâche ou avant tout commit**, vérifie `npm run lint && npm run build` + tests, puis mets à jour `PASSATION.md` (statut des tâches, nouveaux fichiers/routes, pièges découverts et nouvelle entrée datée dans le *Journal des sessions*).
