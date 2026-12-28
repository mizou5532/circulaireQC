---
projet: CirculaireQC
statut: en pause
avancement: 80
derniere_etape: Refonte Vitrine mise en pause par le propriétaire (il n'aime pas le résultat) ; gardée sur la branche claude/project-thread-x37cz9 seulement
prochaine_etape: Attendre que le propriétaire reprenne ; lui demander d'abord ce qui ne va pas, avant tout code
mis_a_jour: 2026-12-28 14:31
par: Claude Code (nuage)
liens:
  - Site: https://circulaire-qc.vercel.app/
---

## En cours
- Refonte Vitrine EN PAUSE : demande de fusion no 3 (brouillon), à ne pas fusionner. `main` et le site en ligne n'ont pas bougé.
- État gardé : étapes 1 à 4, Réglages, Scanner et Aide faits ; le choix de photo a sa logique partagée, pas encore son écran Vitrine ; audit complet non fait.

## Où en est le projet
- En ligne sur Vercel (`main`) : V4.4 + audit 7 déc. + Options A–D + **Sélecteur de design dans Réglages** permettant de passer en un clic entre **Éditorial QC** (actuel, par défaut), **Verre Liquide** (menu givré latéral sur ordi + barre flottante en pilule sur téléphone) et **Marché Frais** (recherche en pilule + ruban de rayons visuels), en clair, sombre et OLED, synchronisé automatiquement sur tous tes appareils.
- GitHub Actions : variable `CIRCULAIREQC_URL` configurée (`https://circulaire-qc.vercel.app`) pour activer `sync-flyers.yml` dès le prochain passage automatique (mar./mer./jeu./ven.).
- Reste du rapport précédent : §4.6 en partie (poids écrits seulement sur l'image) : attend une décision d'architecture.
- Retour en arrière possible : commit précédent sur `main` (`e68ca26`).

## Historique
L'historique d'avant le kit est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.

