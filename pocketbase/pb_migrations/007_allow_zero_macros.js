// =============================================================================
// Migration 007 — Allow Zero Values on Required Macro Fields & Relax Min Serving
//
// In PocketBase, a `required: true` ("Nonempty") number field rejects `0` with
// HTTP 400 (`validation_required: "Cannot be blank."`). Foods like honey, oils,
// or pure sugar legitimately have 0g protein or 0g fat, and zero-calorie drinks
// legitimately have 0 calories.
//
// This migration relaxes `required` to `false` on macro fields (keeping min: 0)
// and lowers `min` from 1 to 0.1 on `amount_g` and `default_serving_g`.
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

function setFieldMin(field, minVal, isV22) {
  if (!field) return;
  if (isV22 && field.options) {
    field.options.min = minVal;
  } else {
    field.min = minVal;
  }
}

migrate((db) => {
  // --- food_items ---
  const food = getCollection(db, 'food_items');
  for (const fieldName of ['calories_per_100g', 'protein_per_100g']) {
    const f = findField(food.col, fieldName, food.isV22);
    if (f) f.required = false;
  }
  const defaultServing = findField(food.col, 'default_serving_g', food.isV22);
  if (defaultServing) {
    const currentMin = food.isV22 ? defaultServing.options?.min : defaultServing.min;
    if (currentMin === 1) {
      setFieldMin(defaultServing, 0.1, food.isV22);
    }
  }
  food.save(food.col);

  // --- meal_logs ---
  const meals = getCollection(db, 'meal_logs');
  for (const fieldName of ['calories', 'protein_g']) {
    const f = findField(meals.col, fieldName, meals.isV22);
    if (f) f.required = false;
  }
  const amountG = findField(meals.col, 'amount_g', meals.isV22);
  if (amountG) {
    const currentMin = meals.isV22 ? amountG.options?.min : amountG.min;
    if (currentMin === 1) {
      setFieldMin(amountG, 0.1, meals.isV22);
    }
  }
  meals.save(meals.col);

}, (db) => {
  // Rollback: restore original required flags and min=1 constraints
  const food = getCollection(db, 'food_items');
  for (const fieldName of ['calories_per_100g', 'protein_per_100g']) {
    const f = findField(food.col, fieldName, food.isV22);
    if (f) f.required = true;
  }
  const defaultServing = findField(food.col, 'default_serving_g', food.isV22);
  if (defaultServing) {
    setFieldMin(defaultServing, 1, food.isV22);
  }
  food.save(food.col);

  const meals = getCollection(db, 'meal_logs');
  for (const fieldName of ['calories', 'protein_g']) {
    const f = findField(meals.col, fieldName, meals.isV22);
    if (f) f.required = true;
  }
  const amountG = findField(meals.col, 'amount_g', meals.isV22);
  if (amountG) {
    setFieldMin(amountG, 1, meals.isV22);
  }
  meals.save(meals.col);
});
