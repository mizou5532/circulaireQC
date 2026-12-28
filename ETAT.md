---
projet: CirculaireQC
statut: en cours
avancement: 45
derniere_etape: Style Vitrine, étape 2 sur 5 (Circulaires, Aubaines, fiche produit et aperçu d'offre), sur la branche claude/project-thread-x37cz9 seulement
prochaine_etape: Étape 3 (Lecteur, Comparer, Planificateur, Recherche) ; rien sur main sans un oui du propriétaire
mis_a_jour: 2026-12-28 05:25
par: Claude Code (nuage)
liens:
  - Site: https://circulaire-qc.vercel.app/
---

## En cours
- Refonte Vitrine : plan dans `docs/CONCEPTION.md`, demande de fusion no 3 (brouillon) avec un aperçu Vercel. `main` n'a pas bougé.
- Reste : étapes 3 (Lecteur, Comparer, Planificateur, Recherche), 4 (Ma liste, En magasin, Imbattable, Favoris, Budget, Cartes) et 5 (Réglages, audit complet).

## Où en est le projet
- En ligne sur Vercel (`main`) : V4.4 + audit 7 déc. + Options A–D + **Sélecteur de design dans Réglages** permettant de passer en un clic entre **Éditorial QC** (actuel, par défaut), **Verre Liquide** (menu givré latéral sur ordi + barre flottante en pilule sur téléphone) et **Marché Frais** (recherche en pilule + ruban de rayons visuels), en clair, sombre et OLED, synchronisé automatiquement sur tous tes appareils.
- GitHub Actions : variable `CIRCULAIREQC_URL` configurée (`https://circulaire-qc.vercel.app`) pour activer `sync-flyers.yml` dès le prochain passage automatique (mar./mer./jeu./ven.).
- Reste du rapport précédent : §4.6 en partie (poids écrits seulement sur l'image) : attend une décision d'architecture.
- Retour en arrière possible : commit précédent sur `main` (`e68ca26`).

## Historique
L'historique d'avant le kit est dans `PASSATION.md` (archive gelée) et la suite dans `docs/JOURNAL.md`.

