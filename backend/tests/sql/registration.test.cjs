const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, migrate } = require('./fixture.cjs')
const other = '88888888-4444-4444-8888-898989898989'
const existing = '88888888-9999-4444-8888-898989898989'
async function signup(t) {
  const state = await setup(t)
  const { db, user, scalar } = state
  await db.exec(
    'CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz)',
  )
  await db.query(
    "INSERT INTO auth.users VALUES($1,'old@example.test',now()),($2,'student@example.test',NULL),($3,'other@example.test',NULL)",
    [existing, user, other],
  )
  await migrate(db, '007', '020_consume_invite_fn', '046')
  const code = await scalar("INSERT INTO invites(code) VALUES('LAST') RETURNING id")
  const bind = (id, email, key = code) => scalar('SELECT record_registration($1,$2,$3)', [id, email, key])
  const confirm = (id) => db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [id])
  const activate = (id, code = null) => scalar('SELECT activate_registration($1,$2)', [id, code])
  const uses = () => scalar("SELECT use_count FROM invites WHERE code='LAST'")
  return { ...state, code, bind, confirm, activate, uses }
}
test('an email challenge cannot spend a seat and concurrent claims use it only once', async (t) => {
  const { db, user, bind, confirm, activate, uses, balance, scalar } = await signup(t)
  assert.equal(await bind(user, 'other@example.test'), false)
  assert.equal(await bind(user, 'STUDENT@example.test'), true)
  assert.equal(await bind(other, 'other@example.test'), true)
  assert.equal((await activate(user)).code, 'unverified')
  assert.equal(await uses(), 0)
  await confirm(user)
  await confirm(other)
  const [first, second] = await Promise.all([activate(user), activate(other)])
  assert.equal(first.ok, true)
  assert.equal(second.code, 'invite_required')
  assert.equal((await activate(user)).existing, true)
  assert.equal(await balance(), 5)
  assert.equal(await uses(), 1)
  assert.equal(await scalar('SELECT count(*) FROM auth.users'), 3)
  assert.equal(await scalar('SELECT count(*) FROM credit_transactions'), 1)
  await db.exec("INSERT INTO invites(code) values('RETRY')")
  assert.equal((await activate(other, ' retry ')).ok, true)
  assert.equal((await activate(other, 'retry')).existing, true)
  assert.equal(await scalar("SELECT use_count FROM invites WHERE code='RETRY'"), 1)
  assert.equal(await scalar('SELECT count(*) FROM credit_transactions'), 2)
})
test('failed welcome grant rolls back activation and quota, and rejoining never deletes an identity', async (t) => {
  const { db, user, bind, confirm, activate, uses, balance, scalar } = await signup(t)
  await bind(user, 'student@example.test')
  await confirm(user)
  await db.exec("ALTER TABLE credit_transactions ADD CONSTRAINT block_grant CHECK(type<>'welcome_bonus')")
  await assert.rejects(activate(user), /block_grant/)
  assert.equal(await uses(), 0)
  assert.equal(await scalar('SELECT count(*) FROM auth.users'), 3)
  assert.equal(await scalar('SELECT count(*) FROM exam_registrations WHERE completed_at IS NOT NULL'), 1)
  await db.exec('ALTER TABLE credit_transactions DROP CONSTRAINT block_grant')
  assert.equal((await activate(user)).ok, true)
  assert.equal(await balance(), 5)
})
test('cutover is one-time, reservations expire, only server calls can activate a verified identity', async (t) => {
  const { db, user, bind, confirm, activate, uses, scalar } = await signup(t)
  assert.equal((await activate(existing)).existing, true)
  await confirm(existing)
  assert.equal((await activate(existing, 'LAST')).existing, true)
  await bind(user, 'student@example.test')
  await db.exec("UPDATE invites SET expires_at=now()-interval '1 second'")
  await confirm(user)
  await confirm(other)
  await migrate(db, '046')
  assert.equal((await activate(user)).code, 'invite_required')
  assert.equal((await activate(other)).code, 'invite_required')
  assert.equal(await uses(), 0)
  assert.equal(await scalar('SELECT count(*) FROM credit_transactions'), 0)
  assert.equal(
    await scalar(
      "SELECT has_function_privilege('authenticated','activate_registration(uuid,text)','EXECUTE')",
    ),
    false,
  )
  assert.equal(
    await scalar("SELECT has_function_privilege('anon','record_registration(uuid,text,uuid)','EXECUTE')"),
    false,
  )
})

test('shared migration numbers require a full name', async () => {
  await assert.rejects(migrate(null, '020'), /Expected one SQL migration/)
})
