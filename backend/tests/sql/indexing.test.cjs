const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, migrate } = require("./fixture.cjs");

async function indexFixture(t) {
  const { db, course, scalar } = await setup(t);
  await db.exec(`
    create table courses(id uuid primary key);
    create table artifacts(id bigint primary key,course_id uuid references courses(id),status text not null);
    insert into courses values ('${course}');
    insert into artifacts values (7,'${course}','approved'),(9,'${course}','pending'),(10,'${course}','approved');
  `);
  await migrate(db, "006", "020_fts_artifact_chunks", "021_fts_rpc", "051");
  const replace = (passages, doc = 7, cid = course) =>
    scalar("select public.replace_material_chunks($1,$2,$3)", [
      cid,
      doc,
      passages,
    ]);
  const read = async () =>
    (
      await db.query(
        "select id::text,chunk_index,content,char_count from artifact_chunks where artifact_id=7 order by chunk_index",
      )
    ).rows;
  return { db, course, scalar, replace, read };
}

test("replace an approved index atomically, return ordered IDs and update real FTS", async (t) => {
  const { db, course, replace, read } = await indexFixture(t);
  await replace(["stale pixels"]);
  await replace(["wrong doc gradient"], 10);
  const ids = await replace(["First gradient", "边缘检测"]);
  assert.equal(ids.length, 2);
  assert.deepEqual(await read(), [
    { id: ids[0], chunk_index: 0, content: "First gradient", char_count: 14 },
    { id: ids[1], chunk_index: 1, content: "边缘检测", char_count: 4 },
  ]);
  const search = async (word) =>
    (
      await db.query(
        "select id::text from search_chunks_fts($1,$2,6,array[7])",
        [course, word],
      )
    ).rows;
  assert.deepEqual(await search("stale"), []);
  assert.deepEqual(await search("gradient"), [{ id: ids[0] }]);
  assert.deepEqual(await search("边缘检测"), [{ id: ids[1] }]);
});

test("failed insert, missing approval and incorrect course all retain the last intact index", async (t) => {
  const { db, replace, read } = await indexFixture(t);
  await replace(["Current index"]);
  const expected = await read();
  await db.exec(
    "alter table artifact_chunks add constraint fail_rollback check (content <> 'invalid')",
  );
  await assert.rejects(replace(["first", "invalid"]), /fail_rollback/);
  for (const parts of [[], [""], ["one", null]])
    await assert.rejects(replace(parts), /INVALID_PASSAGES/);
  await assert.rejects(replace(["x"], 9), /MATERIAL_NOT_AVAILABLE/);
  await assert.rejects(
    replace(["x"], 7, "09999999-1111-4111-9111-111111111111"),
    /MATERIAL_NOT_AVAILABLE/,
  );
  await db.exec("update artifacts set status='rejected' where id=7");
  await assert.rejects(replace(["replacement"]), /MATERIAL_NOT_AVAILABLE/);
  assert.deepEqual(await read(), expected);
});

test("only the server role can invoke the material writer", async (t) => {
  const { scalar } = await indexFixture(t);
  for (const role of ["anon", "authenticated", "service_role"]) {
    assert.equal(
      await scalar(
        "select has_function_privilege($1::name,'public.replace_material_chunks(uuid,bigint,text[])','execute')",
        [role],
      ),
      role === "service_role",
    );
  }
});
