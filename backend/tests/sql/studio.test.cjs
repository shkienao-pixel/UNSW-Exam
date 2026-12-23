const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, migrate } = require('./fixture.cjs')
test('draft admission expires stale work and never modifies study credits', async (t) => {
  const { db, user, scalar, balance, change } = await setup(t)
  await migrate(db, '045', '045')
  await change(250, 'grant')
  const begin = (owner = user) => scalar('SELECT begin_studio_job($1,1)', [owner])
  const first = await begin()
  assert.equal(first.ok, true)
  assert.notEqual(first.id, first.writer)
  assert.equal((await begin()).code, 'busy')
  assert.equal((await begin('11111111-1111-4111-8111-111111111111')).ok, true)
  await assert.rejects(
    db.query("UPDATE studio_jobs SET status='succeeded', progress=100 WHERE id=$1", [first.id]),
    /constraint/,
  )
  await db.query("UPDATE studio_jobs SET updated_at=now()-interval '31 minutes' WHERE id=$1", [first.id])
  assert.equal((await begin()).ok, true)
  assert.equal(await scalar('SELECT status FROM studio_jobs WHERE id=$1', [first.id]), 'failed')
  assert.equal(await scalar("SELECT has_table_privilege('authenticated','studio_jobs','SELECT')"), false)
  assert.equal(
    await scalar("SELECT has_function_privilege('anon','begin_studio_job(uuid,integer)','EXECUTE')"),
    false,
  )
  assert.equal(await balance(), 250)
})
