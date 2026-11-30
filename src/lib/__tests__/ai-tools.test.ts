import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDefaultAiAccess } from "../ai-key";
import {
  AI_TOOLS,
  buildLlmsTxt,
  buildOpenApiSpec,
  executeAiTool,
  sanitizeProfileForAiOutput,
  toolCallRequiresWrite,
} from "../ai-tools";
import type { UserProfileState } from "../types";

function makeBaseProfile(syncCode = "QC-DEMO-2026"): UserProfileState {
  return {
    syncCode,
    postalCode: "H2X1Y4",
    priceMatchStore: "Maxi",
    loyaltyCards: ["pc_optimum", "scene_plus", "moi"],
    loyaltyWallet: [],
    halalPreference: false,
    weeklyBudgetTarget: 150,
    familySyncEnabled: true,
    analyticsViewStyle: "courbe",
    aiAccess: createDefaultAiAccess(syncCode, { enabled: true, allowWrite: true }),
    customStoreFilters: [],
    favoriteMerchants: [],
    favoriteProducts: [],
    shoppingList: [],
    shoppingLists: [
      {
        id: "list-main",
        name: "Ma liste principale",
        color: "#114B3C",
        hidden: false,
        items: [],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    activeListId: "list-main",
    staples: [],
    budgetHistory: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("ai-tools (24-tool CirculaireQC AI Engine)", () => {
  it("exposes 24 well-formed tools and correctly classifies read vs write actions", () => {
    assert.equal(AI_TOOLS.length, 24);
    assert.equal(toolCallRequiresWrite("get_profile", {}), false);
    assert.equal(toolCallRequiresWrite("search_deals", { query: "beurre" }), false);
    assert.equal(toolCallRequiresWrite("manage_budget", { action: "get" }), false);
    assert.equal(toolCallRequiresWrite("manage_budget", { action: "add_entry" }), true);
    assert.equal(toolCallRequiresWrite("manage_staple", { action: "list" }), false);
    assert.equal(toolCallRequiresWrite("manage_staple", { action: "add" }), true);
    assert.equal(toolCallRequiresWrite("manage_loyalty_card", { action: "list" }), false);
    assert.equal(toolCallRequiresWrite("manage_loyalty_card", { action: "add" }), true);
    assert.equal(toolCallRequiresWrite("create_shopping_list", { name: "Test" }), true);
  });

  it("redacts apiKey from get_profile and sanitized AI output", async () => {
    const profile = makeBaseProfile();
    const out = sanitizeProfileForAiOutput(profile);
    const json = JSON.stringify(out);
    assert.equal(json.includes(profile.aiAccess!.apiKey), false);
    assert.equal(out.aiAccess?.enabled, true);
    assert.equal(out.aiAccess?.allowWrite, true);

    const res = await executeAiTool("get_profile", {}, profile);
    assert.equal(res.ok, true);
    assert.equal(JSON.stringify(res.data).includes(profile.aiAccess!.apiKey), false);
  });

  it("performs complete shopping list CRUD, bulk manual add, coupons, and aisle ordering", async () => {
    let current = makeBaseProfile();
    const persist = async (p: UserProfileState) => {
      current = p;
      return p;
    };

    // 1. Create a new named list
    const createRes = await executeAiTool(
      "create_shopping_list",
      { name: "Souper BBQ", color: "#D94E28", setActive: true },
      current,
      { agentName: "Claude Desktop", persistProfile: persist }
    );
    assert.equal(createRes.ok, true);
    assert.equal(current.shoppingLists?.length, 2);
    const bbqListId = current.activeListId!;
    assert.equal(current.aiAccess?.lastAgentName, "Claude Desktop");

    // 2. Add manual item with coupon + Imbattable
    const addRes = await executeAiTool(
      "add_to_shopping_list",
      {
        name: "Beurre salé Lactantia 454 g",
        merchant: "Super C",
        price: 4.88,
        originalPrice: 7.49,
        quantity: 2,
        isPriceMatch: true,
        couponDiscount: 0.5,
        notes: "Vérifier date",
      },
      current,
      { persistProfile: persist }
    );
    assert.equal(addRes.ok, true);
    assert.equal(current.shoppingList.length, 1);
    const addedItemId = current.shoppingList[0].id;
    assert.equal(current.shoppingList[0].isPriceMatch, true);
    assert.equal(current.shoppingList[0].priceMatchTargetStore, "Maxi");
    assert.equal(current.shoppingList[0].couponDiscount, 0.5);

    // 3. Bulk add manual items into active list (autoFindBestDeal: false for offline determinism)
    const bulkRes = await executeAiTool(
      "bulk_add_to_shopping_list",
      {
        autoFindBestDeal: false,
        items: [{ name: "Fraises 454g" }, { name: "Pain pita", quantity: 2 }],
      },
      current,
      { persistProfile: persist }
    );
    assert.equal(bulkRes.ok, true);
    assert.equal(current.shoppingList.length, 3);

    // 4. Update item (check + cashback)
    const updRes = await executeAiTool(
      "update_shopping_item",
      { itemId: addedItemId, checked: true, cashbackDiscount: 0.75 },
      current,
      { persistProfile: persist }
    );
    assert.equal(updRes.ok, true);
    assert.equal(current.shoppingList.find((i) => i.id === addedItemId)?.checked, true);
    assert.equal(current.shoppingList.find((i) => i.id === addedItemId)?.cashbackDiscount, 0.75);

    // 5. Archive current basket into Budget
    const archRes = await executeAiTool(
      "manage_budget",
      { action: "archive_current_basket" },
      current,
      { persistProfile: persist }
    );
    assert.equal(archRes.ok, true);
    assert.equal(current.budgetHistory.length, 1);
    assert.ok(current.budgetHistory[0].totalSpent > 0);

    // 6. Clear checked items
    const clearRes = await executeAiTool(
      "manage_shopping_list",
      { action: "clear_checked", listId: bbqListId },
      current,
      { persistProfile: persist }
    );
    assert.equal(clearRes.ok, true);
    assert.equal(current.shoppingList.length, 2);

    // 7. Set store-specific custom aisle order
    const aisleRes = await executeAiTool(
      "set_custom_aisle_order",
      { storeName: "Maxi", aisleOrder: ["Boulangerie", "Fruits & légumes", "Viandes & poissons"] },
      current,
      { persistProfile: persist }
    );
    assert.equal(aisleRes.ok, true);
    assert.equal(current.aisleOrderByStore?.Maxi?.[0], "Boulangerie");
  });

  it("manages favorite merchants, watched products, custom store filter lists, staples, and loyalty cards", async () => {
    let current = makeBaseProfile();
    const persist = async (p: UserProfileState) => {
      current = p;
      return p;
    };

    // 1. Add favorite merchant with explicit merchantId (no network needed)
    const favMerch = await executeAiTool(
      "manage_favorite_merchant",
      { action: "add", merchantName: "Maxi", merchantId: 234 },
      current,
      { persistProfile: persist }
    );
    assert.equal(favMerch.ok, true);
    assert.equal(current.favoriteMerchants.length, 1);
    assert.equal(current.favoriteMerchants[0].merchantName, "Maxi");
    assert.ok(current.favoriteMerchants[0].merchantLogo?.includes("maxi"));

    // 2. Add favorite product with target price
    const favProd = await executeAiTool(
      "manage_favorite_product",
      {
        action: "add",
        query: "beurre salé",
        label: "Beurre 454 g",
        targetPrice: 4.99,
        preferredUnit: "item",
      },
      current,
      { persistProfile: persist }
    );
    assert.equal(favProd.ok, true);
    assert.equal(current.favoriteProducts.length, 1);
    assert.equal(current.favoriteProducts[0].targetPrice, 4.99);

    // 3. Create custom favorite store list ("listes de favoris de magasins")
    const filterRes = await executeAiTool(
      "manage_custom_store_filter",
      {
        action: "create",
        name: "Mes 3 préférés",
        emoji: "🛒",
        merchants: ["Maxi", "Super C", "Adonis"],
      },
      current,
      { persistProfile: persist }
    );
    assert.equal(filterRes.ok, true);
    assert.equal(current.customStoreFilters?.length, 1);
    assert.deepEqual(current.customStoreFilters?.[0].merchants, ["Maxi", "Super C", "Adonis"]);

    // 4. Add staple & loyalty card
    const stapleRes = await executeAiTool(
      "manage_staple",
      { action: "add", query: "poitrine de poulet", quantity: 2, halalOnly: true },
      current,
      { persistProfile: persist }
    );
    assert.equal(stapleRes.ok, true);
    assert.equal(current.staples.length, 1);
    assert.equal(current.staples[0].halalOnly, true);

    const cardRes = await executeAiTool(
      "manage_loyalty_card",
      {
        action: "add",
        programId: "pc_optimum",
        label: "PC Optimum Maison",
        cardNumber: "6032200012345678",
        barcodeFormat: "CODE128",
      },
      current,
      { persistProfile: persist }
    );
    assert.equal(cardRes.ok, true);
    assert.equal(current.loyaltyWallet?.length, 1);

    // 5. Update preferences
    const prefRes = await executeAiTool(
      "update_preferences",
      {
        postalCode: "G1R 4P5",
        priceMatchStore: "Walmart",
        halalPreference: true,
        weeklyBudgetTarget: 180,
      },
      current,
      { persistProfile: persist }
    );
    assert.equal(prefRes.ok, true);
    assert.equal(current.postalCode, "G1R4P5");
    assert.equal(current.priceMatchStore, "Walmart");
    assert.equal(current.halalPreference, true);
    assert.equal(current.weeklyBudgetTarget, 180);
  });

  it("generates a complete OpenAPI 3.1.0 schema and /llms.txt matching all 24 tools", () => {
    const spec = buildOpenApiSpec("https://circulaire-qc.vercel.app");
    assert.equal(spec.openapi, "3.1.0");
    assert.equal(Object.keys(spec.paths).length, AI_TOOLS.length);
    assert.ok(spec.paths["/api/ai/tools/bulk_add_to_shopping_list"]);
    assert.ok(spec.paths["/api/ai/tools/manage_custom_store_filter"]);

    const llms = buildLlmsTxt("https://circulaire-qc.vercel.app");
    assert.ok(llms.includes("https://circulaire-qc.vercel.app/api/mcp"));
    assert.ok(llms.includes("https://circulaire-qc.vercel.app/api/ai/openapi.json"));
    assert.ok(llms.includes("bulk_add_to_shopping_list"));
    assert.ok(llms.includes("manage_favorite_merchant"));
  });
});
