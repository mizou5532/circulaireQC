/** Aide du style Vitrine : les questions, les raccourcis et l'adresse pour signaler un problème. */
export const PROBLEM_REPORT_URL = "https://github.com/mizou5532/circulaireQC/issues";

export const HELP_TOPICS: Array<{ q: string; a: string[] }> = [
  {
    q: "Comment ajouter un article à ma liste ?",
    a: [
      "Appuie sur le « + » à côté du produit. Un deuxième appui le retire.",
      "Dans une circulaire, choisis le lasso (« Encercler »), puis touche les produits que tu veux.",
      "Pour un article sans circulaire, écris son nom en haut de Ma liste.",
    ],
  },
  {
    q: "C’est quoi, Imbattable ?",
    a: [
      "Certains magasins acceptent de te faire le prix d’un concurrent si tu montres sa circulaire. Choisis ton magasin dans les Réglages, section Épicerie.",
      "À la caisse, ouvre la preuve Imbattable d’un article : elle montre le prix, le magasin et les dates. Chaque magasin a ses propres conditions, demande en cas de doute.",
    ],
  },
  {
    q: "Que veut dire la note sur 10 ?",
    a: [
      "Elle dit si l’offre vaut le coup : le vrai rabais, le prix au poids ou à l’unité, et les conditions. La même offre a la même note partout.",
      "Quand on n’en sait pas assez sur une offre, il n’y a pas de note.",
    ],
  },
  {
    q: "D’où viennent les prix ?",
    a: [
      "Des circulaires publiées par les magasins du Québec, par le service Flipp. Le site calcule ensuite le prix au poids ou à l’unité, pour comparer deux formats différents.",
      "Le prix en magasin a toujours le dernier mot.",
    ],
  },
  {
    q: "Comment avoir ma liste sur mon téléphone et mon ordinateur ?",
    a: ["Ouvre les Réglages, section Région et famille. Vise le code avec l’autre appareil : tes listes, tes cartes et tes réglages y arrivent."],
  },
  {
    q: "Que montre « Semaine prochaine » ?",
    a: [
      "Les circulaires qui commencent la semaine prochaine. Dans Aubaines, on ajoute les rabais de quelques jours à venir, comme « samedi seulement » : c’est écrit sur la carte.",
    ],
  },
  {
    q: "Que veut dire Halal sur un produit ?",
    a: [
      "Le mot halal est écrit dans la circulaire, ou le produit vient d’un magasin dont les viandes sont halal, comme Adonis (sauf le porc et l’alcool).",
      "Si tu cherches « halal », seuls ces produits s’affichent.",
    ],
  },
  {
    q: "Comment marche le Planificateur ?",
    a: ["Il prend les articles que tu achètes souvent, compare les circulaires et te propose les magasins où ta commande coûte le moins cher."],
  },
  {
    q: "Un prix semble faux. Je fais quoi ?",
    a: ["Vérifie d’abord dans la circulaire. Si le site se trompe, écris-nous plus bas : le produit, le magasin et ce qui cloche."],
  },
];

export const HELP_KEYS: Array<{ what: string; keys: string[] }> = [
  { what: "Chercher", keys: ["/"] },
  { what: "Changer de page dans une circulaire", keys: ["←", "→"] },
  { what: "Grossir ou réduire une circulaire", keys: ["+", "−"] },
  { what: "Revenir à la taille normale", keys: ["0"] },
  { what: "Mettre une circulaire en plein écran", keys: ["F"] },
  { what: "Fermer ou revenir", keys: ["Échap"] },
];
