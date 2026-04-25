// =============================================================================
// Migration 001 — User Profiles
// Extends PocketBase's built-in 'users' collection with bodybuilding fields
// =============================================================================

migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("users");

  // --- Display & Theme ---
  collection.schema.addField(new SchemaField({
    name: "display_name",
    type: "text",
    required: true,
    options: { min: 1, max: 50 }
  }));

  collection.schema.addField(new SchemaField({
    name: "accent_theme",
    type: "select",
    required: true,
    options: {
      maxSelect: 1,
      values: ["electric_blue", "soft_violet", "coral", "infrared", "matrix", "coral_burn", "arctic", "gunmetal"]
    }
  }));

  // --- Body Stats ---
  collection.schema.addField(new SchemaField({
    name: "sex",
    type: "select",
    required: true,
    options: { maxSelect: 1, values: ["male", "female"] }
  }));

  collection.schema.addField(new SchemaField({
    name: "height_cm",
    type: "number",
    required: false,
    options: { min: 100, max: 250 }
  }));

  collection.schema.addField(new SchemaField({
    name: "dob",
    type: "date",
    required: false
  }));

  // --- Protein Goal Method ---
  collection.schema.addField(new SchemaField({
    name: "protein_goal_method",
    type: "select",
    required: true,
    options: {
      maxSelect: 1,
      values: ["g_per_kg", "g_per_lb", "fixed_grams"]
    }
  }));

  collection.schema.addField(new SchemaField({
    name: "protein_goal_value",
    type: "number",
    required: true,
    options: { min: 0.5, max: 5.0 }   // e.g. 2.2 (g/kg) or 1.0 (g/lb)
  }));

  // --- EMA Settings ---
  collection.schema.addField(new SchemaField({
    name: "ema_span_default",
    type: "number",
    required: true,
    options: { min: 3, max: 30 }       // Default: 7
  }));

  // --- Female-specific: Cycle tracking ---
  collection.schema.addField(new SchemaField({
    name: "cycle_tracking_enabled",
    type: "bool",
    required: false
  }));

  collection.schema.addField(new SchemaField({
    name: "cycle_day1_date",
    type: "date",
    required: false
  }));

  // --- Partner visibility ---
  collection.schema.addField(new SchemaField({
    name: "show_in_partner_dashboard",
    type: "bool",
    required: false
  }));

  return dao.saveCollection(collection);

}, (db) => {
  // Rollback: remove added fields
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("users");
  const fieldsToRemove = [
    "display_name", "accent_theme", "sex", "height_cm", "dob",
    "protein_goal_method", "protein_goal_value", "ema_span_default",
    "cycle_tracking_enabled", "cycle_day1_date", "show_in_partner_dashboard"
  ];
  collection.schema.fields = collection.schema.fields.filter(
    f => !fieldsToRemove.includes(f.name)
  );
  return dao.saveCollection(collection);
});
