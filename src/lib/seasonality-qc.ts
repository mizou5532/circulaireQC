import { normalizeSearchText } from "./pricing";

export type SeasonStatus = "peak_season" | "good_season" | "off_season";

export interface ProductSeasonalityInfo {
  productLabel: string;
  emoji: string;
  status: SeasonStatus;
  statusLabel: string;
  bestMonths: string[];
  message: string;
}

export interface MonthlyQcHighlight {
  query: string;
  label: string;
  emoji: string;
  reason: string;
  tag: "Récolte QC" | "Prix plancher" | "Saisonnier";
}

export const FRENCH_MONTHS = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

export function getFrenchMonthName(month1To12: number): string {
  const safe = ((((Math.round(month1To12) - 1) % 12) + 12) % 12);
  return FRENCH_MONTHS[safe];
}

interface SeasonalRule {
  pattern: RegExp;
  exclude?: RegExp;
  label: string;
  emoji: string;
  peakMonths: number[]; // 1..12
  goodMonths: number[]; // 1..12
  peakMsg: string;
  goodMsg: string;
  offMsg: string;
}

const SEASONAL_RULES: SeasonalRule[] = [
  {
    pattern: /\bfraises?\b/,
    exclude: /\b(yogourt|confiture|sirop|cereal|biscuit|gateau|jus|surgele|congele)\b/,
    label: "Fraises du Québec",
    emoji: "🍓",
    peakMonths: [6, 7],
    goodMonths: [3, 4, 5, 8],
    peakMsg: "Pleine récolte au Québec (juin–juillet) : les meilleurs prix et le meilleur goût de l'année !",
    goodMsg: "Bonne période pour les fraises en rabais avant ou après le pic québécois.",
    offMsg: "Hors saison au Québec : privilégie le surgelé ou guette les spéciaux importés sous 2,99 $.",
  },
  {
    pattern: /\bbleuets?\b/,
    exclude: /\b(yogourt|muffin|confiture|sirop|surgele|congele)\b/,
    label: "Bleuets du Québec",
    emoji: "🫐",
    peakMonths: [7, 8],
    goodMonths: [6, 9],
    peakMsg: "Pleine saison des bleuets au Québec (juillet–août) : idéal pour acheter et congeler !",
    goodMsg: "Début ou fin de saison : surveille les paniers en rabais.",
    offMsg: "Hors saison au Québec : les bleuets surgelés offrent souvent un bien meilleur rapport qualité-prix.",
  },
  {
    pattern: /\bframboises?\b/,
    exclude: /\b(yogourt|confiture|sirop|surgele|congele)\b/,
    label: "Framboises du Québec",
    emoji: "🍓",
    peakMonths: [7, 8],
    goodMonths: [6, 9],
    peakMsg: "Récolte québécoise (juillet–août) : les plus bas prix de l'année pour les framboises fraîches !",
    goodMsg: "Bonne période de transition pour les petits fruits.",
    offMsg: "Hors saison au Québec : les barquettes importées coûtent cher, pense au surgelé.",
  },
  {
    pattern: /\bpommes?\b/,
    exclude: /\b(pommes? de terre|jus|vinaigre|tarte)\b/,
    label: "Pommes du Québec",
    emoji: "🍎",
    peakMonths: [9, 10, 11],
    goodMonths: [12, 1, 2, 8],
    peakMsg: "Récolte d'automne au Québec (sept.–nov.) : prix planchers sur les sacs de 3 à 5 lb !",
    goodMsg: "Les pommes du Québec d'entrepôt restent très abordables en hiver.",
    offMsg: "Fin de réserve locale : les prix montent au printemps et en début d'été.",
  },
  {
    pattern: /\bmais\b|\bmaïs\b/,
    exclude: /\b(huile|farine|croustille|chips|conserve|popcorn|souffle|soufflee)\b/,
    label: "Maïs sucré du Québec",
    emoji: "🌽",
    peakMonths: [7, 8, 9],
    goodMonths: [6],
    peakMsg: "Temps du blé d'Inde au Québec (juil.–sept.) : les épis descendent souvent sous 0,25 $ !",
    goodMsg: "Premiers arrivages d'été avant le pic d'août.",
    offMsg: "Hors saison au Québec : privilégie le maïs en grains surgelé ou en conserve.",
  },
  {
    pattern: /\b(courges?|citrouilles?|butternut|spaghetti)\b/,
    exclude: /\b(pates|sauce|soupe)\b/,
    label: "Courges du Québec",
    emoji: "🎃",
    peakMonths: [9, 10, 11],
    goodMonths: [12, 1],
    peakMsg: "Pleine récolte d'automne : les courges locales tombent sous 0,99 $/lb !",
    goodMsg: "Les courges d'hiver se conservent bien et restent économiques.",
    offMsg: "Hors saison principale au Québec : prix plus élevés au printemps/été.",
  },
  {
    pattern: /\basperges?\b/,
    label: "Asperges du Québec",
    emoji: "🌿",
    peakMonths: [5, 6],
    goodMonths: [4],
    peakMsg: "Courte récolte québécoise (mai–juin) : c'est le moment d'en profiter sous 2,49 $/lb !",
    goodMsg: "Début des spéciaux de printemps sur les asperges.",
    offMsg: "Hors saison au Québec : asperges importées plus dispendieuses en automne/hiver.",
  },
  {
    pattern: /\b(tomates?|concombres?|poivrons?|zucchini|courgettes?)\b/,
    exclude: /\b(sauce|conserve|pate de|ketchup|soupe|jus)\b/,
    label: "Légumes du soleil (QC)",
    emoji: "🍅",
    peakMonths: [7, 8, 9],
    goodMonths: [5, 6, 10],
    peakMsg: "Pleine récolte estivale au Québec (juil.–sept.) : prix très bas sur les tomates et poivrons !",
    goodMsg: "Bons prix grâce aux serres du Québec.",
    offMsg: "Hiver : surveille les tomates et concombres de serre du Québec en spécial circulaire.",
  },
  {
    pattern: /\b(oranges?|clementines?|mandarines?|pamplemousses?)\b/,
    exclude: /\b(jus|savon|nettoyant)\b/,
    label: "Agrumes d'hiver",
    emoji: "🍊",
    peakMonths: [11, 12, 1, 2],
    goodMonths: [3],
    peakMsg: "Haute saison des agrumes (nov.–févr.) : caisses de clémentines et sacs d'oranges au plus bas !",
    goodMsg: "Fin de saison encore avantageuse sur les agrumes.",
    offMsg: "Hors pic hivernal : prix plus élevés du printemps à l'automne.",
  },
  {
    pattern: /\b(cerises?|peches?|nectarines?|prunes?|melons?)\b/,
    exclude: /\b(yogourt|jus|conserve|tomate)\b/,
    label: "Fruits d'été",
    emoji: "🍑",
    peakMonths: [6, 7, 8],
    goodMonths: [9],
    peakMsg: "Pic estival (juin–août) : meilleurs prix de l'année sur les cerises, pêches et melons !",
    goodMsg: "Fin de saison estivale encore intéressante.",
    offMsg: "Hors saison au Québec : fruits importés rares et coûteux en hiver.",
  },
  {
    pattern: /\b(pommes? de terre|patates?|carottes?|oignons?|choux?|chou|navets?)\b/,
    exclude: /\b(croustille|chips|frites|surgele)\b/,
    label: "Légumes racines du Québec",
    emoji: "🥔",
    peakMonths: [9, 10, 11],
    goodMonths: [12, 1, 2, 3, 8],
    peakMsg: "Récolte d'automne au Québec : sacs de 5–10 lb souvent à 1,99 $–2,99 $ !",
    goodMsg: "Légumes d'entrepôt du Québec très économiques tout l'hiver.",
    offMsg: "Fin des stocks d'hiver : prix légèrement plus hauts en juin–juillet avant la nouvelle récolte.",
  },
  {
    pattern: /\b(brocoli|chou-fleur|laitue|epinards?|radis|celeri)\b/,
    exclude: /\b(soupe|surgele)\b/,
    label: "Légumes verts du Québec",
    emoji: "🥦",
    peakMonths: [6, 7, 8, 9],
    goodMonths: [5, 10],
    peakMsg: "Production maraîchère du Québec (juin–sept.) : prix très avantageux et fraîcheur locale !",
    goodMsg: "Bonne période de transition printanière ou automnale.",
    offMsg: "Hiver : légumes verts importés plus volatils — compare avec les bouquets surgelés.",
  },
  {
    pattern: /\b(homard|crabe)\b/,
    label: "Crabe & homard du Québec",
    emoji: "🦞",
    peakMonths: [5, 6],
    goodMonths: [4, 7],
    peakMsg: "Pêche printanière au Québec (mai–juin) : les plus bas prix de l'année sur le homard et le crabe des neiges !",
    goodMsg: "Début ou fin de saison de pêche : surveille les arrivages en circulaire.",
    offMsg: "Hors saison de pêche : tarifs nettement plus élevés le reste de l'année.",
  },
  {
    pattern: /\b(dinde|dindon)\b/,
    exclude: /\b(tranche|charcuterie|sandwich)\b/,
    label: "Dinde (cycle des Fêtes)",
    emoji: "🦃",
    peakMonths: [10, 12],
    goodMonths: [4, 11],
    peakMsg: "Pic promo Action de grâce / Fêtes : les dindes entières descendent souvent sous 1,99 $/lb !",
    goodMsg: "Bons spéciaux autour de Pâques et novembre.",
    offMsg: "Hors période des Fêtes : moins de gros spéciaux sur la dinde entière.",
  },
  {
    pattern: /\bagneau\b/,
    label: "Agneau",
    emoji: "🐑",
    peakMonths: [3, 4, 6],
    goodMonths: [5, 12],
    peakMsg: "Période de forts rabais au Québec (printemps / Pâques / Aïd) : bon moment pour congeler !",
    goodMsg: "Promotions régulières dans les bannières et marchés spécialisés.",
    offMsg: "Période normale : compare toujours le prix au $/lb entre Adonis, Maxi et Costco.",
  },
  {
    pattern: /\bbeurre\b/,
    exclude: /\b(arachide|amande|noisette|corps|karite|biscuit|croissant)\b/,
    label: "Beurre (cycles QC)",
    emoji: "🧈",
    peakMonths: [11, 12, 3, 4],
    goodMonths: [1, 2, 5, 6, 7, 8, 9, 10],
    peakMsg: "Saison des pâtisseries (Fêtes / Pâques) : guerre de prix fréquente sur le beurre 454 g !",
    goodMsg: "Revient en spécial environ aux 4 semaines — stocke dès qu'il passe sous 4,99 $.",
    offMsg: "Attends le prochain cycle circulaire sous 4,99 $.",
  },
  {
    pattern: /\bsirop d'erable\b/,
    label: "Sirop d'érable du Québec",
    emoji: "🍁",
    peakMonths: [3, 4],
    goodMonths: [5, 12],
    peakMsg: "Temps des sucres (mars–avril) : les boîtes de 540 ml atteignent leurs prix planchers de l'année (souvent 5,99 $–6,99 $) !",
    goodMsg: "Bonnes promotions occasionnelles autour des Fêtes.",
    offMsg: "Hors temps des sucres : prix réguliers plus élevés — fais des réserves au printemps !",
  },
  {
    pattern: /\b(steak|bavette|bifteck|saucisses? bbq|cotes? levees?|burger)\b/,
    label: "Coupes BBQ",
    emoji: "🔥",
    peakMonths: [5, 6, 7, 8],
    goodMonths: [9],
    peakMsg: "Saison du BBQ au Québec (mai–août) : les grandes épiceries multiplient les prix d'appel sur les steaks et saucisses !",
    goodMsg: "Fin de saison BBQ encore propice aux rabais.",
    offMsg: "En automne/hiver, les rôtis mijotés sont habituellement plus avantageux que les coupes BBQ.",
  },
  {
    pattern: /\bcreme glacee\b|\bsorbet\b/,
    label: "Crème glacée",
    emoji: "🍨",
    peakMonths: [5, 6, 7, 8],
    goodMonths: [4, 9],
    peakMsg: "Pleine saison estivale : les bacs de crème glacée tombent régulièrement à 2,99 $–3,99 $ !",
    goodMsg: "Premiers ou derniers spéciaux de la saison.",
    offMsg: "Moins de promotions en hiver (sauf bûches et desserts des Fêtes en décembre).",
  },
  {
    pattern: /\b(soupe|bouillon|chocolat chaud|gruau|avoine)\b/,
    label: "Réconfort d'hiver",
    emoji: "🍲",
    peakMonths: [10, 11, 12, 1, 2],
    goodMonths: [3, 9],
    peakMsg: "Saison froide au Québec : gros rabais circulaires sur les bouillons, soupes et gruaux !",
    goodMsg: "Promotions régulières de mi-saison.",
    offMsg: "Moins mis de l'avant en plein été.",
  },
];

