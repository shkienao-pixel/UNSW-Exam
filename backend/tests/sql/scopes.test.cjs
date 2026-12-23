const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setup, migrate } = require("./fixture.cjs");

test("owned study scope updates are atomic even for duplicate or stale selections", async (t) => {
  const { db, user, course, scalar } = await setup(t);
  const other = randomUUID();
  await db.exec(`
   CREATE TABLE artifacts(id bigint PRIMARY KEY,course_id uuid,user_id uuid,status text);
   CREATE TABLE scope_sets(id bigint PRIMARY KEY,user_id uuid, course_id uuid,updated_at timestamptz);
   CREATE TABLE scope_set_items(scope_set_id bigint REFERENCES scope_sets(id), artifact_id bigint REFERENCES artifacts(id), PRIMARY KEY(scope_set_id,artifact_id));
   CREATE TABLE user_unlocked_files(user_id uuid,artifact_id bigint);
   INSERT INTO scope_sets VALUES(1,'${user}','${course}',now());
   INSERT INTO artifacts VALUES (1,'${course}','${user}','approved'), (2,'${course}',NULL,'approved'),
     (3,'${course}','${user}','pending'),(4,'${other}','${user}','approved'),(5,'${course}',NULL,'approved');
   INSERT INTO user_unlocked_files VALUES('${user}',2);
 `);
  await migrate(db, "043", "043");
  const select = (ids, uid = user, cid = course) =>
    scalar("SELECT replace_study_scope($1,$2,1,$3)", [uid, cid, ids]);
  const read = () =>
    scalar(
      "select ARRAY(SELECT artifact_id FROM scope_set_items WHERE scope_set_id=1 ORDER BY artifact_id)",
    );
  assert.equal((await select([2, 2, 1])).count, 2);
  assert.deepEqual(await read(), [1, 2]);
  assert.equal((await select([], other)).code, "missing");
  assert.equal((await select([], user, other)).code, "missing");
  for (const ids of [[1, 3], [4], [2, 5], [99]])
    assert.equal((await select(ids)).code, "unavailable");
  assert.deepEqual(await read(), [1, 2]);
  await select([2]);
  assert.deepEqual(await read(), [2]);
  await db.exec(
    "ALTER TABLE scope_set_items ADD CONSTRAINT fail_insert CHECK (artifact_id<>1)",
  );
  await assert.rejects(select([1]), /fail_insert/);
  assert.deepEqual(await read(), [2]);
  await select([]);
  assert.deepEqual(await read(), []);
});
