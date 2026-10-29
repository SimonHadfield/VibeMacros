import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const pb = new PocketBase('http://localhost:8090')

async function test() {
  await pb.collection('users').authWithPassword('test@vibemacros.local', 'TestPassword123!')
  const userId = pb.authStore.model.id

  const col = await pb.collections.getOne('phases')
  console.log('phases fields:', (col.fields || col.schema || []).map(f => f.name))

  // Test 1: getList without params
  try {
    const r1 = await pb.collection('phases').getList(1, 10)
    console.log('r1 (no params): OK', r1.items.length)
  } catch (e) {
    console.log('r1 FAILED:', e.status, e.message, e.data)
  }

  // Test 2: getList with only filter: user = "..."
  try {
    const r2 = await pb.collection('phases').getList(1, 10, {
      filter: `user = "${userId}"`
    })
    console.log('r2 (filter user): OK', r2.items.length)
  } catch (e) {
    console.log('r2 FAILED:', e.status, e.message, e.data)
  }

  // Test 3: getList with filter: user = "..." && status = "active"
  try {
    const r3 = await pb.collection('phases').getList(1, 10, {
      filter: `user = "${userId}" && status = "active"`
    })
    console.log('r3 (filter user & status): OK', r3.items.length)
  } catch (e) {
    console.log('r3 FAILED:', e.status, e.message, e.data)
  }

  // Test 4: getList with sort: '-created'
  try {
    const r4 = await pb.collection('phases').getList(1, 10, {
      sort: '-created'
    })
    console.log('r4 (sort -created): OK', r4.items.length)
  } catch (e) {
    console.log('r4 FAILED:', e.status, e.message, e.data)
  }

  // Same for meal_logs
  const mCol = await pb.collections.getOne('meal_logs')
  console.log('meal_logs fields:', (mCol.fields || mCol.schema || []).map(f => f.name))

  // Test meal_logs sort
  try {
    const m1 = await pb.collection('meal_logs').getList(1, 10, {
      sort: '+meal_slot,+created'
    })
    console.log('m1 (sort +meal_slot,+created): OK')
  } catch (e) {
    console.log('m1 FAILED:', e.status, e.message, e.data)
  }
}

test()

