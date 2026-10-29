import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const pb = new PocketBase('http://localhost:8090')

async function run() {
  const authData = await pb.collection('users').authWithPassword('test@vibemacros.local', 'TestPassword123!')
  const userId = authData.record?.id ?? pb.authStore.model?.id

  // phases only has user-defined fields + id. Try sorting by user-defined fields
  const phaseTests = ['-id', '-name', '-status', '-start_date', 'start_date', '-start_date']
  console.log('=== PHASES sort tests ===')
  for (const sort of phaseTests) {
    try {
      const r = await pb.collection('phases').getList(1, 1, {
        filter: `user = "${userId}" && status = "active"`,
        sort,
      })
      console.log(`PASS: sort="${sort}". Items: ${r.totalItems}`)
    } catch (e) {
      console.log(`FAIL: sort="${sort}" → HTTP ${e.status}`)
    }
  }

  // meal_logs — sort by user-defined fields
  const today = new Date()
  const y = today.getFullYear()
  const mn = String(today.getMonth() + 1).padStart(2, '0')
  const d = String(today.getDate()).padStart(2, '0')
  const todayStr = `${y}-${mn}-${d}`
  const start = `${todayStr} 00:00:00`
  const end   = `${todayStr} 23:59:59`

  console.log('\n=== MEAL_LOGS sort tests ===')
  const mealTests = ['meal_slot', '-meal_slot', 'meal_slot,-id', 'meal_slot,id', '+meal_slot,-id', '-date,meal_slot', 'date,meal_slot']
  for (const sort of mealTests) {
    try {
      const r = await pb.collection('meal_logs').getList(1, 200, {
        filter: `user = "${userId}" && date >= "${start}" && date <= "${end}"`,
        sort,
        expand: 'food_item',
      })
      console.log(`PASS: sort="${sort}". Items: ${r.totalItems}`)
    } catch (e) {
      console.log(`FAIL: sort="${sort}" → HTTP ${e.status}`)
    }
  }
  
  // Check the phases collection fields via admin API
  try {
    await pb.collection('_superusers').authWithPassword('admin@vibemacros.local', 'AdminPass123!')
    const col = await pb.collections.getOne('phases')
    console.log('\nphases fields:', JSON.stringify((col.fields || col.schema || []).map(f => ({name: f.name, type: f.type}))))
  } catch(e) { console.log('\nFailed to get phases schema:', e.message) }
}

run().catch(err => {
  console.error('Fatal:', err.message || err)
  process.exit(1)
})
