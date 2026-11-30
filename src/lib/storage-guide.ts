import { normalizeSearchText } from "./pricing";
import type { GroceryAisle } from "./types";

export interface StorageAdvice {
  category: string;
  emoji: string;
  freezable: boolean;
  fridgeDays: string | null;
  freezerMonths: string | null;
  pantryMonths: string | null;
  stockUpTip: string;
}

interface StorageRule {
  pattern: RegExp;
  exclude?: RegExp;
  advice: StorageAdvice;
}

const NON_FOOD_EXCLUSION =
  /\b(papier hygienique|papier mouchoir|essuie-tout|essuie tout|detergent|lessive|savon|shampoing|shampooing|revitalisant|dentifrice|brosse a dents|couches?|nettoyant|javel|mouchoirs?|vitamines?|tylenol|advil|medicament|pharmacie|deodorant|creme hydratante|maquillage|parfum|piles?|batteries?|chargeur|televiseur|ecouteurs?|casque|ordinateur|chaise|table|matelas|oreiller|serviette|vetement|jouet|litiere|croquettes?|nourriture pour chat|nourriture pour chien|sac poubelle|sacs? a ordures|papier aluminium|pellicule plastique)\b/;

const STORAGE_RULES: StorageRule[] = [
  // --- Viandes, volailles & poissons ---
  {
    pattern: /\b(poulet|poitrine|cuisse|pilon|aile|volaille|chicken)\b/,
    exclude: /\b(soupe|bouillon|sauce|conserve|surgele|congele|pane|pepite|nugget|tranche|charcuterie|salade|pate|tourtiere)\b/,
    advice: {
      category: "Poulet cru",
      emoji: "🍗",
      freezable: true,
      fridgeDays: "2 à 3 jours",
      freezerMonths: "6 à 9 mois",
      pantryMonths: null,
      stockUpTip:
        "Emballe les portions individuellement sous vide ou en sac congélation (en chassant l'air) pour décongeler juste ce qu'il faut.",
    },
  },
  {
    pattern: /\b(dinde|dindon|turkey)\b/,
    exclude: /\b(tranche|charcuterie|fumee|sandwich|soupe|bouillon)\b/,
    advice: {
      category: "Dinde crue",
      emoji: "🦃",
      freezable: true,
      fridgeDays: "2 jours",
      freezerMonths: "6 à 12 mois",
      pantryMonths: null,
      stockUpTip:
        "Les dindes entières ou poitrines en spécial se gardent jusqu'à un an au congélateur dans leur emballage d'origine bien scellé.",
    },
  },
  {
    pattern: /\b(boeuf|veau|agneau|porc|poulet|dinde)\b.*\bhachee?s?\b|\bviande hachee\b|\bhache extra-maigre\b|\bhache maigre\b|\bhache mi-maigre\b/,
    advice: {
      category: "Viande hachée",
      emoji: "🥩",
      freezable: true,
      fridgeDays: "1 à 2 jours",
      freezerMonths: "3 à 4 mois",
      pantryMonths: null,
      stockUpTip:
        "Aplatis la viande hachée en galettes minces dans des sacs congélation : elle prendra moins de place et décongèlera en 20 min !",
    },
  },
  {
    pattern: /\b(steak|bifteck|bavette|roti|contre-filet|faux-filet|filet mignon|cotelette|boeuf|veau|agneau|porc|entrecote|cotes? levees?)\b/,
    exclude: /\b(sauce|epice|assaisonnement|soupe|bouillon|conserve|croustille|chips)\b/,
    advice: {
      category: "Viande fraîche (steaks / rôtis)",
      emoji: "🥩",
      freezable: true,
      fridgeDays: "3 à 5 jours",
      freezerMonths: "6 à 12 mois",
      pantryMonths: null,
      stockUpTip:
        "Retire la barquette de styromousse et congèle sous vide ou en double couche (pellicule + sac congélation) pour éviter les brûlures de froid.",
    },
  },
  {
    pattern: /\b(saumon|truite|morue|aiglefin|tilapia|sole|poisson|dorade|bar|thon frais|flétan|fletan)\b/,
    exclude: /\b(conserve|en boite|boite|chat|chien|sauce|fume)\b/,
    advice: {
      category: "Poisson frais",
      emoji: "🐟",
      freezable: true,
      fridgeDays: "1 à 2 jours",
      freezerMonths: "3 à 6 mois",
      pantryMonths: null,
      stockUpTip:
        "Portionne les filets et emballe-les bien serrés le jour même de l'achat pour préserver toute la fraîcheur.",
    },
  },
  {
    pattern: /\b(crevette|homard|crabe|petoncle|moule|calmar|fruits? de mer)\b/,
    advice: {
      category: "Fruits de mer",
      emoji: "🦐",
      freezable: true,
      fridgeDays: "1 à 2 jours",
      freezerMonths: "3 à 6 mois",
      pantryMonths: null,
      stockUpTip:
        "Les crevettes et pétoncles surgelés se gardent plusieurs mois au congélateur : décongèle-les doucement au frigo ou sous l'eau froide.",
    },
  },
  {
    pattern: /\b(bacon|jambon|saucisse|charcuterie|pepperoni|salami|bologne|merguez|viande fumee|tranche|deli)\b/,
    advice: {
      category: "Charcuterie / saucisses / bacon",
      emoji: "🥓",
      freezable: true,
      fridgeDays: "5 à 7 jours (ouvert)",
      freezerMonths: "2 à 3 mois",
      pantryMonths: null,
      stockUpTip:
        "Le bacon et les saucisses se congèlent très bien dans leur emballage scellé — idéal pour profiter des rabais sous 4 $ !",
    },
  },

  // --- Produits laitiers & œufs ---
  {
    pattern: /\bbeurre\b/,
    exclude: /\b(arachide|amande|noisette|pomme|corps|karite|biscuit|croissant|mais)\b/,
    advice: {
      category: "Beurre",
      emoji: "🧈",
      freezable: true,
      fridgeDays: "3 à 5 semaines",
      freezerMonths: "6 à 12 mois",
      pantryMonths: null,
      stockUpTip:
        "Le beurre 454 g se congèle parfaitement tel quel (surtout salé, jusqu'à 1 an). Fais des réserves dès qu'il passe sous 4,99 $ !",
    },
  },
  {
    pattern: /\b(cheddar|mozzarella|suisse|gouda|monterey|emmental|marble|marbre|fromage en bloc|brique de fromage)\b/,
    exclude: /\b(pizza|croustille|chips|craquelin|sauce|macaroni|soupe|pain)\b/,
    advice: {
      category: "Fromage en bloc (pâte ferme)",
      emoji: "🧀",
      freezable: true,
      fridgeDays: "4 à 8 semaines (scellé)",
      freezerMonths: "6 mois (râpé ou bloc)",
      pantryMonths: null,
      stockUpTip:
        "Un bloc non ouvert se conserve plusieurs semaines au frigo. Au congélateur, râpe-le avant de congeler : il sera parfait pour les gratins et pizzas.",
    },
  },
  {
    pattern: /\b(brie|camembert|fromage a la creme|philadelphia|ricotta|cottage|chevre|feta|boursin)\b/,
    advice: {
      category: "Fromage frais / pâte molle",
      emoji: "🧀",
      freezable: false,
      fridgeDays: "1 à 3 semaines",
      freezerMonths: null,
      pantryMonths: null,
      stockUpTip:
        "La congélation altère la texture crémeuse : achète selon ta consommation des 2 à 3 prochaines semaines (vérifie la date sur l'emballage).",
    },
  },
  {
    pattern: /\b(fromage|parmesan|rape)\b/,
    exclude: /\b(pizza|croustille|chips|craquelin|sauce|macaroni|biscuit)\b/,
    advice: {
      category: "Fromage",
      emoji: "🧀",
      freezable: true,
      fridgeDays: "2 à 6 semaines",
      freezerMonths: "4 à 6 mois",
      pantryMonths: null,
      stockUpTip:
        "Le fromage râpé et le parmesan se congèlent très bien en sac hermétique : tu peux prélever la quantité voulue directement congelée.",
    },
  },
  {
    pattern: /\boeufs?\b/,
    exclude: /\b(chocolat|nouilles|pates|salade|muffin)\b/,
    advice: {
      category: "Œufs frais",
      emoji: "🥚",
      freezable: false,
      fridgeDays: "3 à 5 semaines",
      freezerMonths: null,
      pantryMonths: null,
      stockUpTip:
        "Garde les œufs dans leur boîte sur une tablette intérieure (pas dans la porte) : ils restent bons 3 à 5 semaines au froid.",
    },
  },
  {
    pattern: /\b(yogourt|yaourt|kefir|skyr)\b/,
    advice: {
      category: "Yogourt / kéfir",
      emoji: "🥣",
      freezable: false,
      fridgeDays: "2 à 3 semaines (scellé)",
      freezerMonths: null,
      pantryMonths: null,
      stockUpTip:
        "Non ouvert, le yogourt se garde souvent 7 à 10 jours au-delà de la date « meilleur avant ». Tu peux aussi en congeler en bâtonnets ou smoothies.",
    },
  },
  {
    pattern: /\b(lait|creme|boisson d'amande|boisson d'avoine|boisson de soya)\b/,
    exclude: /\b(creme glacee|creme a main|creme hydratante|chocolat au lait|biscuit|soupe)\b/,
    advice: {
      category: "Lait & crème",
      emoji: "🥛",
      freezable: false,
      fridgeDays: "7 à 14 jours",
      freezerMonths: null,
      pantryMonths: null,
      stockUpTip:
        "Privilégie le lait microfiltré (ex. Natrel / Lactantia PurFiltre) si tu veux le garder 2 à 3 semaines sans gaspillage.",
    },
  },

  // --- Boulangerie ---
  {
    pattern: /\b(pain|bagel|baguette|tortilla|pita|croissant|brioche|muffin|pain naan|pain hamburger|pain hot-dog)\b/,
    exclude: /\b(grille-pain)\b/,
    advice: {
      category: "Pain & boulangerie",
      emoji: "🥖",
      freezable: true,
      fridgeDays: null,
      freezerMonths: "3 à 6 mois",
      pantryMonths: "4 à 7 jours (comptoir)",
      stockUpTip:
        "Évite le frigo (qui assèche le pain) : congèle tes miches et bagels en tranches, puis passe-les directement au grille-pain !",
    },
  },

  // --- Fruits & légumes ---
  {
    pattern: /\b(fraises?|bleuets?|framboises?|mures?|canneberges?)\b/,
    exclude: /\b(yogourt|confiture|sirop|cereal|biscuit|gateau|jus|boisson|surgele|congele)\b/,
    advice: {
      category: "Petits fruits frais",
      emoji: "🍓",
      freezable: true,
      fridgeDays: "3 à 5 jours",
      freezerMonths: "8 à 12 mois",
      pantryMonths: null,
      stockUpTip:
        "Rince-les seulement avant de manger. En gros rabais, lave, équeute et congèle-les à plat sur une plaque avant de mettre en sac (top pour smoothies !).",
    },
  },
  {
    pattern: /\b(pommes?|poires?)\b/,
    exclude: /\b(pommes? de terre|jus|compote|tarte|vinaigre|croustille)\b/,
    advice: {
      category: "Pommes & poires",
      emoji: "🍎",
      freezable: true,
      fridgeDays: "3 à 6 semaines",
      freezerMonths: "8 mois (en compote/tranches)",
      pantryMonths: null,
      stockUpTip:
        "Dans le tiroir à légumes du frigo, les pommes du Québec se gardent facilement 4 à 6 semaines croquantes !",
    },
  },
  {
    pattern: /\b(bananes?)\b/,
    exclude: /\b(pain aux bananes|muffin|yogourt)\b/,
    advice: {
      category: "Bananes",
      emoji: "🍌",
      freezable: true,
      fridgeDays: null,
      freezerMonths: "3 à 6 mois (pelées)",
      pantryMonths: "4 à 7 jours (comptoir)",
      stockUpTip:
        "Si elles mûrissent trop vite, pèle-les et coupe-les en rondelles au congélateur pour tes smoothies et pains aux bananes.",
    },
  },
  {
    pattern: /\b(oranges?|clementines?|mandarines?|citrons?|limes?|pamplemousses?)\b/,
    exclude: /\b(jus|boisson|savon|nettoyant|the|tisane)\b/,
    advice: {
      category: "Agrumes",
      emoji: "🍊",
      freezable: false,
      fridgeDays: "2 à 4 semaines",
      freezerMonths: null,
      pantryMonths: "5 à 7 jours",
      stockUpTip:
        "Les clémentines et oranges durent 2 à 3 fois plus longtemps dans le bac à légumes du frigo que sur le comptoir.",
    },
  },
  {
    pattern: /\b(avocats?)\b/,
    exclude: /\b(huile)\b/,
    advice: {
      category: "Avocats",
      emoji: "🥑",
      freezable: true,
      fridgeDays: "4 à 7 jours (une fois mûrs)",
      freezerMonths: "3 mois (en purée + citron)",
      pantryMonths: "3 à 5 jours (mûrissement)",
      stockUpTip:
        "Achète-les un peu fermes : dès qu'ils cèdent légèrement sous le doigt, mets-les au frigo pour bloquer le mûrissement pendant près d'une semaine.",
    },
  },
  {
    pattern: /\b(pommes? de terre|patates?|oignons?|ail|courges?|citrouilles?|navets?|betteraves?)\b/,
    exclude: /\b(croustille|chips|frites|surgele|poudre|sel|soupe)\b/,
    advice: {
      category: "Légumes racines & courges",
      emoji: "🥔",
      freezable: false,
      fridgeDays: null,
      freezerMonths: null,
      pantryMonths: "3 à 8 semaines (frais & sombre)",
      stockUpTip:
        "Garde patates et oignons au frais et à l'abri de la lumière — mais séparés (les oignons font germer les patates plus vite !).",
    },
  },
  {
    pattern: /\b(carottes?|celeri|chou|brocoli|chou-fleur|poivrons?|concombres?|champignons?|asperges?|haricots? verts?|courgettes?|zucchini)\b/,
    exclude: /\b(soupe|conserve|surgele|jus|gateau)\b/,
    advice: {
      category: "Légumes frais",
      emoji: "🥦",
      freezable: true,
      fridgeDays: "5 à 14 jours",
      freezerMonths: "8 à 10 mois (blanchis)",
      pantryMonths: null,
      stockUpTip:
        "Les carottes et le chou se conservent 2 à 3 semaines au frigo. Brocoli, chou-fleur et poivrons se congèlent très bien après un blanchiment de 2 min.",
    },
  },
  {
    pattern: /\b(laitue|salade|epinards?|roquette|kale|chou frise|coriandre|persil|basilic)\b/,
    exclude: /\b(vinaigrette|sauce)\b/,
    advice: {
      category: "Laitues & verdures",
      emoji: "🥬",
      freezable: false,
      fridgeDays: "4 à 7 jours",
      freezerMonths: null,
      pantryMonths: null,
      stockUpTip:
        "Glisse un essuie-tout sec dans le sac ou contenant pour absorber l'humidité : ta salade restera croquante deux fois plus longtemps.",
    },
  },
  {
    pattern: /\b(tomates?|raisins?|melons?|ananas|mangues?|peches?|nectarines?|cerises?)\b/,
    exclude: /\b(sauce|pate de|conserve|jus|soupe|ketchup|sec|seches?)\b/,
    advice: {
      category: "Fruits frais & tomates",
      emoji: "🍅",
      freezable: false,
      fridgeDays: "4 à 7 jours",
      freezerMonths: null,
      pantryMonths: "3 à 5 jours",
      stockUpTip:
        "Garde les tomates sur le comptoir pour préserver leur goût ; les raisins et fruits tendres se gardent mieux au frigo sans les laver d'avance.",
    },
  },

  // --- Garde-manger, café & surgelés ---
  {
    pattern: /\b(surgele|congele|creme glacee|pizza|frites|nuggets|pepites|sorbet|glace)\b/,
    advice: {
      category: "Produit surgelé",
      emoji: "❄️",
      freezable: true,
      fridgeDays: null,
      freezerMonths: "6 à 12 mois",
      pantryMonths: null,
      stockUpTip:
        "Parfait pour stocker quand le rabais dépasse 30 % ! Vérifie simplement la place disponible dans ton congélateur.",
    },
  },
  {
    pattern: /\b(cafe|expresso|nescafe|k-cup|capsules? de cafe|van houtte|lavazza|kicking horse|tim hortons)\b/,
    exclude: /\b(biscuit|gateau|yogourt|creme glacee)\b/,
    advice: {
      category: "Café (grains / moulu / capsules)",
      emoji: "☕",
      freezable: true,
      fridgeDays: null,
      freezerMonths: "3 à 6 mois (non ouvert)",
      pantryMonths: "6 à 12 mois (scellé)",
      stockUpTip:
        "Les sacs scellés sous vide se gardent des mois dans le garde-manger — fais des réserves dès qu'un bon café passe en bas de 2 $/100g.",
    },
  },
  {
    pattern: /\b(huile d'olive|huile vegetale|huile de canola|huile d'avocat|huile)\b/,
    exclude: /\b(moteur|bebe|corps|essentielle)\b/,
    advice: {
      category: "Huile de cuisson",
      emoji: "🫒",
      freezable: false,
      fridgeDays: null,
      freezerMonths: null,
      pantryMonths: "12 à 18 mois (à l'abri de la lumière)",
      stockUpTip:
        "L'huile d'olive extra vierge se conserve 12 à 18 mois fermée dans une armoire sombre loin de la cuisinière : idéal pour acheter 2 bouteilles en gros spécial !",
    },
  },
  {
    pattern: /\b(pates|spaghetti|macaroni|penne|fusilli|lasagne|riz|farine|avoine|quinoa|couscous|lentilles|cereales?)\b/,
    exclude: /\b(frais|fraiches|sauce|repas)\b/,
    advice: {
      category: "Produits secs (pâtes / riz / farine)",
      emoji: "🍝",
      freezable: false,
      fridgeDays: null,
      freezerMonths: null,
      pantryMonths: "12 à 24 mois",
      stockUpTip:
        "Durée de vie très longue au sec : excellente catégorie pour faire des provisions lors des rabais à 0,99 $–1,49 $.",
    },
  },
  {
    pattern: /\b(beurre d'arachide|miel|sirop d'erable|confiture|nutella|tartinade|tahini)\b/,
    advice: {
      category: "Tartinades, miel & sirop",
      emoji: "🍁",
      freezable: false,
      fridgeDays: null,
      freezerMonths: null,
      pantryMonths: "12 à 24 mois (non ouvert)",
      stockUpTip:
        "Le sirop d'érable en conserve et le miel se gardent des années ! Réfrigère le sirop d'érable une fois la boîte ouverte.",
    },
  },
  {
    pattern: /\b(conserve|en boite|sauce tomate|sauce pates|soupe|bouillon|haricots? noirs?|pois chiches?|thon en|sardines?|ketchup|mayonnaise|moutarde|vinaigre)\b/,
    advice: {
      category: "Conserves & condiments",
      emoji: "🥫",
      freezable: false,
      fridgeDays: null,
      freezerMonths: null,
      pantryMonths: "12 à 36 mois",
      stockUpTip:
        "Les conserves et sauces scellées ont une excellente longévité : profite des gros rabais multi-formats pour garnir le garde-manger.",
    },
  },
  {
    pattern: /\b(amandes?|noix|pistaches?|cajou|arachides?|graines?|dattes?|raisins? secs?)\b/,
    advice: {
      category: "Noix & fruits séchés",
      emoji: "🥜",
      freezable: true,
      fridgeDays: "4 à 6 mois",
      freezerMonths: "12 mois",
      pantryMonths: "3 à 6 mois",
      stockUpTip:
        "Pour acheter en grand format (ex. Costco) sans que les noix rancissent, conserve le surplus dans un sac hermétique au congélateur.",
    },
  },
  {
    pattern: /\b(jus|the|tisane|eau petillante|boisson|cola|pepsi|coca|kombucha)\b/,
    advice: {
      category: "Boissons & jus",
      emoji: "🧃",
      freezable: false,
      fridgeDays: "7 à 10 jours (ouvert)",
      freezerMonths: null,
      pantryMonths: "6 à 12 mois (tablette)",
      stockUpTip:
        "Les caisses et bouteilles non réfrigérées se gardent plusieurs mois : bon candidat au stockage quand le prix descend sous 0,40 $/canette.",
    },
  },
  {
    pattern: /\b(chocolat|biscuits?|croustilles?|chips|craquelins?|barres? tendres?)\b/,
    advice: {
      category: "Collations & biscuits",
      emoji: "🍪",
      freezable: false,
      fridgeDays: null,
      freezerMonths: null,
      pantryMonths: "4 à 9 mois (scellé)",
      stockUpTip:
        "Les emballages scellés se conservent plusieurs mois dans un endroit frais et sec.",
    },
  },
];

/**
 * Returns practical Quebec storage & freezing advice for ~35+ food families (#7).
 * Returns `null` cleanly for non-food items (toilet paper, detergent, electronics, etc.).
 */
export function getStorageAdvice(
  name: string,
  aisle?: GroceryAisle | string | null
): StorageAdvice | null {
  if (aisle === "Pharmacie & maison") return null;

  const norm = normalizeSearchText(name);
  if (!norm || NON_FOOD_EXCLUSION.test(norm)) {
    return null;
  }

  for (const rule of STORAGE_RULES) {
    if (rule.exclude && rule.exclude.test(norm)) continue;
    if (rule.pattern.test(norm)) {
      return rule.advice;
    }
  }

  return null;
}
