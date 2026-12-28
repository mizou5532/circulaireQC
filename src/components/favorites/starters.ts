import type { FavoriteProductCategory } from "@/lib/types";

/** Produits proposés à la première visite de Favoris. */
export const QUICK_STARTERS: Array<{
  query: string;
  label: string;
  target: number;
  emoji: string;
  category: FavoriteProductCategory;
}> = [
  { query: "Red Bull", label: "Red Bull", target: 7.49, emoji: "🐂", category: "Boissons" },
  { query: "Lait", label: "Lait (2 L / 4 L)", target: 4.49, emoji: "🥛", category: "Essentiels" },
  { query: "Beurre", label: "Beurre 454 g", target: 4.99, emoji: "🧈", category: "Essentiels" },
  { query: "Poulet halal", label: "Poulet halal", target: 6.49, emoji: "🍗", category: "Protéines" },
  { query: "Fromage cheddar", label: "Fromage cheddar", target: 4.99, emoji: "🧀", category: "Essentiels" },
  { query: "Café", label: "Café moulu / grains", target: 11.99, emoji: "☕", category: "Boissons" },
  { query: "Œufs", label: "Œufs (12 un.)", target: 3.49, emoji: "🥚", category: "Protéines" },
  { query: "Fraises", label: "Fraises fraîches", target: 2.99, emoji: "🍓", category: "Fruits & légumes" },
];

export const PANTRY_CATEGORIES: Array<{ id: FavoriteProductCategory; emoji: string }> = [
  { id: "Boissons", emoji: "🥤" },
  { id: "Protéines", emoji: "🥩" },
  { id: "Essentiels", emoji: "🧈" },
  { id: "Fruits & légumes", emoji: "🥬" },
  { id: "Garde-manger", emoji: "🥫" },
  { id: "Maison", emoji: "🧴" },
  { id: "Autres", emoji: "🏷️" },
];