/**
 * Evaluates Quebec seasonal price cycle for a product for a given month (1..12).
 */
export function getProductSeasonality(
  name: string,
  month1To12: number = new Date().getMonth() + 1
): ProductSeasonalityInfo | null {
  const norm = normalizeSearchText(name);
  if (!norm) return null;

  const month = ((((Math.round(month1To12) - 1) % 12) + 12) % 12) + 1;

  for (const rule of SEASONAL_RULES) {
    if (rule.exclude && rule.exclude.test(norm)) continue;
    if (!rule.pattern.test(norm)) continue;

    const bestMonths = rule.peakMonths.map((m) => getFrenchMonthName(m));
    if (rule.peakMonths.includes(month)) {
      return {
        productLabel: rule.label,
        emoji: rule.emoji,
        status: "peak_season",
        statusLabel: "🌱 Pleine saison QC",
        bestMonths,
        message: rule.peakMsg,
      };
    }
    if (rule.goodMonths.includes(month)) {
      return {
        productLabel: rule.label,
        emoji: rule.emoji,
        status: "good_season",
        statusLabel: "☀️ Bonne période",
        bestMonths,
        message: rule.goodMsg,
      };
    }
    return {
      productLabel: rule.label,
      emoji: rule.emoji,
      status: "off_season",
      statusLabel: "❄️ Hors saison QC",
      bestMonths,
      message: rule.offMsg,
    };
  }

  return null;
}

