import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyProductIdentity, evaluateProductMatch, type ProductMatchInput } from "../product-matcher";
import { isStrictlyRelevantToQuery } from "../query-relevance";
import { REFINEMENT_LABELS } from "../compare-view";
import { buildRefinementSteps, classifyItemAttributes } from "../search-taxonomy";
import type { FlyerItem, GroceryAisle, NormalizedUnitInfo } from "../types";

/**
 * Audit du 7 déc. 2026 — §5 « Appariement de produits et comparaisons ».
 * Offres RÉELLES de la semaine du 3 au 9 déc. 2026 (fiches Flipp détaillées, code postal H2X1Y4) :
 * chaque mauvais exemple du rapport a été retrouvé dans la liste « Ailleurs » d'une vraie fiche
 * avant la correction (balayage /api/analytics du 8 déc.).
 */

function unit(u: Partial<NormalizedUnitInfo> & Pick<NormalizedUnitInfo, "quantity" | "rawUnit">): NormalizedUnitInfo {
  return { per100g: null, perLb: null, per100ml: null, perUnit: null, displayBadge: null, secondaryBadge: null, ...u };
}

type Offer = ProductMatchInput & { merchant: string; aisle?: GroceryAisle };

const O = {
  eggs_maxi: { merchant: "Maxi", name: "GROS OEUFS LOVO OU PRESTIGE, 18 un.", brand: "LOVO", price: 5.88, unitInfo: unit({ quantity: 18, rawUnit: "u.", perUnit: 0.33, packCount: 18 }), aisle: "Produits laitiers & œufs" },
  eggs_metro: { merchant: "Metro", name: "OEUFS BLANCS SELECTION | SELECTION WHITE EGGS", description: "Naturoeuf, Lovo, calibre gros, 18 un., choix varié", price: 5.99, unitInfo: unit({ quantity: 18, rawUnit: "u.", perUnit: 0.33, packCount: 18 }), aisle: "Produits laitiers & œufs" },
  eggs_quail: { merchant: "T&T Supermarket", name: "AROY-D ŒUFS DE CAILLE À L'EAU 425g", brand: "Aroy-D", postPriceText: "/ch", price: 2.97, unitInfo: unit({ quantity: 425, rawUnit: "g", per100g: 0.7, perLb: 3.17 }), aisle: "Boissons" },
  eggs_burnbrae_milk: { merchant: "Pharmaprix", name: "BURNBRAE NATURŒUF Œufs avec oméga-3, œufs bruns calibre gros (1 douzaine) ou NEILSON lait ultrafiltré (1 L)", description: "Produits sélectionnés", price: 4.59, unitInfo: unit({ quantity: 1000, rawUnit: "ml", per100ml: 0.46 }), aisle: "Produits laitiers & œufs" },
  eggs_liquid: { merchant: "Super C", name: "blancs d'oeufs liquides Mieux-être Naturalia | Life Smart Naturalia liquid egg whites", description: "1 kg", price: 7.49, unitInfo: unit({ quantity: 1000, rawUnit: "g", per100g: 0.75, perLb: 3.4 }), aisle: "Produits laitiers & œufs" },
  eggs_bonichoix: { merchant: "Marché Bonichoix", name: "ŒUFS BLANCS LOVO OU BURNBRAE", brand: "LOVO | BURNBRAE", description: "Calibre gros 18", price: 5.99, unitInfo: unit({ quantity: 18, rawUnit: "u.", perUnit: 0.33, packCount: 18 }), aisle: "Produits laitiers & œufs" },
  soup_iga: { merchant: "IGA", name: "SOUPE CAMPBELL'S", brand: "Campbell's", description: "Crème de champignons, Poulet et nouilles, Tomates, Tomates grand-mère, Tomates épicées, Légumes 284 mL", price: 0.88, unitInfo: unit({ quantity: 284, rawUnit: "ml", per100ml: 0.31 }), aisle: "Garde-manger" },
  soup_superc: { merchant: "Super C", name: "soupe Campbell's | Campbell's soup", description: "284 ml, choix varié", price: 1.25, unitInfo: unit({ quantity: 284, rawUnit: "ml", per100ml: 0.44 }), aisle: "Garde-manger" },
  soup_aylmer: { merchant: "Provigo", name: "SOUPE CONDENSÉE AYLMER | AYLMER CONDENSED SOUP, 284 ML", brand: "Aylmer", description: "CERTAINES VARIÉTÉS", price: 0.67, unitInfo: unit({ quantity: 284, rawUnit: "ml", per100ml: 0.24 }), aisle: "Garde-manger" },
  tuna_tigre: { merchant: "Tigre Géant", name: "Thon en conserve Clover Leaf", brand: "Clover Leaf", description: "Assort., 70 à 100 g #303773", saleStory: "ÉCONOMISEZ 46 %", postPriceText: "CH.", price: 1, unitInfo: unit({ quantity: 70, rawUnit: "g", per100g: 1.43, perLb: 6.48 }), aisle: "Garde-manger" },
  tuna_pharmaprix: { merchant: "Pharmaprix", name: "Thon en conserve", brand: "Simple Truth", description: "(85 g - 170 g) Produits sélectionnés", price: 1.5, unitInfo: unit({ quantity: 85, rawUnit: "g", per100g: 1.76, perLb: 8 }), aisle: "Garde-manger" },
  apples_iga: { merchant: "IGA", name: "POMMES CORTLAND", description: "Produit du Québec Canada no 1", price: 6, unitInfo: null, aisle: "Fruits & légumes" },
  apples_maxi: { merchant: "Maxi", name: "POMMES CORTLAND, EMPIRE OU MCINTOSH DÉLICES DU MARCHÉ, sac de 4 lb", brand: "DÉLICES DU MARCHÉ", description: "produit du Québec, catégorie Canada de fantasie", price: 3.48, unitInfo: unit({ quantity: 1814, rawUnit: "g", per100g: 0.19, perLb: 0.87 }), aisle: "Fruits & légumes" },
  apple_pastry: { merchant: "Les aliments M&M", name: "Fines fleurs aux pommes et au caramel", description: "2 PORTIONS | 230 g", saleStory: "rabais de 1$", postPriceText: "Plus taxes", price: 3.99, unitInfo: unit({ quantity: 230, rawUnit: "g", per100g: 1.73, perLb: 7.87 }), aisle: "Fruits & légumes" },
  raclette_superc: { merchant: "Super C", name: "duo de fromages à raclette Irrésistible | Irrésistible raclette cheese duo", brand: "Irresistible", description: "300 g", price: 10, unitInfo: unit({ quantity: 300, rawUnit: "g", per100g: 3.33, perLb: 15.12 }), aisle: "Produits laitiers & œufs" },
  raclette_metro: { merchant: "Metro", name: "DUO DE FROMAGE À RACLETTE IRRÉSISTIBLE | IRRÉSISTIBLE RACLETTE CHEESE", description: "300 g", price: 12.99, unitInfo: unit({ quantity: 300, rawUnit: "g", per100g: 4.33, perLb: 19.64 }), aisle: "Produits laitiers & œufs" },
  feta_maxi: { merchant: "Maxi", name: "FROMAGE FETA 375 G OU EMBALLAGE DUO 240/280 G TRE STELLE | CHEESE", brand: "TRE STELLE®", description: "certaines variétés selected varieties", price: 7, unitInfo: unit({ quantity: 375, rawUnit: "g", per100g: 1.87, perLb: 8.47 }), aisle: "Produits laitiers & œufs" },
  coffee_metro: { merchant: "Metro", name: "CAFÉ MOULU IRRÉSISTIBLE | IRRÉSISTIBLE GROUND COFFEE", description: "925 g, choix varié", price: 19.99, unitInfo: unit({ quantity: 925, rawUnit: "g", per100g: 2.16, perLb: 9.8 }), aisle: "Boissons" },
  coffee_folgers: { merchant: "Marché Bonichoix", name: "CAFÉ MOULU FOLGERS", brand: "Folgers", description: "816 g Rég. 23,99$ à 24,49$", price: 20.99, unitInfo: unit({ quantity: 816, rawUnit: "g", per100g: 2.57, perLb: 11.67 }), aisle: "Boissons" },
  honey_coffee_adonis: { merchant: "Adonis", name: "miel de fleurs sauvages Cedar ou café moulu original Maatouk | Cedar wild flower honey or Maatouk ground coffee original", brand: "Cedar | Maatouk", description: "450 g, 1 kg reg. de 10,99 à 13,99", saleStory: "JUSQU'À 29% DE RABAIS", price: 9.99, unitInfo: unit({ quantity: 450, rawUnit: "g", per100g: 2.22, perLb: 10.07 }), aisle: "Garde-manger" },
  coffee_beans_william: { merchant: "Metro", name: "CAFÉ EN GRAINS CAFÉ WILLIAM | CAFÉ WILLIAM COFFEE BEANS", description: "575-800 g, moulu 700 g, capsules de café K-Cup 24 un., choix varié", price: 20.99, unitInfo: unit({ quantity: 575, rawUnit: "g", per100g: 3.65, perLb: 16.56 }), aisle: "Boissons" },
  coffee_pods_agga: { merchant: "Metro", name: "CAPSULES DE CAFÉ AGGA | AGGA COFFEE PODS", description: "10 un., Tim Horton's mélange à chocolat chaud 450-500 g, choix varié", price: 6.99, unitInfo: unit({ quantity: 450, rawUnit: "g", per100g: 1.55, perLb: 7.05 }), aisle: "Boissons" },
  coffee_buche: { merchant: "Metro", name: "BÛCHE LIMONCELLO, BÛCHE PRALINÉE AU CAFÉ, BÛCHE TRIPLE CHOCOLAT", price: 29.99, unitInfo: null, aisle: "Garde-manger" },
  flour_iga: { merchant: "IGA", name: "FARINE ROBIN HOOD", brand: "Robin Hood", description: "10 kg Rég. 19,99$ à 20,99$", price: 11.97, unitInfo: unit({ quantity: 10000, rawUnit: "g", per100g: 0.12, perLb: 0.54 }), aisle: "Garde-manger" },
  flour_provigo: { merchant: "Provigo", name: "FARINE TOUT USAGE ROBIN HOOD OU FIVE ROSES, 10 KG | ROBIN HOOD OR FIVE ROSES ALL PURPOSE FLOUR", brand: "Robin Hood", description: "FORMAT CLUB", price: 12, unitInfo: unit({ quantity: 10000, rawUnit: "g", per100g: 0.12, perLb: 0.54 }), aisle: "Garde-manger" },
  flour_corn: { merchant: "Marche Salaberry", name: "MAGANJO FARINE DE MAÏS", brand: "MAGANJO", description: "5kg", postPriceText: "/CH", price: 18.99, unitInfo: unit({ quantity: 5000, rawUnit: "g", per100g: 0.38, perLb: 1.72 }), aisle: "Garde-manger" },
  flour_masa: { merchant: "Marche Salaberry", name: "MASARICA FARINE DE MAÏS", brand: "Goya", description: "1.8kg", postPriceText: "/CH", price: 4.79, unitInfo: unit({ quantity: 1800, rawUnit: "g", per100g: 0.27, perLb: 1.21 }), aisle: "Garde-manger" },
  flour_cassava: { merchant: "Marche Salaberry", name: "AKIWACU FARINE DE MANIOC", brand: "Akiwacu", description: "1kg", postPriceText: "/CH", price: 5.99, unitInfo: unit({ quantity: 1000, rawUnit: "g", per100g: 0.6, perLb: 2.72 }), aisle: "Garde-manger" },
  flour_selection: { merchant: "Metro", name: "FARINE SELECTION | SELECTION FLOUR", description: "2,5 kg, choix varié", price: 3.99, unitInfo: unit({ quantity: 2500, rawUnit: "g", per100g: 0.16, perLb: 0.72 }), aisle: "Garde-manger" },
  icecream_metro: { merchant: "Metro", name: "CRÈME GLACÉE IRRÉSISTIBLE | IRRESISTBLE ICE CREAM", description: "1,5 L, choix varié", price: 5.44, unitInfo: unit({ quantity: 1500, rawUnit: "ml", per100ml: 0.36 }), aisle: "Surgelés" },
  icecream_walmart: { merchant: "Walmart", name: "Contenant de crème glacée à la vanille Great Value", brand: "Great Value", description: "# 30663068", price: 4.68, unitInfo: null, aisle: "Surgelés" },
  icecream_magnum: { merchant: "Supermarche PA", name: "BARRES DE CRÈME GLACÉE (CHOCOLAT BLANC) MAGNUM | White Chocolate Ice Cream Bars", brand: "Magnum", description: "3x100ml", price: 2.99, unitInfo: unit({ quantity: 300, rawUnit: "ml", per100ml: 1, packCount: 3 }), aisle: "Surgelés" },
  icecream_pc_bars: { merchant: "Pharmaprix", name: "PC PLEINES DE Barres de crème glacée au tiramisu", brand: "PC", postPriceText: "+ taxes", price: 5, unitInfo: null, aisle: "Surgelés" },
  icecream_panache_lot: { merchant: "Les Marchés Tradition", name: "BARRES DE CRÈME GLACÉE PANACHE (6 x 55 ou 4 x 72 mL) OU CRÈME GLACÉE PANACHE (1 L)", brand: "Panache", description: "Sélection variée Rég. 7,49$ à 7,79$", postPriceText: "+tx", price: 4.44, unitInfo: unit({ quantity: 288, rawUnit: "ml", per100ml: 1.54, packCount: 4 }), aisle: "Surgelés" },
  ptitqc_lot_iga: { merchant: "IGA", name: "P'TIT QUÉBEC FROMAGE (400g), FROMAGE RÂpé (300 ou 320 g) OU PRODUIT DE FROMAGE PHILADELPHIA (340 g)", brand: "P'Tit Quebec", description: "Reg. 7,79 à 9,29$", price: 4.97, unitInfo: unit({ quantity: 400, rawUnit: "g", per100g: 1.24, perLb: 5.64 }), aisle: "Produits laitiers & œufs" },
  ptitqc_block_iga: { merchant: "IGA", name: "FROMAGE P'TIT QUÉBEC", brand: "P'Tit Quebec", price: 4.97, unitInfo: null, aisle: "Produits laitiers & œufs" },
  ptitqc_walmart: { merchant: "Walmart", name: "Fromage P'tit Québec en bloc 400 g", brand: "P'Tit Quebec", description: "Chac. Variétés sélectionnées. N° 30795766", saleStory: "Chute de prix", price: 5.48, unitInfo: unit({ quantity: 400, rawUnit: "g", per100g: 1.37, perLb: 6.21 }), aisle: "Produits laitiers & œufs" },
  cream_cheese_metro: { merchant: "Metro", name: "FROMAGE À LA CRÈME PHILADELPHIA | PHILADELPHIA CREAM CHEESE", description: "277-520 g, choix varié", price: 3.97, unitInfo: unit({ quantity: 277, rawUnit: "g", per100g: 1.43, perLb: 6.5 }), aisle: "Produits laitiers & œufs" },
  cream_cheese_walmart: { merchant: "Walmart", name: "Fromage à la crème Philadelphia original", brand: "PHILADELPHIA", description: "Chac. 340 g N° 30091000.", price: 6.48, unitInfo: unit({ quantity: 340, rawUnit: "g", per100g: 1.91, perLb: 8.64 }), aisle: "Produits laitiers & œufs" },
  cheezwhiz_pasquier: { merchant: "Pasquier", name: "Cheez Whiz «Kraft», 450g, Fromage à la crème, Fouetté ou Trempettes «Philadelphia» 227 g / 250 g", brand: "Kraft | Philadelphia", postPriceText: "/ch", price: 4.49, unitInfo: unit({ quantity: 450, rawUnit: "g", per100g: 1, perLb: 4.53 }), aisle: "Produits laitiers & œufs" },
  cheezwhiz_maxi: { merchant: "Maxi", name: "PRODUIT DE FROMAGE FONDU EXTRA CHEDDAR 390 G OU TARTINADE DE FROMAGE CHEEZ WHIZ 450 G KRAFT | PROCESSED CHEESE PRODUCT OR SPREAD", brand: "Kraft", description: "certaines variétés selected varieties", price: 3.99, unitInfo: unit({ quantity: 390, rawUnit: "g", per100g: 1.02, perLb: 4.64 }), aisle: "Garde-manger" },
  ricotta_vieenvert: { merchant: "Vie En Vert", name: "Saputo Ricotta Fromage", brand: "Saputo", description: "400g", postPriceText: "CH", price: 3.49, unitInfo: unit({ quantity: 400, rawUnit: "g", per100g: 0.87, perLb: 3.96 }), aisle: "Produits laitiers & œufs" },
  cottage_dip_maxi: { merchant: "Maxi", name: "TREMPETTES AU FROMAGE COTTAGE PC MENU BLEU | COTTAGE CHEESE DIP 200 G", brand: "PC", description: "certaines variétés selected varieties", price: 3.5, unitInfo: unit({ quantity: 200, rawUnit: "g", per100g: 1.75, perLb: 7.94 }), aisle: "Produits laitiers & œufs" },
  emmental_pa: { merchant: "Supermarche PA", name: "FROMAGE EMMENTAL SUISSE | Cheese", brand: "Emmentaler", postPriceText: "/100g", price: 2.99, unitInfo: unit({ quantity: 100, rawUnit: "g", per100g: 2.99, perLb: 13.56, pricedPer: "100g" }), aisle: "Produits laitiers & œufs" },
  cheddar_mayrand: { merchant: "Mayrand", name: "Fromage cheddar", brand: "Armstrong", description: "Armstrong 400 g Voir variétés", saleStory: "3$ de rabais", price: 5.99, unitInfo: unit({ quantity: 400, rawUnit: "g", per100g: 1.5, perLb: 6.79 }), aisle: "Produits laitiers & œufs" },
  blueberries_iga: { merchant: "IGA", name: "BLEUETS", description: "Produit du Pérou 170 g", price: 4.99, unitInfo: unit({ quantity: 170, rawUnit: "g", per100g: 2.94, perLb: 13.31 }), aisle: "Fruits & légumes" },
  blueberries_provigo: { merchant: "Provigo", name: "BLEUETS | BLUEBERRIES, 340 G", description: "PRODUIT DU PÉROU", price: 7, unitInfo: unit({ quantity: 340, rawUnit: "g", per100g: 2.06, perLb: 9.34 }), aisle: "Fruits & légumes" },
  blueberry_muffins_pharmaprix: { merchant: "Pharmaprix", name: "PC Muffins protéinés aux bleuets ou à la banane", brand: "PC", description: "(4) Produits sélectionnés", postPriceText: "+ taxes", price: 6, unitInfo: null, aisle: "Boulangerie" },
  blueberry_muffins_maxi: { merchant: "Maxi", name: "MUFFINS PROTÉINÉS AUX BLEUETS OU AUX BANANES ET AUX BRISURES DE CHOCOLAT PC | BLUEBERRY OR BANANA CHOCOLATE CHIP PROTEIN MUFFINS 4 UN.", brand: "PC", postPriceText: "+tx", price: 6, unitInfo: unit({ quantity: 4, rawUnit: "u.", perUnit: 1.5, packCount: 4 }), aisle: "Garde-manger" },
  raspberries_maxi: { merchant: "Maxi", name: "FRAMBOISES, 170 g", description: "produit du Mexique", price: 1.98, unitInfo: unit({ quantity: 170, rawUnit: "g", per100g: 1.16, perLb: 5.28 }), aisle: "Fruits & légumes" },
  raspberries_provigo: { merchant: "Provigo", name: "FRAMBOISES | RASPBERRIES, 170 G", description: "PRODUIT DU MEXIQUE OU DES É.-U.", price: 2, unitInfo: unit({ quantity: 170, rawUnit: "g", per100g: 1.18, perLb: 5.34 }), aisle: "Fruits & légumes" },
  raspberries_iga: { merchant: "IGA", name: "FRAMBOISES DRISCOLL'S", brand: "Driscoll's", description: "Produit du Mexique ou des États-Unis (340 g)", price: 3.99, unitInfo: unit({ quantity: 340, rawUnit: "g", per100g: 1.17, perLb: 5.32 }), aisle: "Fruits & légumes" },
  raspberry_water_provigo: { merchant: "Provigo", name: "EAU PÉTILLANTE FRAMBOISE ET HIBISCUS PC MENU BLEU | PC® BLUE MENU™ RASPBERRY HIBISCUS SPARKLING WATER, 12X355 ML", description: "CONSIGNE, TAXES APPLICABLES", price: 5.75, unitInfo: unit({ quantity: 4260, rawUnit: "ml", per100ml: 0.13, packCount: 12 }), aisle: "Boissons" },
  raspberry_croissant_adonis: { merchant: "Adonis", name: "CROISSANT FOURRÉ AUX FRAMBOISES", description: "4 UN.", price: 7.99, unitInfo: unit({ quantity: 4, rawUnit: "u.", perUnit: 2, packCount: 4 }), aisle: "Boulangerie" },
  shrimp_superc: { merchant: "Super C", name: "crevettes papillons Irrésistible | Irrésistible butterflied shrimp surgelées, ail et fines herbes", brand: "Irresistible", description: "340 g", price: 11.99, unitInfo: unit({ quantity: 340, rawUnit: "g", per100g: 3.53, perLb: 16 }), aisle: "Surgelés" },
  shrimp_bonichoix: { merchant: "Marché Bonichoix", name: "CREVETTES BLANCHES SURGELÉES COMPLIMENTS", brand: "Compliments", description: "Grosseur 31-40 Size 340 g", price: 8.99, unitInfo: unit({ quantity: 340, rawUnit: "g", per100g: 2.64, perLb: 11.99 }), aisle: "Surgelés" },
  shrimp_fish_lot_iga: { merchant: "IGA", name: "FILETS, BÂTONNETS DE POISSON OU CREVETTES PANÉS SURGELÉS BLUE WATER", brand: "Blue Water", description: "261 à 500 g Selection variée", price: 9.99, unitInfo: unit({ quantity: 261, rawUnit: "g", per100g: 3.83, perLb: 17.36 }), aisle: "Surgelés" },
  shredded_superc: { merchant: "Super C", name: "fromage râpé Mozzarellissima Saputo | Saputo Mozzarellissima shredded cheese", description: "1 kg, choix varié", price: 14.99, unitInfo: unit({ quantity: 1000, rawUnit: "g", per100g: 1.5, perLb: 6.8 }), aisle: "Produits laitiers & œufs" },
  shredded_saputo: { merchant: "MarchesTAU", name: "FROMAGE RÂPÉ SAPUTO", brand: "Saputo", description: "320 G", saleStory: "ECONOMISEZ 2.7 SAVE 4.50$", price: 5.99, unitInfo: unit({ quantity: 320, rawUnit: "g", per100g: 1.87, perLb: 8.49 }), aisle: "Produits laitiers & œufs" },
  shredded_lot_pasquier: { merchant: "Pasquier", name: "Yogourt nature Oikos «Danone» 1,5kg, Fromage râpé «Armstrong» 500g, Mascarpone «Polenghi ou Saputo» 475g / 500g ou Fondue au fromage suisse «Les Réserves du Château» 400g", postPriceText: "/ch", price: 9.99, unitInfo: unit({ quantity: 1500, rawUnit: "g", per100g: 0.67, perLb: 3.02 }), aisle: "Produits laitiers & œufs" },
  beef_adonis: { merchant: "Adonis", name: "boeuf haché extra-maigre", description: "format économique 13,12/kg", saleStory: "PLUS DE 40% DE RABAIS", postPriceText: "/lb", price: 5.95, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.31, perLb: 5.95, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_metro_xlean: { merchant: "Metro", name: "BOEUF HACHÉ EXTRA-MAIGRE | EXTRA LEAN GROUND BEEF", description: "format économique | economic pack 22,02/kg reg. 10,69/lb - 23,56/kg", postPriceText: "/lb", price: 9.99, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 2.2, perLb: 9.99, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_superc_medium: { merchant: "Super C", name: "boeuf haché mi-maigre | medium ground beef", description: "format écono ECONO PACK reg. 7,49/lb - 16,51/kg", postPriceText: "/lb - 10,52$/kg", price: 4.77, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.05, perLb: 4.77, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_mayrand_medium: { merchant: "Mayrand", name: "Bœuf haché mi-maigre", description: "Frais 52239 10,12$/kg Prix rég. : 14,99$/kg", saleStory: "32% de rabais", postPriceText: "/lb", price: 4.59, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.01, perLb: 4.59, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_richelieu_lean: { merchant: "Marché Richelieu", name: "BOEUF HACHÉ MAIGRE | LEAN GROUND BEEF", description: "format économique economic pack reg. 9,79/lb ‑ 21,58/kg", saleStory: "45% de rabais", postPriceText: "/lb 11,99/kg", price: 5.44, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.2, perLb: 5.44, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_mix_intermarche: { merchant: "L'Inter-Marché International", name: "MÉLANGE DE PORC, DE BŒUF ET DE VEAU HACHÉS | GROUND PORK, BEEF AND VEAL BLEND", description: "15,41/KG", postPriceText: "LB", price: 6.99, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.54, perLb: 6.99, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_duo_pa: { merchant: "Supermarche PA", name: "DUO HACHÉ DE PORC ET BOEUF FRAIS | Fresh Ground Pork and Beef Duo", description: "15.41/Kg", postPriceText: "/lb", price: 6.99, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.54, perLb: 6.99, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  beef_beyond_walmart: { merchant: "Walmart", name: "simili-bœuf haché à base de plantes Beyond Beef 340 g", brand: "Beyond Beef", description: "Chac. Variétés sélectionnées. N° 50658151", saleStory: "Chute de prix", price: 8.98, unitInfo: unit({ quantity: 340, rawUnit: "g", per100g: 2.64, perLb: 11.98 }), aisle: "Viandes & poissons" },
  beef_naturel_tau: { merchant: "MarchesTAU", name: "FERME VALENS BOEUF HACHÉ NATUREL", brand: "FERME VALENS", description: "375 G", price: 10.99, unitInfo: unit({ quantity: 375, rawUnit: "g", per100g: 2.93, perLb: 13.29 }), aisle: "Viandes & poissons" },
  chicken_breast_ami: { merchant: "Marché Ami", name: "poitrines de poulet frais avec dos", description: "format économique 7,25/kg", saleStory: "plus de 30% de rabais", postPriceText: "/ lb", price: 3.29, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 0.73, perLb: 3.29, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  chicken_breast_maxi: { merchant: "Maxi", name: "POITRINES DE POULET", description: "désossées, sans peau, format club, fraîches 10,37/kg", postPriceText: "/lb", price: 4.98, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.1, perLb: 4.98, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  chicken_shaomai_kimphat: { merchant: "Kim Phat", name: "FROZEN SHAO MAI (CHICKEN/PORK)", brand: "Sunland", description: "SUNLAND 200 G - 8 MCX.", price: 3.29, unitInfo: unit({ quantity: 200, rawUnit: "g", per100g: 1.65, perLb: 7.46 }), aisle: "Autres" },
  chicken_ribs_wings: { merchant: "L'Inter-Marché International", name: "CÔTES LEVÉES 680 G OU AILES DE POULET 800 - 907 G PC | RIBS, WINGS OR PORK BELLY BURNT ENDS", brand: "PC", description: "SURGELES, CERTAINES VARIÉTÉS", price: 15.99, unitInfo: unit({ quantity: 800, rawUnit: "g", per100g: 2, perLb: 9.07 }), aisle: "Viandes & poissons" },
  chicken_wings_any: { merchant: "Maxi", name: "AILES DE POULET SÉPARÉES PC SIMPLEMENT BON | SPLIT CHICKEN WINGS", brand: "PC", description: "refroidi à l'air, format club, fraîches 15,17/kg air chilled, club size, fresh", postPriceText: "/lb", price: 6.88, unitInfo: unit({ quantity: 1, rawUnit: "lb", per100g: 1.52, perLb: 6.88, pricedPer: "lb" }), aisle: "Viandes & poissons" },
  mock_chicken_metro: { merchant: "Metro", name: "SIMILI POULET TRANCHÉ GASPÉSIEN | GASPÉSIEN SLICED MOCK CHICKEN", description: "bologne, pepperoni, salami, 200 g, choix varié", price: 5.99, unitInfo: unit({ quantity: 200, rawUnit: "g", per100g: 3, perLb: 13.59 }), aisle: "Viandes & poissons" },
} satisfies Record<string, Offer>;

type Key = keyof typeof O;

function match(target: Key, candidate: Key) {
  return evaluateProductMatch(O[target], O[candidate]);
}

function asItem(o: Offer): FlyerItem {
  return {
    id: 1,
    flyerId: 1,
    merchant: o.merchant,
    name: o.name,
    brand: o.brand ?? null,
    description: o.description ?? null,
    saleStory: o.saleStory ?? null,
    price: o.price,
    originalPrice: null,
    priceDisplay: "",
    prePriceText: null,
    postPriceText: o.postPriceText ?? null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: o.aisle ?? "Autres",
    normalizedKey: "",
    unitInfo: o.unitInfo ?? null,
    discountPercent: null,
  };
}

/**
 * Écarté pour sa NATURE : un écart de prix ne suffit pas (le même article moins cher ou plus cher
 * reviendrait la semaine suivante).
 */
function assertNotComparable(target: Key, candidate: Key, opts: { anyReason?: boolean } = {}) {
  const r = match(target, candidate);
  assert.equal(r.compatible, false, `${O[candidate].name} ne doit pas être « le même produit » que ${O[target].name} (${r.reason})`);
  if (!opts.anyReason) {
    assert.notEqual(r.reason, "outside_price_or_unit_fence", `${O[candidate].name} : écarté seulement pour son prix`);
  }
}

function assertComparable(target: Key, candidate: Key) {
  const r = match(target, candidate);
  assert.equal(r.compatible, true, `${O[candidate].name} doit rester comparable à ${O[target].name} (${r.reason})`);
}

describe("Audit §5.1 — les 12 exemples du rapport ne sont plus « le même produit ailleurs »", () => {
  it("1. Œufs Maxi : pas le lot Pharmaprix « œufs Burnbrae OU lait Neilson 1 L »", () => {
    assertNotComparable("eggs_maxi", "eggs_burnbrae_milk");
  });
  it("2. Soupe Campbell's IGA : pas de thon en conserve (Tigre Géant, Pharmaprix)", () => {
    assertNotComparable("soup_iga", "tuna_tigre");
    assertNotComparable("soup_iga", "tuna_pharmaprix");
  });
  it("3. Pommes IGA : pas la pâtisserie « Fines fleurs aux pommes » (M&M)", () => {
    assertNotComparable("apples_iga", "apple_pastry");
  });
  it("4. Duo raclette Super C : pas la feta Maxi", () => {
    assertNotComparable("raclette_superc", "feta_maxi");
  });
  it("5. Café Metro : pas le lot Adonis « miel OU café »", () => {
    assertNotComparable("coffee_metro", "honey_coffee_adonis");
  });
  it("6. Farine Robin Hood IGA : pas la farine de maïs (Marche Salaberry)", () => {
    // Farine de maïs MASARICA 1,8 kg : vue dans la liste « Ailleurs » de la farine Robin Hood IGA le 8 déc.
    assertNotComparable("flour_iga", "flour_masa");
    assertNotComparable("flour_iga", "flour_corn", { anyReason: true });
    assertNotComparable("flour_selection", "flour_corn");
    // L'exemple exact du rapport : farine de manioc (Marche Salaberry).
    assertNotComparable("flour_selection", "flour_cassava", { anyReason: true });
    // Même écart de prix au 100 g que la farine de manioc (0,50 $ contre 0,60 $) : seule la sorte les sépare.
    const wheatAtCassavaPrice = { ...O.flour_selection, price: 12.49, unitInfo: unit({ quantity: 2500, rawUnit: "g", per100g: 0.5, perLb: 2.27 }) };
    const r = evaluateProductMatch(wheatAtCassavaPrice, O.flour_cassava);
    assert.equal(r.compatible, false, r.reason);
    assert.match(r.reason, /^kind_mismatch/);
  });
  it("7. Crème glacée en bac : pas de barres glacées, ni le lot « barres OU bac »", () => {
    assertNotComparable("icecream_metro", "icecream_magnum");
    assertNotComparable("icecream_metro", "icecream_pc_bars");
    assertNotComparable("icecream_metro", "icecream_panache_lot");
  });
  it("8. P'tit Québec (lot IGA) et Cheez Whiz : pas de fromage à la crème", () => {
    assertNotComparable("ptitqc_lot_iga", "cream_cheese_metro");
    assertNotComparable("cheezwhiz_pasquier", "cream_cheese_metro");
  });
  it("9. Bleuets : pas de muffins aux bleuets (Pharmaprix, Maxi)", () => {
    assertNotComparable("blueberries_iga", "blueberry_muffins_pharmaprix");
    assertNotComparable("blueberries_iga", "blueberry_muffins_maxi");
  });
  it("10. Framboises : pas d'eau pétillante framboise, ni de croissant aux framboises", () => {
    assertNotComparable("raspberries_iga", "raspberry_water_provigo");
    assertNotComparable("raspberries_iga", "raspberry_croissant_adonis");
  });
  it("11. Crevettes : pas de rouleaux de printemps ni de crevettes séchées (textes du rapport)", () => {
    const g = (quantity: number, price: number) => unit({ quantity, rawUnit: "g", per100g: Math.round((price / quantity) * 10000) / 100 });
    const rawShrimp: Offer = { merchant: "Kim Phat", name: "CREVETTES CRUES DÉCORTIQUÉES", price: 8.99, unitInfo: g(340, 8.99) };
    const springRolls: Offer = { merchant: "Kim Phat", name: "ROULEAUX DE PRINTEMPS AUX CREVETTES SURGELÉS", price: 7.99, unitInfo: g(340, 7.99) };
    const dried: Offer = { merchant: "Kim Phat", name: "CREVETTES SÉCHÉES", price: 7.99, unitInfo: g(340, 7.99) };
    for (const [target, cand] of [[O.shrimp_bonichoix, springRolls], [rawShrimp, dried]] as const) {
      const r = evaluateProductMatch(target, cand);
      assert.equal(r.compatible, false, `${cand.name} (${r.reason})`);
      assert.notEqual(r.reason, "outside_price_or_unit_fence");
    }
    assert.equal(evaluateProductMatch(rawShrimp, O.shrimp_bonichoix).reason.startsWith("prep_mismatch"), true);
  });
  it("12. Œufs : pas d'œufs de caille, ni de blancs d'œufs liquides", () => {
    assertNotComparable("eggs_maxi", "eggs_quail");
    assertNotComparable("eggs_maxi", "eggs_liquid");
  });
  it("13. Fromage râpé : pas le lot « yogourt + fromage râpé + mascarpone + fondue »", () => {
    assertNotComparable("shredded_superc", "shredded_lot_pasquier");
  });
});

describe("Audit §5.1 — les vrais équivalents restent comparables", () => {
  it("œufs, soupes, pommes, raclette, café, farine", () => {
    assertComparable("eggs_maxi", "eggs_metro");
    assertComparable("eggs_maxi", "eggs_bonichoix");
    assertComparable("soup_iga", "soup_superc");
    assertComparable("soup_iga", "soup_aylmer");
    assertComparable("apples_iga", "apples_maxi");
    assertComparable("raclette_superc", "raclette_metro");
    assertComparable("coffee_metro", "coffee_folgers");
    assertComparable("flour_iga", "flour_provigo");
    assertComparable("flour_iga", "flour_selection");
  });
  it("crème glacée en bac, fromages, petits fruits, crevettes", () => {
    assertComparable("icecream_metro", "icecream_walmart");
    assertComparable("ptitqc_block_iga", "ptitqc_walmart");
    assertComparable("ptitqc_block_iga", "cheddar_mayrand");
    assertComparable("cream_cheese_metro", "cream_cheese_walmart");
    assertComparable("blueberries_iga", "blueberries_provigo");
    assertComparable("raspberries_maxi", "raspberries_provigo");
    assertComparable("raspberries_maxi", "raspberries_iga");
    assertComparable("shrimp_bonichoix", "shrimp_superc");
    assertComparable("shredded_superc", "shredded_saputo");
  });
  it("un lot reste comparé à son produit vedette (P'tit Québec en bloc, pas les fromages à la crème)", () => {
    assert.equal(classifyProductIdentity(O.ptitqc_lot_iga).family, "block_cheese");
    assertComparable("ptitqc_lot_iga", "ptitqc_walmart");
  });
});

describe("Audit §5.1 — même nature de produit (cas voisins trouvés dans les circulaires)", () => {
  it("fromage P'tit Québec en bloc : ni ricotta, ni trempette au cottage, ni emmental", () => {
    assertNotComparable("ptitqc_block_iga", "ricotta_vieenvert");
    assertNotComparable("ptitqc_block_iga", "cottage_dip_maxi");
    assertNotComparable("ptitqc_block_iga", "emmental_pa");
  });
  it("café en grains : pas de capsules ; café moulu : pas de bûche pralinée au café", () => {
    assertNotComparable("coffee_beans_william", "coffee_pods_agga");
    assertNotComparable("coffee_metro", "coffee_buche");
  });
  it("crevettes : pas le lot « bâtonnets de poisson OU crevettes panés »", () => {
    assertNotComparable("shrimp_superc", "shrimp_fish_lot_iga");
  });
});

describe("Audit §5.2 — aucun porc dans le bœuf haché ni le poulet", () => {
  it("fiche du bœuf haché Adonis : ni mélange porc-bœuf-veau, ni duo porc-bœuf, ni simili-bœuf végétal", () => {
    assertNotComparable("beef_adonis", "beef_mix_intermarche");
    assertNotComparable("beef_adonis", "beef_duo_pa");
    assertNotComparable("beef_adonis", "beef_beyond_walmart");
  });
  it("le simili-bœuf végétal est distingué de la viande", () => {
    const id = classifyProductIdentity(O.beef_beyond_walmart);
    assert.notEqual(id.family, "ground_beef");
    assert.equal(id.family, "plant_based_protein");
  });
  it("recherche « bœuf haché » : aucun produit contenant du porc, aucun simili végétal", () => {
    for (const k of ["beef_mix_intermarche", "beef_duo_pa", "beef_beyond_walmart"] as const) {
      assert.equal(isStrictlyRelevantToQuery(asItem(O[k]), "bœuf haché"), false, O[k].name);
    }
    for (const k of ["beef_adonis", "beef_superc_medium", "beef_naturel_tau"] as const) {
      assert.equal(isStrictlyRelevantToQuery(asItem(O[k]), "bœuf haché"), true, O[k].name);
    }
  });
  it("recherche « poulet » : ni shao mai poulet/porc, ni lot « côtes levées OU ailes de poulet »", () => {
    for (const k of ["chicken_shaomai_kimphat", "chicken_ribs_wings"] as const) {
      assert.equal(isStrictlyRelevantToQuery(asItem(O[k]), "poulet"), false, O[k].name);
    }
    for (const k of ["chicken_breast_maxi", "chicken_breast_ami", "chicken_wings_any"] as const) {
      assert.equal(isStrictlyRelevantToQuery(asItem(O[k]), "poulet"), true, O[k].name);
    }
  });
});

describe("Audit §5.3 — gras et coupes distingués", () => {
  it("fiche : un bœuf haché extra-maigre n'est pas comparé à un mi-maigre", () => {
    assertNotComparable("beef_adonis", "beef_superc_medium");
    assertNotComparable("beef_superc_medium", "beef_richelieu_lean");
    assertComparable("beef_adonis", "beef_metro_xlean");
    assertComparable("beef_superc_medium", "beef_mayrand_medium");
  });
  it("Comparer : la teneur en gras est écrite sur la carte, même quand elle n'est pas précisée", () => {
    assert.match(classifyItemAttributes(asItem(O.beef_superc_medium)).shortTag?.label ?? "", /Mi-maigre/);
    assert.match(classifyItemAttributes(asItem(O.beef_adonis)).shortTag?.label ?? "", /Extra-maigre/);
    assert.match(classifyItemAttributes(asItem(O.beef_richelieu_lean)).shortTag?.label ?? "", /Maigre/);
    assert.match(classifyItemAttributes(asItem(O.beef_naturel_tau)).shortTag?.label ?? "", /non précisé/);
  });
  it("Comparer : la question « Teneur en gras ? » couvre toutes les offres de bœuf haché", () => {
    const beef = (["beef_adonis", "beef_metro_xlean", "beef_superc_medium", "beef_mayrand_medium", "beef_richelieu_lean", "beef_naturel_tau"] as const).map((k) => asItem(O[k]));
    const step = buildRefinementSteps(beef, {}).find((s) => s.key === "beefLean");
    assert.ok(step, "question « Teneur en gras ? » attendue");
    assert.equal(step.options.reduce((n, o) => n + o.count, 0), beef.length);
    // Une fois choisi, le filtre s'affiche en pastille : chaque choix doit avoir son libellé français.
    for (const opt of step.options) assert.ok(REFINEMENT_LABELS[opt.value], `libellé de pastille manquant : ${opt.value}`);
    assert.equal(REFINEMENT_LABELS.unspecified, "❔ Gras non précisé");
    assert.equal(REFINEMENT_LABELS.regular, "🥩 Régulier");
  });
  it("poitrines de poulet : avec dos ≠ désossées, et la différence est écrite sur la carte", () => {
    assertNotComparable("chicken_breast_maxi", "chicken_breast_ami");
    assert.match(classifyItemAttributes(asItem(O.chicken_breast_ami)).shortTag?.label ?? "", /Avec os/);
  });
});

/**
 * Balayage de TOUTES les paires de la semaine (8 déc. 2026, 2 153 produits de départ) : produits
 * rangés dans une famille qui n'est pas la leur, donc proposés « ailleurs » pour un produit d'une
 * autre nature. Noms réels des circulaires.
 */
describe("Audit §5.1 — familles : produits mal rangés trouvés au balayage des paires", () => {
  const fam = (name: string, extra: Partial<ProductMatchInput> = {}) =>
    classifyProductIdentity({ name, price: 4.99, ...extra }).family;

  it("thon : le nom anglais seul (« Clover Leaf tuna ») est aussi du thon en conserve", () => {
    const cedar: ProductMatchInput = { name: "THON DANS L'HUILE CEDAR | CEDAR TUNA IN OIL, 80 G", brand: "Cedar", price: 0.79, unitInfo: unit({ quantity: 80, rawUnit: "g", per100g: 0.99, perLb: 4.48 }) };
    const clover: ProductMatchInput = { name: "Clover Leaf tuna", brand: "Clover Leaf", description: "170 g, choix varié", price: 2.99, unitInfo: unit({ quantity: 170, rawUnit: "g", per100g: 1.76, perLb: 7.98 }) };
    assert.equal(fam(clover.name, clover), "canned_fish");
    const r = evaluateProductMatch(cedar, clover);
    assert.equal(r.compatible, true, r.reason);
  });
  it("riz : ni pouding au riz, ni riz frit aux crevettes, ni cuiseur à riz, ni vermicelles", () => {
    assert.notEqual(fam("POUDING AU RIZ OU TAPIOCA KOZY SHACK | PUDDING, 4X113 G"), "rice_grains");
    assert.notEqual(fam("RIZ FRIT AUX CREVETTES DE YANGZHOU(GRAND)"), "rice_grains");
    assert.notEqual(fam("RIZ FRIT AUX CREVETTES DE YANGZHOU(GRAND)"), "seafood_shrimp");
    assert.notEqual(fam("Cuiseur à riz Micom de Salton 20 tasse", { price: 199.97 }), "rice_grains");
    assert.notEqual(fam("VERMICELLE DE RIZ LUCKY KOI | LUCKY KOI RICE VERMICELLI"), "rice_grains");
    assert.notEqual(fam("assiette de 2 brochettes kafta ou merguez servies avec patates ou riz, salade et sauce"), "rice_grains");
    // Le vrai riz reste du riz.
    assert.equal(fam("riz basmati Dainty | Dainty basmati rice"), "rice_grains");
    assert.equal(fam("RIZ SELECTION | SELECTION RICE"), "rice_grains");
    assert.equal(fam("RIZ D'ACCOMPAGNEMENT BEN'S ORIGINAL"), "rice_grains");
  });
  it("pépites de chocolat : pas du poulet pané (les pépites de poulet, oui)", () => {
    assert.notEqual(fam("pépites de chocolat Selection | Selection chocolate chips", { description: "835-925 g, choix varié", aisle: "Surgelés" }), "chicken_breaded_frozen");
    assert.equal(
      fam("PÉPITES OU LANIÈRES DE POULET OU SAUCISSES ENROBÉES LA CAGE | CHICKEN NUGGETS, STRIPS OR FRANKS IN A CRISPY CRUST, 400/550 g", { description: "certaines variétés, surgelés", aisle: "Surgelés" }),
      "chicken_breaded_frozen"
    );
  });
  it("miel : ni melon miel, ni thé au miel, ni arachides au miel, ni huile (miel nommé dans la description)", () => {
    assert.notEqual(fam("MELON MIEL | HONEYDEW MELON"), "jam_spreads");
    assert.notEqual(fam("ARIZONA THÉ VERT AU GINSENG ET AU MIEL, 1.36L"), "jam_spreads");
    assert.notEqual(fam("BOISSON AU THÉ", { description: "(THÉ GLACÉE AU CITRON/THÉ VERT AU MIEL ET JASMIN) KSF 2 L" }), "jam_spreads");
    assert.notEqual(fam("arachides glacées au miel Irrésistible", { description: "préparées au Canada, 1,2 kg" }), "jam_spreads");
    assert.notEqual(fam("HUILE LOUIS-FRANÇOIS MARCOTTE | LOUIS-FRANÇOIS MARCOTTE OIL", { description: "300-500 ml, épices 100-165 g, condiments 200-210 g, miel épicé 235 g, choix varié" }), "jam_spreads");
    assert.notEqual(fam("Tarte au sirop d'érable «Les Douceurs de Nammy»", { description: "725g" }), "jam_spreads");
    // Le vrai miel, les confitures et le sirop d'érable restent ensemble.
    assert.equal(fam("miel Delphi | Delphi honey"), "jam_spreads");
    assert.equal(fam("Miel liquide Canada n° 1 Great Value"), "jam_spreads");
    assert.equal(fam("MIEL DE GRÈCE"), "jam_spreads");
    assert.equal(fam("SIROP D'ÉRABLE IRRÉSISTIBLE | IRRÉSISTIBLE MAPLE SYRUP"), "jam_spreads");
    assert.equal(fam("CONFITURE OU MARMELADE SANS NOM | JAM OR MARMALADE, 470 ML"), "jam_spreads");
  });
  it("œufs : ni jouets « œuf surprise », ni tartelettes ou tofu aux œufs, ni œufs de cane salés", () => {
    assert.notEqual(fam("Œuf surprise Crystal Lynx Gecko", { price: 12.96 }), "eggs");
    assert.notEqual(fam("Œuf à faire éclore Mégalodon de Primal Hatch", { price: 24.97 }), "eggs");
    assert.notEqual(fam("TARTELETTES PORTUGAISES AUX ŒUFS"), "eggs");
    assert.notEqual(fam("TOFU AUX ŒUFS"), "eggs");
    assert.notEqual(fam("RAVIOLIS AUX CREVETTES ENVELOPPÉS D'ŒUF"), "eggs");
    assert.notEqual(fam("OEUFS DE CANARD CUISTS ET SALÉ"), "eggs");
    // Les œufs de poule restent des œufs.
    assert.equal(fam("BURNBRAE FARMS ŒUFS BLANCS, 12PCS"), "eggs");
    assert.equal(fam("gros oeufs Selection | Selection large eggs", { description: "30 un." }), "eggs");
    assert.equal(fam("ŒUFS BLANCS LOVO OU BURNBRAE", { description: "Calibre gros 18" }), "eggs");
  });
});

describe("Audit §5.1 — familles : les vrais œufs restent des œufs", () => {
  it("« douzaine d'œufs », « plateau d'œufs » : toujours des œufs", () => {
    const fam = (name: string) => classifyProductIdentity({ name, price: 4.99 }).family;
    assert.equal(fam("Œufs Burnbrae, 1 douzaine d'œufs calibre gros"), "eggs");
    assert.equal(fam("PLATEAU D'ŒUFS GROS, 30 UN."), "eggs");
    assert.notEqual(fam("SÉRIES DE PETIT PAIN À LA CRÈME D'OEUF"), "eggs");
    assert.notEqual(fam("Jeu Défi lâcher d'oeuf, Figures de haute voltige ou Laboratoire de farces avec du slime de CrunchLab"), "eggs");
  });
});

describe("Audit §5.1 — familles : le titre d'abord (poulet, fromage, croustilles, fruits de mer)", () => {
  const fam = (name: string, extra: Partial<ProductMatchInput> = {}) =>
    classifyProductIdentity({ name, price: 9.99, ...extra }).family;

  it("« AILES DE POULET ST-HUBERT » reste du poulet, même si la description cite d'autres produits du lot", () => {
    const wings = fam("AILES DE POULET ST‑HUBERT", {
      description: "surgelées, 575 g, portions de poulet panées 550‑600 g, côtes de dos de porc cuites 625 g, bâtonnets de fromage mozzarella 510 g, bouchées de poutine 335 g, choix varié reg. de 12,99 à 18,99",
      aisle: "Viandes & poissons",
    });
    assert.equal(wings, "chicken_wings");
  });
  it("« POULET ENTIER FRAIS » : « Cat. «A» » n'est pas de la nourriture pour chat ; un plateau d'ailes (traiteur) n'est pas du poulet à cuire", () => {
    assert.equal(fam("POULET ENTIER FRAIS | FRESH WHOLE CHICKEN", { description: "Cat. «A», moins de 2 kg (4,4 lb)", postPriceText: "/lb", price: 4.49 }), "chicken_whole_raw");
    assert.notEqual(fam("PLATEAU D'AILES DE POULET, 10 PORTIONS", { description: "40 ailes de poulet panées et non panées, nature ou en sauce.", price: 45 }), "chicken_wings");
  });
  it("fromage : ni bouchées au crabe, ni croissant, ni saucisses de poisson au fromage, ni planche à fromage", () => {
    assert.notEqual(fam("BOUCHÉES AU CRABE DES NEIGES ET FROMAGE, 144 G", { price: 4 }), "block_cheese");
    assert.notEqual(fam("BOUCHEES FROMAGE ET CRABE DES NEIGES OCEAN PIER, 144 G | OCEAN PIER CRAB & CHEESE BITES", { price: 4 }), "block_cheese");
    assert.notEqual(fam("CROISSANT FROMAGE OU AU THYM", { price: 1.99 }), "block_cheese");
    assert.notEqual(fam("NATORI SAUCISSES DE POISSON AU FROMAGE, 600G"), "block_cheese");
    assert.notEqual(fam("Ens. de plateau et couteau à fromage en bois Holiday Time en forme de sapin", { price: 14.97 }), "block_cheese");
    // Les vrais fromages restent des fromages.
    assert.equal(fam("FROMAGE OKA | OKA CHEESE", { price: 4.79 }), "block_cheese");
    assert.equal(fam("PLATEAU DE FROMAGE À RACLETTE MONSIEUR GUSTAV"), "block_cheese");
  });
  it("pépites de chocolat : ni poulet pané, ni croustilles (« chocolate chips »)", () => {
    const f = fam("pépites de chocolat Selection | Selection chocolate chips", { description: "835-925 g, choix varié", aisle: "Surgelés" });
    assert.notEqual(f, "chicken_breaded_frozen");
    assert.notEqual(f, "chips_snacks");
    assert.equal(fam("croustilles Lay's | Lay's chips", { price: 3.99 }), "chips_snacks");
  });
  it("raviolis aux crevettes, bouchées au crabe : pas des fruits de mer à comparer", () => {
    assert.notEqual(fam("RAVIOLIS AUX CREVETTES ENVELOPPÉS D'ŒUF"), "seafood_shrimp");
    assert.notEqual(fam("BOUCHÉES AU CRABE DES NEIGES ET FROMAGE, 144 G", { price: 4 }), "seafood_shrimp");
    assert.equal(fam("CREVETTES BLANCHES CRUES SURGELÉES COMPLIMENTS", { price: 8.99 }), "seafood_shrimp");
  });
});
