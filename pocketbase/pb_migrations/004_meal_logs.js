// =============================================================================
// Migration 004 — Meal Logs & Food Items
// Food item library + daily meal logging
// =============================================================================

migrate((db) => {
  const dao = new Dao(db);

  // ---------------------------------------------------------------------------
  // Food Items — searchable library (user-specific + shared future V2)
  // ---------------------------------------------------------------------------
  const foodItems = new Collection({
    name: "food_items",
    type: "base",
    listRule: "@request.auth.id != ''",     // All logged-in users can search
    viewRule: "@request.auth.id != ''",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.id = created_by",
    deleteRule: "@request.auth.id = created_by",
    schema: [
      { name: "created_by",       type: "relation", required: true,  options: { collectionId: "_pb_users_auth_", maxSelect: 1 } },
      { name: "name",             type: "text",     required: true,  options: { min: 1, max: 200 } },
      { name: "brand",            type: "text",     required: false, options: { max: 100 } },

      // Macros per 100g (canonical storage unit)
      { name: "calories_per_100g",  type: "number", required: true,  options: { min: 0, max: 900  } },
      { name: "protein_per_100g",   type: "number", required: true,  options: { min: 0, max: 100  } },
      { name: "carbs_per_100g",     type: "number", required: false, options: { min: 0, max: 100  } },
      { name: "fat_per_100g",       type: "number", required: false, options: { min: 0, max: 100  } },
      { name: "fibre_per_100g",     type: "number", required: false, options: { min: 0, max: 100  } },

      // Common serving size (for quick logging UX)
      { name: "default_serving_g",  type: "number", required: false, options: { min: 1, max: 2000 } },
      { name: "serving_label",      type: "text",   required: false, options: { max: 50 } },  // e.g. "1 scoop", "1 slice"

      // Source tracking (for V2 Open Food Facts import)
      { name: "source",             type: "select", required: false, options: { maxSelect: 1, values: ["manual", "open_food_facts", "quick_add"] } },
      { name: "barcode",            type: "text",   required: false, options: { max: 50 } }
    ],
    indexes: [
      "CREATE INDEX idx_food_items_name ON food_items (name)",
      "CREATE INDEX idx_food_items_barcode ON food_items (barcode)"
    ]
  });

  dao.saveCollection(foodItems);

  // ---------------------------------------------------------------------------
  // Meal Logs — daily food entries
  // ---------------------------------------------------------------------------
  const mealLogs = new Collection({
    name: "meal_logs",
    type: "base",
    listRule: "@request.auth.id = user",
    viewRule: "@request.auth.id = user",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.id = user",
    deleteRule: "@request.auth.id = user",
    schema: [
      { name: "user",               type: "relation", required: true,  options: { collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 } },
      { name: "phase",              type: "relation", required: false, options: { collectionId: "phases", maxSelect: 1 } },
      { name: "food_item",          type: "relation", required: false, options: { collectionId: "food_items", maxSelect: 1 } },

      // Date and meal slot
      { name: "date",               type: "date",     required: true },
      { name: "meal_slot",          type: "select",   required: true,  options: { maxSelect: 1, values: ["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"] } },

      // Consumed amount
      { name: "amount_g",           type: "number",   required: true,  options: { min: 1, max: 5000 } },

      // Denormalized macros (calculated at log time — avoids refetch)
      { name: "calories",           type: "number",   required: true,  options: { min: 0 } },
      { name: "protein_g",          type: "number",   required: true,  options: { min: 0 } },
      { name: "carbs_g",            type: "number",   required: false, options: { min: 0 } },
      { name: "fat_g",              type: "number",   required: false, options: { min: 0 } },

      // Quick-add fallback (no food_item relation needed)
      { name: "quick_add_name",     type: "text",     required: false, options: { max: 200 } },

      // Training day classification
      { name: "is_training_day",    type: "bool",     required: false },

      { name: "notes",              type: "text",     required: false, options: { max: 300 } }
    ],
    indexes: [
      "CREATE INDEX idx_meal_logs_user_date ON meal_logs (user, date)"
    ]
  });

  return dao.saveCollection(mealLogs);

}, (db) => {
  const dao = new Dao(db);
  for (const name of ["meal_logs", "food_items"]) {
    try {
      const col = dao.findCollectionByNameOrId(name);
      dao.deleteCollection(col);
    } catch (e) {}
  }
});
