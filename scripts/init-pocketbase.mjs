import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const pbUrl = process.env.PB_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'http://localhost:8090'
const pbAdminEmail = process.env.PB_ADMIN_EMAIL || 'admin@vibemacros.local'
const pbAdminPassword = process.env.PB_ADMIN_PASSWORD || 'AdminPass123!'

const pb = new PocketBase(pbUrl)

async function init() {
  console.log(`Authenticating as admin against ${pbUrl}...`)
  try {
    await pb.collection('_superusers').authWithPassword(pbAdminEmail, pbAdminPassword)
  } catch (err) {
    try {
      await pb.admins.authWithPassword(pbAdminEmail, pbAdminPassword)
    } catch (e) {
      console.error('Failed to auth as admin:', e.message)
      process.exit(1)
    }
  }

  console.log('Admin authenticated. Updating users collection fields...')
  const usersCol = await pb.collections.getOne('users')
  const existingFieldNames = new Set((usersCol.fields || usersCol.schema || []).map(f => f.name))

  const newFields = [
    { name: 'display_name', type: 'text', required: true },
    { name: 'accent_theme', type: 'select', values: ['electric_blue', 'soft_violet', 'coral', 'infrared', 'matrix', 'coral_burn', 'arctic', 'gunmetal'], maxSelect: 1, required: true },
    { name: 'sex', type: 'select', values: ['male', 'female'], maxSelect: 1, required: true },
    { name: 'height_cm', type: 'number', required: false },
    { name: 'dob', type: 'date', required: false },
    { name: 'protein_goal_method', type: 'select', values: ['g_per_kg', 'g_per_lb', 'fixed_grams'], maxSelect: 1, required: true },
    { name: 'protein_goal_value', type: 'number', min: 0.5, max: 5.0, required: true },
    { name: 'ema_span_default', type: 'number', min: 3, max: 30, required: true },
    { name: 'cycle_tracking_enabled', type: 'bool', required: false },
    { name: 'cycle_day1_date', type: 'date', required: false },
    { name: 'show_in_partner_dashboard', type: 'bool', required: false }
  ]

  const fieldsToAdd = newFields.filter(f => !existingFieldNames.has(f.name))
  const usersListRule = 'id = @request.auth.id || show_in_partner_dashboard = true'
  if (fieldsToAdd.length > 0 || usersCol.listRule !== usersListRule) {
    const currentFields = usersCol.fields || usersCol.schema || []
    await pb.collections.update('users', {
      fields: fieldsToAdd.length > 0 ? [...currentFields, ...fieldsToAdd] : currentFields,
      listRule: usersListRule,
    })
    console.log(`Updated users collection (fields added: ${fieldsToAdd.length}, listRule updated).`)
  } else {
    console.log('Users collection already up to date.')
  }

  // Helper to ensure collection exists and rules/required constraints are up to date
  const relaxableRequiredFields = new Set(['calories_per_100g', 'protein_per_100g', 'calories', 'protein_g', 'is_training'])
  async function ensureCollection(name, schemaDef) {
    try {
      const existing = await pb.collections.getOne(name)
      console.log(`Collection ${name} exists. Checking/updating rules...`)
      const updatePayload = {
        listRule: schemaDef.listRule,
        viewRule: schemaDef.viewRule,
        createRule: schemaDef.createRule,
        updateRule: schemaDef.updateRule,
        deleteRule: schemaDef.deleteRule,
      }
      const existingFields = existing.fields || existing.schema
      if (Array.isArray(existingFields) && Array.isArray(schemaDef.fields)) {
        const desiredOptional = new Set(
          schemaDef.fields
            .filter((f) => relaxableRequiredFields.has(f.name) && f.required === false)
            .map((f) => f.name)
        )
        let relaxedCount = 0
        const nextFields = existingFields.map((f) => {
          if (desiredOptional.has(f.name) && f.required === true) {
            relaxedCount++
            return { ...f, required: false }
          }
          return f
        })
        if (relaxedCount > 0) {
          if (existing.fields) {
            updatePayload.fields = nextFields
          } else {
            updatePayload.schema = nextFields
          }
          console.log(`Relaxing required=false on ${relaxedCount} field(s) in ${name}.`)
        }
      }
      await pb.collections.update(name, updatePayload)
      return existing
    } catch {
      console.log(`Creating collection ${name}...`)
      return await pb.collections.create({
        name,
        type: 'base',
        ...schemaDef
      })
    }
  }

  const partnerRule = '@request.auth.id = user || (@request.auth.id != "" && user.show_in_partner_dashboard = true)'

  // 1. phases
  const phasesCol = await ensureCollection('phases', {
    listRule: partnerRule,
    viewRule: partnerRule,
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id = user',
    deleteRule: '@request.auth.id = user',
    fields: [
      { name: 'user', type: 'relation', collectionId: usersCol.id, maxSelect: 1, required: true },
      { name: 'name', type: 'text', required: true },
      { name: 'phase_type', type: 'select', values: ['bulk', 'cut', 'maintenance', 'recomp'], maxSelect: 1, required: true },
      { name: 'status', type: 'select', values: ['active', 'completed', 'archived'], maxSelect: 1, required: true },
      { name: 'start_date', type: 'date', required: true },
      { name: 'end_date', type: 'date', required: false },
      { name: 'train_calories', type: 'number', required: true },
      { name: 'train_protein_g', type: 'number', required: true },
      { name: 'train_carbs_g', type: 'number', required: false },
      { name: 'train_fat_g', type: 'number', required: false },
      { name: 'rest_calories', type: 'number', required: true },
      { name: 'rest_protein_g', type: 'number', required: true },
      { name: 'rest_carbs_g', type: 'number', required: false },
      { name: 'rest_fat_g', type: 'number', required: false },
      { name: 'start_weight_kg', type: 'number', required: false },
      { name: 'start_bf_pct', type: 'number', required: false },
      { name: 'start_waist_cm', type: 'number', required: false },
      { name: 'start_muscle_kg', type: 'number', required: false },
      { name: 'notes', type: 'text', required: false },
    ]
  })

  // 2. food_items
  const foodItemsCol = await ensureCollection('food_items', {
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id = created_by',
    deleteRule: '@request.auth.id = created_by',
    fields: [
      { name: 'created_by', type: 'relation', collectionId: usersCol.id, maxSelect: 1, required: true },
      { name: 'name', type: 'text', required: true },
      { name: 'brand', type: 'text', required: false },
      { name: 'calories_per_100g', type: 'number', required: false },
      { name: 'protein_per_100g', type: 'number', required: false },
      { name: 'carbs_per_100g', type: 'number', required: false },
      { name: 'fat_per_100g', type: 'number', required: false },
      { name: 'fibre_per_100g', type: 'number', required: false },
      { name: 'default_serving_g', type: 'number', required: false },
      { name: 'serving_label', type: 'text', required: false },
      { name: 'source', type: 'select', values: ['manual', 'open_food_facts', 'quick_add'], maxSelect: 1, required: false },
      { name: 'barcode', type: 'text', required: false },
    ]
  })

  // 3. meal_logs
  await ensureCollection('meal_logs', {
    listRule: partnerRule,
    viewRule: partnerRule,
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id = user',
    deleteRule: '@request.auth.id = user',
    fields: [
      { name: 'user', type: 'relation', collectionId: usersCol.id, maxSelect: 1, required: true },
      { name: 'phase', type: 'relation', collectionId: phasesCol.id, maxSelect: 1, required: false },
      { name: 'food_item', type: 'relation', collectionId: foodItemsCol.id, maxSelect: 1, required: false },
      { name: 'date', type: 'date', required: true },
      { name: 'meal_slot', type: 'select', values: ['breakfast', 'lunch', 'dinner', 'snack', 'pre_workout', 'post_workout'], maxSelect: 1, required: true },
      { name: 'amount_g', type: 'number', required: true },
      { name: 'calories', type: 'number', required: false },
      { name: 'protein_g', type: 'number', required: false },
      { name: 'carbs_g', type: 'number', required: false },
      { name: 'fat_g', type: 'number', required: false },
      { name: 'quick_add_name', type: 'text', required: false },
      { name: 'is_training_day', type: 'bool', required: false },
      { name: 'notes', type: 'text', required: false },
    ]
  })

  // 4. weight_logs
  await ensureCollection('weight_logs', {
    listRule: '@request.auth.id = user',
    viewRule: '@request.auth.id = user',
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id = user',
    deleteRule: '@request.auth.id = user',
    fields: [
      { name: 'user', type: 'relation', collectionId: usersCol.id, maxSelect: 1, required: true },
      { name: 'phase', type: 'relation', collectionId: phasesCol.id, maxSelect: 1, required: false },
      { name: 'date', type: 'date', required: true },
      { name: 'weight_kg', type: 'number', required: true },
      { name: 'trend_weight_kg', type: 'number', required: false },
      { name: 'ema_span_used', type: 'number', required: false },
      { name: 'bf_pct', type: 'number', required: false },
      { name: 'waist_cm', type: 'number', required: false },
      { name: 'muscle_kg', type: 'number', required: false },
      { name: 'is_cycle_day1', type: 'bool', required: false },
      { name: 'notes', type: 'text', required: false },
    ]
  })

  // 5. training_days
  await ensureCollection('training_days', {
    listRule: '@request.auth.id = user',
    viewRule: '@request.auth.id = user',
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id = user',
    deleteRule: '@request.auth.id = user',
    fields: [
      { name: 'user', type: 'relation', collectionId: usersCol.id, maxSelect: 1, required: true },
      { name: 'phase', type: 'relation', collectionId: phasesCol.id, maxSelect: 1, required: false },
      { name: 'date', type: 'date', required: true },
      { name: 'is_training', type: 'bool', required: false },
    ]
  })

  console.log('All collections initialized successfully!')
}

init().catch(err => {
  console.error('Initialization error:', err)
  process.exit(1)
})

