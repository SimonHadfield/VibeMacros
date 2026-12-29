// =============================================================================
// Migration 008 — Allow `false` on `training_days.is_training`
//
// In PocketBase, a `bool` field with `required: true` ("Nonempty") treats
// `false` as blank and rejects it with HTTP 400 (`validation_required:
// "Cannot be blank."`). That allows toggling Rest -> Training (`true`), but
// blocks toggling Training -> Rest (`false`).
//
// This migration relaxes `required` to `false` on `training_days.is_training`.
// Supports both PocketBase v0.22 (Dao / schema) and v0.23+ (db / fields).
// =============================================================================

function getCollection(db, name) {
  if (typeof Dao !== 'undefined') {
    const dao = new Dao(db);
    return { col: dao.findCollectionByNameOrId(name), save: (c) => dao.saveCollection(c), isV22: true };
  }
  return { col: db.findCollectionByNameOrId(name), save: (c) => db.save(c), isV22: false };
}

function findField(col, name, isV22) {
  if (isV22) {
    return col.schema ? col.schema.getFieldByName(name) : null;
  }
  return col.fields ? col.fields.getByName(name) : null;
}

migrate((db) => {
  const trainingDays = getCollection(db, 'training_days');
  const isTrainingField = findField(trainingDays.col, 'is_training', trainingDays.isV22);
  if (isTrainingField) {
    isTrainingField.required = false;
  }
  trainingDays.save(trainingDays.col);
}, (db) => {
  // Rollback: restore original required flag
  const trainingDays = getCollection(db, 'training_days');
  const isTrainingField = findField(trainingDays.col, 'is_training', trainingDays.isV22);
  if (isTrainingField) {
    isTrainingField.required = true;
  }
  trainingDays.save(trainingDays.col);
});
