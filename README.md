# CirculaireQC

Navigateur de circulaires québécois (PWA) pensé pour **planifier son épicerie sur ordinateur** et **suivre sa liste en magasin sur téléphone**.

> **Collaboration multi-IA** : Avant toute modification, consulter et mettre à jour [`PASSATION.md`](./PASSATION.md).

## Fonctionnalités V1

- **Circulaires du Québec en direct par code postal** (IGA, Maxi, Metro, Super C, Provigo, Adonis, Walmart, Costco, Jean Coutu, Pharmaprix, Avril, etc.) avec badges **Avant-première** / **Nouveau** dès la publication.
- **Visionneuse plein écran interactive** :
  - Mode **Circulaire visuel** haute résolution (tuiles zoomables, navigation page par page, plein écran natif, zones cliquables directement sur les produits).
  - Mode **Grille & Prix** (recherche interne, filtres par rayon, tri par prix, rabais % ou `$/100g`).
- **Comparateur multi-magasins & normalisation** (`$/100g`, `$/lb`, `$/100ml`, `$/u.`).
- **Statistiques & Historique des prix** : clic sur n'importe quel produit → comparables dans les autres magasins, courbe de prix sur 30 j / 3 mois / 6 mois / 1 an et **Indice « Vraie Aubaine » (0–100)**.
- **Liste d'achats intelligente & Mode En magasin** :
  - Panneau latéral permanent sur ordinateur pendant la consultation des circulaires.
  - Vue mobile **En magasin** avec grandes cases à cocher, regroupement par magasin ou par rayon, optimiseur de tournée et **Preuve Imbattable (Price Match)** plein écran pour la caisse.
- **Favoris & Alertes de prix cible** : bannières favorites + suivi de produits avec seuil de prix.
- **Synchro Ordinateur ↔ Téléphone + PWA hors-ligne** : synchronisation par code (`QC-XXXX-XXXX`) persistée dans SQLite (`node:sqlite`, aucune dépendance native à compiler).

## Démarrage rapide

```bash
npm install
npm run dev
```

Ouvrir `http://localhost:3000`. Nécessite **Node.js 22+**.

## Documentation de passation

Voir [`PASSATION.md`](./PASSATION.md) pour l'architecture détaillée, l'état d'avancement, les décisions techniques et le backlog.
