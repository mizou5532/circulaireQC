# CirculaireQC

Navigateur de circulaires québécois (**PWA**) pensé pour **planifier son épicerie sur ordinateur** et **suivre sa liste en magasin sur téléphone**.

> **Collaboration multi-IA** : Avant toute modification, lire et mettre à jour [`PASSATION.md`](./PASSATION.md).

## Fonctionnalités incluses (V2)

- **Circulaires du Québec en direct par code postal** (IGA, Maxi, Metro, Super C, Provigo, Adonis, Walmart, Costco, Jean Coutu, Pharmaprix, Avril, Aurès…) + badges **Avant-première** / **Nouveau**.
- **Visionneuse plein écran interactive** (mode Circulaire tuilé haute résolution avec drag-pan & zoom + mode Grille & Prix).
- **Vedettes de la semaine & Filtre Halal** : sélection automatique des meilleures aubaines + filtre **Halal** dédié (Zabiha, Mina, Al-Safa, Adonis, Aurès…) et **Aliments du Québec**.
- **Planificateur « Panier de la semaine »** : simulateur chiffré **1 arrêt vs 2 arrêts vs 1 arrêt Imbattable**, conseiller **Cette semaine vs Semaine prochaine** et **cartes fidélité QC** (PC Optimum, Scène+, Moi).
- **Statistiques & Détecteur de Réduflation** : comparaison multi-magasins, historique de prix (`30 j` / `3 mois` / `6 mois` / `1 an`), **Indice « Vraie Aubaine »** et détection des formats réduits.
- **Mode En magasin (téléphone)** : liste cochable par magasin/rayon, **Scanner de code-barres caméra**, **Preuve Imbattable plein écran**, **Synchro QR code** et **Liste familiale temps réel**.
- **Suivi de Budget & Économies** : objectif hebdomadaire, historique des épiceries et cumul des économies.
- **Stockage Supabase + SQLite** : bascule automatiquement sur **Supabase PostgreSQL** dès que les variables d'environnement sont configurées, sinon utilise **SQLite local** (`node:sqlite`, zéro configuration).

## Démarrage local

```bash
npm install
npm run dev
```

Ouvrir `http://localhost:3000` (nécessite **Node.js 22+**).

## Brancher Supabase & Déployer sur Vercel (URL publique ordinateur + téléphone)

1. Crée un projet gratuit sur [Supabase](https://supabase.com), ouvre **SQL Editor** et exécute le contenu de [`supabase/schema.sql`](./supabase/schema.sql).
2. Récupère dans **Project Settings → API** :
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. Importe le dépôt `mizou5532/circulaireQC` sur [Vercel](https://vercel.com/new), ajoute ces 3 variables d'environnement et clique sur **Deploy** : tu obtiens instantanément ton URL HTTPS publique fonctionnelle sur ordinateur et téléphone !
