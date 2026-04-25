// =============================================================================
// Migration 005 — Training Day Logs
// Simple daily toggle: training vs. rest — drives macro target selection
// =============================================================================

migrate((db) => {
  const dao = new Dao(db);

  const collection = new Collection({
    name: "training_days",
    type: "base",
    listRule: "@request.auth.id = user",
    viewRule: "@request.auth.id = user",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.id = user",
    deleteRule: "@request.auth.id = user",
    schema: [
      { name: "user",           type: "relation", required: true,  options: { collectionId: "_pb_users_auth_", cascadeDelete: true, maxSelect: 1 } },
      { name: "phase",          type: "relation", required: false, options: { collectionId: "phases", maxSelect: 1 } },
      { name: "date",           type: "date",     required: true },
      { name: "is_training",    type: "bool",     required: true },
      // Optional: what they trained (for future analytics)
      { name: "session_label",  type: "text",     required: false, options: { max: 100 } }  // e.g. "Legs", "Push", "Cardio"
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_training_days_user_date ON training_days (user, date)"
    ]
  });

  return dao.saveCollection(collection);

}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("training_days");
  return dao.deleteCollection(collection);
});
