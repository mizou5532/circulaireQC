# Agent serveur maison — Prix réguliers hors circulaire (CirculaireQC)

Ce petit script autonome (Node.js 20+, aucune bibliothèque à installer) roule sur ton MacBook Air serveur maison pour relever les **prix réguliers en rayon** des produits que tu suis dans tes favoris. Ça permet à CirculaireQC de :
- repérer les **faux spéciaux** (un prix en circulaire égal au prix normal en magasin) ;
- calculer le vrai rabais même quand le circulaire n'indique pas le prix barré.

## Installation en 3 étapes sur ton MacBook Air

1. **Copie ta clé API** dans CirculaireQC :
   Ouvre **Réglages → Connexion IA (MCP)**, active l'accès et coche **Autoriser les modifications**, puis copie ta clé (`cqc_…`).

2. **Lance l'installeur** dans le Terminal de ton MacBook Air (dans le dossier du dépôt `circulaireQC`) :
   ```bash
   chmod +x tools/home-server/install-macos.sh
   ./tools/home-server/install-macos.sh --test
   ```
   Il te demande ta clé une seule fois, l'enregistre localement avec droits privés (`chmod 600 ~/.circulaireqc-agent.env`, jamais envoyée sur GitHub) et programme une tâche douce **dimanche et mercredi à 06:00**.

3. **Vérifie dans CirculaireQC** :
   Ouvre **Réglages → Données & Backup** pour voir le compteur de prix réguliers relevés.

## Commandes utiles

- Essai sans rien enregistrer :
  ```bash
  node tools/home-server/regular-price-agent.mjs --dry-run --max-targets 5
  ```
- Envoyer un fichier JSON maison de prix relevés :
  ```bash
  node tools/home-server/regular-price-agent.mjs --input mes-prix.json
  ```
- Désinstaller la tâche automatique :
  ```bash
  ./tools/home-server/install-macos.sh --uninstall
  ```

## Sécurité et courtoisie

- Pause polie de 1,8 s entre chaque requête.
- Aucun contournement de CAPTCHA ou protection anti-robot : si une bannière bloque l'accès, l'agent l'ignore proprement.
- Aucune donnée personnelle ni mot de passe bancaire/magasin : uniquement les noms de produits publics et leur prix en rayon.
