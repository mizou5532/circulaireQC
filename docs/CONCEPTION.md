# Conception : le design Vitrine

Statut : **proposé le 28 déc. 2026, à valider par le propriétaire**. Aucun code avant sa validation.

## Intention

Refaire tout le design de CirculaireQC : « quelque chose de plus moderne, plus beau, plus esthétique », rond, style Apple. Parmi six maquettes, le propriétaire a répondu « a » : la maquette **A, Vitrine**. L'idée de Vitrine : chaque aubaine est présentée comme un produit dans une boutique, avec beaucoup d'air, de grandes images et une phrase à la fois.

## Pour qui et sur quels appareils

Les mêmes personnes et les mêmes appareils qu'aujourd'hui : l'ordinateur pour lire, comparer et préparer la liste ; le téléphone pour le magasin.

## Objectifs

- Tous les écrans du site suivent Vitrine, en clair, en sombre et en automatique.
- Aucune fonction d'aujourd'hui ne disparaît ; les plus rares passent un toucher plus loin.
- Le site reste aussi rapide : le code chargé au démarrage ne dépasse pas celui d'aujourd'hui de plus de 5 %.

## Hors de portée

Les prix, les notes, les calculs, la synchro, la base de données et l'accès pour les IA ne changent pas.

## Ce qui serait un échec même si tout fonctionne

- Les vraies photos de produits sont laides sur les fonds de couleur.
- Il faut défiler longtemps pour trouver un prix.
- Le mode En magasin devient plus lent qu'avant à la caisse.

## Idées retenues

| Écran | Garder | Améliorer |
|---|---|---|
| Menu | Les 7 onglets, le code postal, l'aide | Grosses lettres à gauche à l'ordinateur ; pilule en bas et loupe à part au téléphone |
| Circulaires | Filtres, favoris, semaine prochaine, circulaire ajoutée par l'utilisateur | Bande de logos, puis grandes couvertures à feuilleter |
| Lecteur | Pages, zoom, encerclage, inspecteur, écran partagé | Barre légère, fiche ronde à côté |
| Aubaines | Notes, rayons, tris, Halal, records, vedettes | Une grande aubaine en tête, puis des cartes de couleur par rayon ; affichage en lignes au choix |
| Fiche produit | Historique, verdict, offres ailleurs, Imbattable | Grande image à gauche, prix énorme, une phrase de verdict |
| Comparer | Prix unitaire, précision stricte, formats séparés | Le gagnant en grand, les autres en barres |
| Planificateur | Halal, trajet, un ou plusieurs arrêts | Un arrêt ou deux arrêts côte à côte |
| Ma liste | Plusieurs listes, synchro famille, annuler, hors total | Rangées larges, total toujours visible |
| En magasin, Imbattable | Hors ligne, preuve, code-barres | Un article à la fois, bouton énorme |
| Favoris, Budget, Cartes, Réglages | Tout | Même style, réglages groupés et cherchables |

Laisser tomber : rien.

## Approche choisie

**A. Quatrième style dans le choix de design qui existe déjà, mis par défaut (recommandé).** Le site sait déjà changer de design dans Réglages (Éditorial QC, Verre Liquide, Marché Frais). Vitrine s'y ajoute avec ses propres écrans, qui utilisent les mêmes calculs. Ton profil passe à Vitrine une seule fois ; tu peux revenir à l'ancien en un toucher.

Approches écartées :

- **B. Remplacer l'ancien design et l'effacer.** Code plus simple, mais aucun retour en arrière si quelque chose te dérange. À faire plus tard, quand Vitrine t'aura convaincu.
- **C. Changer seulement les couleurs et les coins.** Le plus rapide, mais le résultat ne ressemblerait pas à la maquette.

## Maquettes retenues

Maquette A, Vitrine : https://claude.ai/artifact/UA6ysBF2og3TVEsFikNPAv (page privée du propriétaire).

## Données et sécurité (niveau 3)

Aucune nouvelle donnée, aucune nouvelle clé, aucune nouvelle bibliothèque prévue. Le choix du design se range au même endroit qu'aujourd'hui (`appearance.designStyle`).

Risque connu : les maquettes utilisent des illustrations. Les vraies photos viennent de `f.wishabi.net`, bloqué dans l'environnement de travail. Elles se vérifient donc dans l'aperçu Vercel, à l'étape 2, avant de continuer. Si elles passent mal sur la couleur, elles iront sur une plaque blanche arrondie.

## Coûts par mois

0 $. Mêmes services gratuits qu'aujourd'hui.

## Étapes « Terminé quand… »

| Étape | Terminé quand… | Poids |
|---|---|---|
| 1. Base | Couleurs, police, menu ordinateur et téléphone en place ; les autres styles sont inchangés | 20 % |
| 2. Circulaires, Aubaines, Fiche produit | Le parcours « circulaire, fiche, ajout à la liste » se fait en entier ; vraies photos vues dans l'aperçu | 30 % |
| 3. Lecteur, Comparer, Planificateur, Recherche | Chaque écran ressemble à sa maquette et garde ses fonctions | 20 % |
| 4. Ma liste, En magasin, Imbattable, Favoris, Budget, Cartes | Parcours au magasin fait au complet, même hors ligne | 20 % |
| 5. Réglages, audit complet | Tests au vert, captures 320, 375, 390 et 1280 px en clair et en sombre, relecture par une deuxième IA | 10 % |

Tout se fait sur une branche à part. Rien ne va en ligne avant l'accord du propriétaire.

## Laissé à l'IA

Le découpage du code, les noms, l'ordre des petits changements et les détails d'animation.
