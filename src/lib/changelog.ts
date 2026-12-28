/** « Quoi de neuf », en mots simples, du plus récent au plus ancien. Le détail technique est dans docs/JOURNAL.md. */
export const CHANGELOG: Array<{ date: string; title: string; points: string[] }> = [
  {
    date: "2026-12-28",
    title: "Nouveau style : Vitrine",
    points: [
      "Tout le site est redessiné : plus grand, plus rond, avec un menu simple.",
      "Une page Recherche, un mode En magasin et une preuve Imbattable en plein écran.",
      "Le bouton Retour ferme l’écran ouvert au lieu de quitter le site.",
      "Les anciens styles restent disponibles dans Réglages, sous Apparence.",
    ],
  },
  {
    date: "2026-12-10",
    title: "Styles au choix",
    points: ["Éditorial QC, Verre Liquide et Marché Frais : l’habillage du site se choisit dans Réglages."],
  },
  {
    date: "2026-12-07",
    title: "Scanner refait",
    points: ["Le scanner de codes-barres marche aussi sur iPhone et dans Firefox."],
  },
];
