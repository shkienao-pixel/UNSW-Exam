const { PGlite } = require('@electric-sql/pglite')
const fs = require('node:fs'),
  path = require('node:path')
const user = '99999999-1111-4111-9111-111111111111'
const course = '77777777-2222-4222-9222-222222222222'
const migrations = path.resolve(__dirname, '../../migrations')
async function migrate(db, ...versions) {
  for (const number of versions) {
    const files = fs.readdirSync(migrations).filter((f) => f.endsWith('.sql'))
    const exact = number.endsWith('.sql') ? number : number + '.sql'
    const choices = files.includes(exact) ? [exact] : files.filter((f) => f.startsWith(number + '_'))
    if (choices.length !== 1)
      throw new Error('Expected one SQL migration for ' + number + ', found ' + choices.join(', '))
    const [file] = choices
    await db.exec(fs.readFileSync(path.join(migrations, file), 'utf8'))
  }
}
async function setup(t) {
  const db = new PGlite()
  t.after(async () => {
    await db.close()
  })
  await db.exec('create role anon;create role authenticated;create role service_role;')
  await migrate(db, '012', '013', '036', '038')
  async function scalar(sql, args = []) {
    const { rows } = await db.query(sql, args)
    return Object.values(rows[0])[0]
  }
  const balance = () => scalar('SELECT balance FROM user_credits WHERE user_id=$1', [user])
  const change = (delta, type, ref = null, once = false, clamp = false) =>
    scalar('SELECT apply_credit_change($1,$2,$3,$4,NULL,$5,$6)', [user, delta, type, ref, once, clamp])
  return { db, user, course, scalar, balance, change }
}
module.exports = { setup, migrate }
