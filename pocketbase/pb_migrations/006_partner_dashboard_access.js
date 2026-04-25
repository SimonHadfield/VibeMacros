// =============================================================================
// Migration 006 — Partner Dashboard Access Rules
//
// The partner dashboard shows: phase name, phase type, 7-day macro averages.
// It NEVER shows: daily weights, individual meal logs, body composition, or
// cycle data. Privacy is enforced at the application layer (partner/page.tsx).
//
// This migration relaxes listRule/viewRule on phases and meal_logs so that an
// authenticated user may read records belonging to another user WHO has
// explicitly enabled partner dashboard sharing (show_in_partner_dashboard=true).
//
// The dot-notation `user.show_in_partner_dashboard` resolves via the relation
// field on each record to the related user's profile field.
// =============================================================================

const PARTNER_RULE =
  '@request.auth.id = user || ' +
  '(@request.auth.id != "" && user.show_in_partner_dashboard = true)';

migrate((db) => {
  const dao = new Dao(db);

  // --- phases ---
  const phases = dao.findCollectionByNameOrId('phases');
  phases.listRule = PARTNER_RULE;
  phases.viewRule = PARTNER_RULE;
  dao.saveCollection(phases);

  // --- meal_logs ---
  const mealLogs = dao.findCollectionByNameOrId('meal_logs');
  mealLogs.listRule = PARTNER_RULE;
  mealLogs.viewRule = PARTNER_RULE;
  dao.saveCollection(mealLogs);

}, (db) => {
  // Rollback: restore strict owner-only rules
  const dao = new Dao(db);
  const STRICT_RULE = '@request.auth.id = user';

  const phases = dao.findCollectionByNameOrId('phases');
  phases.listRule = STRICT_RULE;
  phases.viewRule = STRICT_RULE;
  dao.saveCollection(phases);

  const mealLogs = dao.findCollectionByNameOrId('meal_logs');
  mealLogs.listRule = STRICT_RULE;
  mealLogs.viewRule = STRICT_RULE;
  dao.saveCollection(mealLogs);
});
