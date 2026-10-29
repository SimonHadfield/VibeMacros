import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const pb = new PocketBase('http://localhost:8090')

async function test() {
  await pb.collection('users').authWithPassword('test@vibemacros.local', 'TestPassword123!')
  const userId = pb.authStore.model.id

  // Test A: phases with no params
  try {
    const a = await pb.collection('phases').getList(1, 1)
    console.log('Test A (no params): SUCCESS', a.items.length)
  } catch (err) {
    console.log('Test A FAILED:', err.status, err.message)
  }

  // Test B: phases with only filter: user = "..."
  try {
    const b = await pb.collection('phases').getList(1, 1, {
      filter: `user = "${userId}"`
    })
    console.log('Test B (filter user only): SUCCESS', b.items.length)
  } catch (err) {
    console.log('Test B FAILED:', err.status, err.message)
  }

  // Test C: phases with filter: user = "..." && status = "active"
  try {
    const c = await pb.collection('phases').getList(1, 1, {
      filter: `user = "${userId}" && status = "active"`
    })
    console.log('Test C (filter user and status): SUCCESS', c.items.length)
  } catch (err) {
    console.log('Test C FAILED:', err.status, err.message)
  }

  // Test D: phases with sort: '-created'
  try {
    const d = await pb.collection('phases').getList(1, 1, {
      sort: '-created'
    })
    console.log('Test D (sort -created): SUCCESS', d.items.length)
  } catch (err) {
    console.log('Test D FAILED:', err.status, err.message)
  }

  // Test E: meal_logs with filter: user = "..."
  try {
    const e = await pb.collection('meal_logs').getList(1, 10, {
      filter: `user = "${userId}"`
    })
    console.log('Test E (meal_logs filter user): SUCCESS', e.items.length)
  } catch (err) {
    console.log('Test E FAILED:', err.status, err.message)
  }

  // Test F: meal_logs with sort: '+meal_slot,+created'
  try {
    const f = await pb.collection('meal_logs').getList(1, 10, {
      sort: '+meal_slot,+created'
    })
    console.log('Test F (meal_logs sort): SUCCESS', f.items.length)
  } catch (err) {
    console.log('Test F FAILED:', err.status, err.message)
  }

  // Test G: meal_logs with expand: 'food_item'
  try {
    const g = await pb.collection('meal_logs').getList(1, 10, {
      expand: 'food_item'
    })
    console.log('Test G (meal_logs expand): SUCCESS', g.items.length)
  } catch (err) {
    console.log('Test G FAILED:', err.status, err.message)
  }

  // Test H: meal_logs with date range filter
  try {
    const h = await pb.collection('meal_logs').getList(1, 10, {
      filter: `user = "${userId}" && date >= "2026-10-29 00:00:00" && date <= "2026-10-29 23:59:59"`
    })
    console.log('Test H (meal_logs date range): SUCCESS', h.items.length)
  } catch (err) {
    console.log('Test H FAILED:', err.status, err.message)
  }
}

test()

