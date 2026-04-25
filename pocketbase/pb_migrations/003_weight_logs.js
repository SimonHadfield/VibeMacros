// =============================================================================
// Migration 003 — Weight Logs
// Daily fasted weigh-ins with EMA trend weight calculation
// =============================================================================

migrate((db) => {
  const dao = new Dao(db);

  const collection = new Collection({
    name: "weight_logs",
    type: "base",
    listRule: "@request.auth.id = user",
    viewRule: "@request.auth.id = user",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.id = user",
    deleteRule: "@request.auth.id = user",
    schema: [
      { name: "user",              type: "relation", required: true,  options: { collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 } },
      { name: "phase",             type: "relation", required: false, options: { collectionId: "phases", maxSelect: 1 } },

      // --- Core measurement ---
      { name: "date",              type: "date",     required: true },
      { name: "weight_kg",         type: "number",   required: true,  options: { min: 20, max: 300 } },

      // --- EMA (calculated and stored client-side, persisted here for chart queries) ---
      // Storing trend_weight allows historical chart queries without recalculating
      { name: "trend_weight_kg",   type: "number",   required: false, options: { min: 20, max: 300 } },
      { name: "ema_span_used",     type: "number",   required: false, options: { min: 3,  max: 30  } },

      // --- Body composition snapshot (optional, periodic) ---
      { name: "bf_pct",            type: "number",   required: false, options: { min: 2,  max: 60  } },
      { name: "waist_cm",          type: "number",   required: false, options: { min: 40, max: 200 } },
      { name: "muscle_kg",         type: "number",   required: false, options: { min: 0,  max: 150 } },

      // --- Cycle flag (female users) ---
      // When true: EMA span is increased for next 5 days (water retention smoothing)
      { name: "is_cycle_day1",     type: "bool",     required: false },

      // --- Notes ---
      { name: "notes",             type: "text",     required: false, options: { max: 500 } }
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_weight_log_user_date ON weight_logs (user, date)"
    ]
  });

  return dao.saveCollection(collection);

}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("weight_logs");
  return dao.deleteCollection(collection);
});
