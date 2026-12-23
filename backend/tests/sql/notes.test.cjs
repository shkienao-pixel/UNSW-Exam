const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, migrate } = require("./fixture.cjs");
test("existing notebooks keep page 1 and save up to 20 separate pages", async (t) => {
  const { db, user, course, scalar } = await setup(t);
  await migrate(db, "035");
  await db.query(
    `INSERT INTO block_notes(user_id,course_id,content) VALUES($1,NULL,'["global"]'),($1,$2,'["course"]')`,
    [user, course],
  );
  await migrate(db, "037");
  await assert.rejects(
    db.query("insert into block_notes(user_id,page) values($1,2)", [user]),
    /block_notes_user_global_idx/,
  );
  await migrate(db, "040", "040");
  const save = (id, n, text) =>
    scalar("SELECT save_block_note($1,$2,$3,$4)", [
      user,
      id,
      n,
      JSON.stringify([text]),
    ]);
  const read = (id, n) =>
    scalar(
      "SELECT content FROM block_notes WHERE user_id=$1 AND course_id IS NOT DISTINCT FROM $2 AND page=$3",
      [user, id, n],
    );
  for (const id of [null, course]) {
    const original = id ? "course" : "global";
    const handle = await save(id, 2, "draft");
    assert.equal(await save(id, 2, original + " saved"), handle);
    await save(id, 20, "last");
    assert.deepEqual(await read(id, 1), [original]);
    assert.deepEqual(await read(id, 2), [original + " saved"]);
    assert.deepEqual(await read(id, 20), ["last"]);
    await assert.rejects(save(id, 21, "extra"), /Invalid notebook/);
  }
  assert.equal(await scalar("SELECT count(*)::int FROM block_notes"), 6);
});
