// =============================================================================
// Migration 002 — Phases
// Formal phase management: Bulk / Cut / Maintenance
// Each phase contains macro targets for Training and Rest days
// =============================================================================

migrate((db) => {
  const dao = new Dao(db);

  const collection = new Collection({
    name: "phases",
    type: "base",
    listRule: "@request.auth.id = user",
    viewRule: "@request.auth.id = user",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.id = user",
    deleteRule: "@request.auth.id = user",
    schema: [
      // --- Identity ---
      { name: "user",         type: "relation", required: true,  options: { collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 } },
      { name: "name",         type: "text",     required: true,  options: { min: 1, max: 100 } },
      { name: "phase_type",   type: "select",   required: true,  options: { maxSelect: 1, values: ["bulk", "cut", "maintenance", "recomp"] } },
      { name: "status",       type: "select",   required: true,  options: { maxSelect: 1, values: ["active", "completed", "archived"] } },

      // --- Dates ---
      { name: "start_date",   type: "date",     required: true },
      { name: "end_date",     type: "date",     required: false },

      // --- Training Day Macros ---
      { name: "train_calories",    type: "number", required: true,  options: { min: 500,  max: 10000 } },
      { name: "train_protein_g",   type: "number", required: true,  options: { min: 50,   max: 500   } },
      { name: "train_carbs_g",     type: "number", required: false, options: { min: 0,    max: 1000  } },
      { name: "train_fat_g",       type: "number", required: false, options: { min: 0,    max: 300   } },

      // --- Rest Day Macros ---
      { name: "rest_calories",     type: "number", required: true,  options: { min: 500,  max: 10000 } },
      { name: "rest_protein_g",    type: "number", required: true,  options: { min: 50,   max: 500   } },
      { name: "rest_carbs_g",      type: "number", required: false, options: { min: 0,    max: 1000  } },
      { name: "rest_fat_g",        type: "number", required: false, options: { min: 0,    max: 300   } },

      // --- Body Composition Snapshot (at phase start) ---
      { name: "start_weight_kg",   type: "number", required: false, options: { min: 30, max: 250 } },
      { name: "start_bf_pct",      type: "number", required: false, options: { min: 2,  max: 60  } },
      { name: "start_waist_cm",    type: "number", required: false, options: { min: 40, max: 200 } },
      { name: "start_muscle_kg",   type: "number", required: false, options: { min: 0,  max: 150 } },

      // --- Phase Notes ---
      { name: "notes",             type: "editor", required: false }
    ]
  });

  return dao.saveCollection(collection);

}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("phases");
  return dao.deleteCollection(collection);
});
