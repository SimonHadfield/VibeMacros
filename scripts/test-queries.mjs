import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const pb = new PocketBase('http://localhost:8090')

async function test() {
  await pb.collection('users').authWithPassword('test@vibemacros.local', 'TestPassword123!')
  const userId = pb.authStore.model.id
  console.log('Logged in:', userId)

  // 1. Test phases query
  try {
    const phases = await pb.collection('phases').getList(1, 1, {
      filter: `user = "${userId}" && status = "active"`,
      sort: '-created',
    })
    console.log('1. phases query: OK, count =', phases.items.length)
  } catch (err) {
    console.log('1. phases query FAILED:', err.status, err.message, err.data)
  }

  // 2. Test training_days query
  try {
    const td = await pb.collection('training_days').getFirstListItem(
      `user = "${userId}" && date >= "2026-10-29 00:00:00" && date <= "2026-10-29 23:59:59"`
    )
    console.log('2. training_days query: OK')
  } catch (err) {
    console.log('2. training_days query FAILED (expected 404 if empty):', err.status, err.message)
  }

  // 3. Test weight_logs query
  try {
    const weights = await pb.collection('weight_logs').getList(1, 30, {
      filter: `user = "${userId}"`,
      sort: '+date',
    })
    console.log('3. weight_logs query: OK, count =', weights.items.length)
  } catch (err) {
    console.log('3. weight_logs query FAILED:', err.status, err.message, err.data)
  }

  // 4. Test meal_logs query
  try {
    const meals = await pb.collection('meal_logs').getList(1, 200, {
      filter: `user = "${userId}" && date >= "2026-10-29 00:00:00" && date <= "2026-10-29 23:59:59"`,
      sort: '+meal_slot,+created',
      expand: 'food_item',
    })
    console.log('4. meal_logs query: OK, count =', meals.items.length)
  } catch (err) {
    console.log('4. meal_logs query FAILED:', err.status, err.message, err.data)
  }

  // 5. Test real-time subscription
  try {
    console.log('5. Testing real-time subscription on meal_logs...')
    const unsub = await pb.collection('meal_logs').subscribe('*', () => {})
    console.log('5. real-time subscription: OK')
    await unsub()
  } catch (err) {
    console.log('5. real-time subscription FAILED:', err.status, err.message, err.data)
  }
}

test()

