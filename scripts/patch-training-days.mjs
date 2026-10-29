import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const pb = new PocketBase('http://localhost:8090')

async function run() {
  // Auth as admin
  await pb.collection('_superusers').authWithPassword('admin@vibemacros.local', 'AdminPass123!')
  console.log('Admin authenticated')

  // Get training_days collection
  const tdCol = await pb.collections.getOne('training_days')
  const phasesCol = await pb.collections.getOne('phases')
  
  console.log('training_days fields:', JSON.stringify((tdCol.fields || []).map(f => ({name: f.name, type: f.type}))))

  const existingFieldNames = new Set((tdCol.fields || []).map(f => f.name))
  
  if (existingFieldNames.has('phase')) {
    console.log('training_days already has a "phase" field — nothing to do.')
    return
  }

  console.log('\nAdding "phase" relation field to training_days...')
  const currentFields = tdCol.fields || []
  
  // Insert phase field after user field
  const updatedFields = [
    ...currentFields,
    { name: 'phase', type: 'relation', collectionId: phasesCol.id, maxSelect: 1, required: false }
  ]
  
  await pb.collections.update('training_days', { fields: updatedFields })
  console.log('SUCCESS: "phase" field added to training_days collection')
  
  // Verify
  const updated = await pb.collections.getOne('training_days')
  console.log('Updated training_days fields:', JSON.stringify((updated.fields || []).map(f => ({name: f.name, type: f.type}))))
}

run().catch(err => {
  console.error('Fatal:', err.message || err)
  process.exit(1)
})