const MONTHLY_HIGHLIGHTS_MAP: Record<number, MonthlyQcHighlight[]> = {
  1: [
    { query: "Clémentines", label: "Clémentines & oranges", emoji: "🍊", reason: "Pic agrumes d'hiver", tag: "Prix plancher" },
    { query: "Pommes", label: "Pommes du Québec", emoji: "🍎", reason: "Entrepôt local économique", tag: "Récolte QC" },
    { query: "Patates", label: "Pommes de terre & carottes", emoji: "🥔", reason: "Sacs 10 lb à petit prix", tag: "Récolte QC" },
    { query: "Rôti de bœuf", label: "Rôtis mijotés", emoji: "🥩", reason: "Rabais réconfort janvier", tag: "Saisonnier" },
    { query: "Soupe", label: "Soupes & bouillons", emoji: "🍲", reason: "Promos froid d'hiver", tag: "Prix plancher" },
    { query: "Avoine", label: "Gruau & céréales", emoji: "🥣", reason: "Spéciaux résolutions", tag: "Saisonnier" },
  ],
  2: [
    { query: "Oranges", label: "Oranges & pamplemousses", emoji: "🍊", reason: "Dernier pic agrumes", tag: "Prix plancher" },
    { query: "Ailes de poulet", label: "Ailes de poulet", emoji: "🍗", reason: "Rabais Super Bowl", tag: "Saisonnier" },
    { query: "Fromage cheddar", label: "Fromage en bloc", emoji: "🧀", reason: "Spéciaux collations & fondue", tag: "Prix plancher" },
    { query: "Avocats", label: "Avocats", emoji: "🥑", reason: "Gros rabais guacamole", tag: "Prix plancher" },
    { query: "Carottes", label: "Carottes & oignons QC", emoji: "🥕", reason: "Légumes d'entrepôt locaux", tag: "Récolte QC" },
    { query: "Chocolat", label: "Chocolat", emoji: "🍫", reason: "Promos Saint-Valentin", tag: "Saisonnier" },
  ],
  3: [
    { query: "Sirop d'érable", label: "Sirop d'érable QC", emoji: "🍁", reason: "Temps des sucres !", tag: "Récolte QC" },
    { query: "Beurre", label: "Beurre 454 g", emoji: "🧈", reason: "Guerre de prix printanière", tag: "Prix plancher" },
    { query: "Agneau", label: "Agneau", emoji: "🐑", reason: "Spéciaux printemps / Pâques", tag: "Saisonnier" },
    { query: "Œufs", label: "Œufs frais", emoji: "🥚", reason: "Promos pré-Pâques", tag: "Prix plancher" },
    { query: "Fraises", label: "Fraises importées", emoji: "🍓", reason: "Premières baisses de prix", tag: "Saisonnier" },
    { query: "Concombres", label: "Concombres de serre QC", emoji: "🥒", reason: "Production serricole locale", tag: "Récolte QC" },
  ],
  4: [
    { query: "Sirop d'érable", label: "Sirop d'érable QC", emoji: "🍁", reason: "Prix planchers 540 ml", tag: "Récolte QC" },
    { query: "Beurre", label: "Beurre 454 g", emoji: "🧈", reason: "Spéciaux Pâques", tag: "Prix plancher" },
    { query: "Agneau", label: "Agneau & rôtis", emoji: "🐑", reason: "Rabais des Fêtes du printemps", tag: "Saisonnier" },
    { query: "Dinde", label: "Dinde", emoji: "🦃", reason: "Spéciaux Pâques", tag: "Saisonnier" },
    { query: "Asperges", label: "Asperges", emoji: "🌿", reason: "Début des rabais printemps", tag: "Saisonnier" },
    { query: "Tomates", label: "Tomates de serre QC", emoji: "🍅", reason: "Serres du Québec abondantes", tag: "Récolte QC" },
  ],
  5: [
    { query: "Asperges", label: "Asperges du Québec", emoji: "🌿", reason: "Pleine récolte locale !", tag: "Récolte QC" },
    { query: "Homard", label: "Homard & crabe QC", emoji: "🦞", reason: "Pêche printanière = prix plancher", tag: "Récolte QC" },
    { query: "Steak", label: "Steaks & coupes BBQ", emoji: "🔥", reason: "Lancement saison BBQ", tag: "Saisonnier" },
    { query: "Saucisses", label: "Saucisses BBQ", emoji: "🌭", reason: "Promos Fête des Patriotes", tag: "Prix plancher" },
    { query: "Crème glacée", label: "Crème glacée", emoji: "🍨", reason: "Premiers spéciaux d'été", tag: "Prix plancher" },
    { query: "Laitue", label: "Laitues & radis QC", emoji: "🥬", reason: "Arrivage maraîcher local", tag: "Récolte QC" },
  ],
  6: [
    { query: "Fraises", label: "Fraises du Québec", emoji: "🍓", reason: "Début pleine récolte QC !", tag: "Récolte QC" },
    { query: "Homard", label: "Homard & crabe QC", emoji: "🦞", reason: "Fin de pêche à petit prix", tag: "Récolte QC" },
    { query: "Asperges", label: "Asperges du Québec", emoji: "🌿", reason: "Dernières semaines locales", tag: "Récolte QC" },
    { query: "Brocoli", label: "Brocoli & laitue QC", emoji: "🥦", reason: "Abondance maraîchère", tag: "Récolte QC" },
    { query: "Steak", label: "Steaks & côtes BBQ", emoji: "🔥", reason: "Spéciaux Saint-Jean", tag: "Prix plancher" },
    { query: "Cerises", label: "Cerises & melons", emoji: "🍒", reason: "Pic estival", tag: "Saisonnier" },
  ],
  7: [
    { query: "Fraises", label: "Fraises du Québec", emoji: "🍓", reason: "Prix plancher de l'année", tag: "Récolte QC" },
    { query: "Bleuets", label: "Bleuets & framboises QC", emoji: "🫐", reason: "Pleine récolte — à congeler !", tag: "Récolte QC" },
    { query: "Maïs", label: "Maïs sucré QC", emoji: "🌽", reason: "Premiers blés d'Inde locaux", tag: "Récolte QC" },
    { query: "Tomates", label: "Tomates & concombres QC", emoji: "🍅", reason: "Récolte des champs", tag: "Récolte QC" },
    { query: "Poitrine de poulet", label: "Poulet BBQ", emoji: "🍗", reason: "Prix d'appel estivaux", tag: "Prix plancher" },
    { query: "Crème glacée", label: "Crème glacée", emoji: "🍨", reason: "Rabais canicule", tag: "Prix plancher" },
  ],
  8: [
    { query: "Maïs", label: "Blé d'Inde du Québec", emoji: "🌽", reason: "Épis à prix mini !", tag: "Récolte QC" },
    { query: "Bleuets", label: "Bleuets du Lac-Saint-Jean", emoji: "🫐", reason: "Pleine récolte d'août", tag: "Récolte QC" },
    { query: "Poivrons", label: "Poivrons & tomates QC", emoji: "🫑", reason: "Abondance locale", tag: "Récolte QC" },
    { query: "Pêches", label: "Pêches & nectarines", emoji: "🍑", reason: "Pic saisonnier", tag: "Prix plancher" },
    { query: "Brocoli", label: "Brocoli & chou-fleur QC", emoji: "🥦", reason: "Récolte du Québec", tag: "Récolte QC" },
    { query: "Pain", label: "Collations & pains rentrée", emoji: "🥖", reason: "Spéciaux boîtes à lunch", tag: "Saisonnier" },
  ],
  9: [
    { query: "Pommes", label: "Pommes du Québec", emoji: "🍎", reason: "Nouvelle récolte — sacs 4-5 lb !", tag: "Récolte QC" },
    { query: "Courges", label: "Courges & citrouilles QC", emoji: "🎃", reason: "Arrivage d'automne", tag: "Récolte QC" },
    { query: "Patates", label: "Pommes de terre QC", emoji: "🥔", reason: "Récolte fraîche à petit prix", tag: "Récolte QC" },
    { query: "Carottes", label: "Carottes & oignons QC", emoji: "🥕", reason: "Sacs 5 lb en spécial", tag: "Récolte QC" },
    { query: "Yogourt", label: "Yogourt & fromages lunch", emoji: "🧀", reason: "Promos rentrée scolaire", tag: "Saisonnier" },
    { query: "Maïs", label: "Derniers maïs sucrés QC", emoji: "🌽", reason: "Fin de récolte locale", tag: "Récolte QC" },
  ],
  10: [
    { query: "Pommes", label: "Pommes du Québec", emoji: "🍎", reason: "Prix plancher d'octobre", tag: "Récolte QC" },
    { query: "Courges", label: "Courges du Québec", emoji: "🎃", reason: "Soupes et rôtis d'automne", tag: "Récolte QC" },
    { query: "Dinde", label: "Dinde entière", emoji: "🦃", reason: "Spéciaux Action de grâce", tag: "Prix plancher" },
    { query: "Patates", label: "Patates, carottes & choux", emoji: "🥔", reason: "Récolte racines QC", tag: "Récolte QC" },
    { query: "Bouillon", label: "Soupes & bouillons", emoji: "🍲", reason: "Début saison mijotés", tag: "Saisonnier" },
    { query: "Chocolat", label: "Chocolat & bonbons", emoji: "🍫", reason: "Promos Halloween", tag: "Saisonnier" },
  ],
  11: [
    { query: "Beurre", label: "Beurre 454 g", emoji: "🧈", reason: "Rabais pâtisseries des Fêtes !", tag: "Prix plancher" },
    { query: "Clémentines", label: "Clémentines en caisse", emoji: "🍊", reason: "Arrivage d'hiver à bas prix", tag: "Saisonnier" },
    { query: "Pommes", label: "Pommes & courges QC", emoji: "🍎", reason: "Réserves d'automne locales", tag: "Récolte QC" },
    { query: "Farine", label: "Farine, sucre & chocolat", emoji: "🍪", reason: "Spéciaux cuisine des Fêtes", tag: "Prix plancher" },
    { query: "Café", label: "Café moulu / grains", emoji: "☕", reason: "Promos Vendredi fou", tag: "Saisonnier" },
    { query: "Bœuf haché", label: "Viandes à mijoter", emoji: "🥩", reason: "Spéciaux ragoûts & tourtières", tag: "Saisonnier" },
  ],
  12: [
    { query: "Beurre", label: "Beurre 454 g", emoji: "🧈", reason: "Prix plancher des Fêtes !", tag: "Prix plancher" },
    { query: "Dinde", label: "Dinde & rôtis des Fêtes", emoji: "🦃", reason: "Meilleurs prix de l'année", tag: "Prix plancher" },
    { query: "Clémentines", label: "Clémentines & oranges", emoji: "🍊", reason: "Pleine saison agrumes", tag: "Saisonnier" },
    { query: "Fromage", label: "Fromages fins & cheddar", emoji: "🧀", reason: "Spéciaux plateaux à recevoir", tag: "Saisonnier" },
    { query: "Saumon", label: "Saumon & crevettes", emoji: "🐟", reason: "Promos réveillon", tag: "Saisonnier" },
    { query: "Chocolat", label: "Chocolat & desserts", emoji: "🍫", reason: "Spéciaux Fêtes & Boxing Day", tag: "Saisonnier" },
  ],
};

/**
 * Returns the top 6 Quebec seasonal highlights for a given month (1..12).
 */
export function getMonthlyQcHighlights(
  month1To12: number = new Date().getMonth() + 1
): { month: number; monthName: string; highlights: MonthlyQcHighlight[] } {
  const month = ((((Math.round(month1To12) - 1) % 12) + 12) % 12) + 1;
  return {
    month,
    monthName: getFrenchMonthName(month),
    highlights: MONTHLY_HIGHLIGHTS_MAP[month] ?? MONTHLY_HIGHLIGHTS_MAP[1],
  };
}
