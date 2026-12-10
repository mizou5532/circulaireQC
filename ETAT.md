---
projet: CirculaireQC
statut: en cours
avancement: 100
derniere_etape: Options A, B, C et D complètes — collecte hebdo automatique activée (GitHub Actions 4×/sem. + CIRCULAIREQC_URL), historique unitaire ($/100g ↔ $/lb, $/100ml), verdict historique clair sur cartes/Favoris/Fiche, suivi des prix réguliers rayon (API niveau 3 + agent MacBook Air serveur maison), 2e IA + 637 tests + E2E multi-navigateurs + captures clair/sombre
prochaine_etape: Installer l'agent sur ton MacBook Air serveur maison (./tools/home-server/install-macos.sh --test) et tester sur ton vrai iPhone
mis_a_jour: 2026-12-09 21:45
par: Antigravity
liens:
  - Site: https://circulaire-qc.vercel.app/
---

## En cours

## Où en est le projet
- En ligne sur Vercel (`main`) : V4.4 + audit 7 déc. + jauge unitaire & unité `$/100g ↔ $/lb` + **Options A, B, C et D** (historique automatique 4×/sem., courbes et statistiques normalisées au 100 g / lb / 100 ml, pastilles de verdict historique sur Comparer/Favoris/Fiche, suivi des prix réguliers hors circulaire avec agent macOS serveur maison).
- GitHub Actions : variable `CIRCULAIREQC_URL` configurée (`https://circulaire-qc.vercel.app`) pour activer `sync-flyers.yml` dès le prochain passage automatique (mar./mer./jeu./ven.).
- Reste du rapport précédent : §4.6 en partie (poids écrits seulement sur l'image) : attend une décision d'architecture.
- Retour en arrière possible : commit précédent sur `main` (`4a8a824`).

## Historique
L'historique d'avant le kit est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.
