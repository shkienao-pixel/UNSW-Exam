const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, migrate } = require("./fixture.cjs");
test("study purchases preserve access and prices", async (t) => {
  const { db, user, course, scalar, balance, change } = await setup(t);
  const other = "77777777-3333-4333-9333-333333333333";
  await db.exec(`CREATE TABLE courses(id uuid PRIMARY KEY);
 CREATE TABLE artifacts(id bigint PRIMARY KEY,course_id uuid NOT NULL,user_id uuid,file_name text,doc_type text,status text,storage_url text);`);
  await migrate(db, "014", "022", "025", "030", "039");
  await db.query("INSERT INTO courses VALUES($1),($2)", [course, other]);
  await db.query(
    `INSERT INTO artifacts VALUES
   (1,$1,NULL,'public.pdf','lecture','approved','https://example.test/1'),
   (2,$1,$2,'own.pdf','lecture','approved','https://example.test/2'),
   (3,$1,NULL,'past.pdf','past_exam','approved','https://example.test/3'),
   (4,$1,NULL,'hold.pdf','lecture','pending',NULL),
   (5,$3,NULL,'other.pdf','past_exam','approved',NULL)`,
    [course, user, other],
  );
  const enroll = (id, term = "T1") =>
    scalar("select enroll_with_credits($1,$2,$3,2026,1,100)", [user, id, term]);
  const file = (id = null) =>
    scalar("select unlock_study_files($1,$2,50,$3)", [user, course, id]);
  const read = (name, id = null, cost = 300) =>
    scalar("select unlock_study_content($1,$2,$3,$4,$5)", [
      user,
      course,
      name,
      cost,
      id,
    ]);
  await t.test(
    "insufficient balance never grants a course, file or exam",
    async () => {
      for (const reply of [
        await file(1),
        await enroll(course),
        await read("past_exam", 3, 150),
      ])
        assert.equal(reply.code, "insufficient");
      for (const table of [
        "user_unlocked_files",
        "enrollments",
        "exam_unlocks",
        "credit_transactions",
      ])
        assert.equal(await scalar("select count(*)::int from " + table), 0);
    },
  );
  await change(1000, "admin_grant");
  await t.test(
    "enrollment is term-specific and the cap is enforced before debit",
    async () => {
      assert.equal((await enroll(course)).enrollment.course_id, course);
      assert.equal((await enroll(course)).code, "enrolled");
      assert.equal((await enroll(other)).code, "full");
      assert.equal((await enroll(other, "T2")).enrollment.term, "T2");
      assert.equal(await balance(), 800);
    },
  );
  await t.test(
    "a failed access insert rolls back both a debit and its journal row",
    async () => {
      await db.exec(
        "ALTER TABLE user_unlocked_files ADD CONSTRAINT simulate_error CHECK(artifact_id <> 1)",
      );
      await assert.rejects(file(1), /simulate_error/);
      assert.equal(await balance(), 800);
      await db.exec(
        "ALTER TABLE user_unlocked_files DROP CONSTRAINT simulate_error",
      );
    },
  );
  await t.test(
    "own uploads are free and a batch charges only missing approved files in this course",
    async () => {
      assert.equal((await file(2)).already_unlocked, true);
      assert.equal((await file(4)).code, "unapproved");
      assert.equal((await file(5)).code, "missing");
      assert.equal((await file(1)).already_unlocked, false);
      assert.equal((await file(1)).already_unlocked, true);
      assert.deepEqual(await file(), {
        ok: true,
        locked_count: 2,
        unlocked_count: 1,
        credits_spent: 50,
      });
      assert.equal((await file()).credits_spent, 0);
      assert.equal(await balance(), 700);
    },
  );
  await t.test(
    "past paper access is independent of file access and scoped to a course",
    async () => {
      assert.equal((await read("past_exam", 5, 150)).code, "missing");
      assert.equal((await read("past_exam", 1, 150)).code, "missing");
      assert.equal((await read("past_exam", 3, 150)).credits_spent, 150);
      assert.equal((await read("past_exam", 3, 150)).already_unlocked, true);
      assert.equal(await balance(), 550);
    },
  );
  await t.test(
    "hidden guides cannot be sold, published guides are bought once",
    async () => {
      await db.query(
        "insert into course_content(course_id,content_type,status) values($1,'summary','published'),($1,'outline','hidden')",
        [course],
      );
      assert.equal((await read("outline")).code, "missing");
      assert.equal((await read("summary")).credits_spent, 300);
      assert.equal((await read("summary")).already_unlocked, true);
      assert.equal(await balance(), 250);
      assert.equal(
        await scalar("select sum(amount)::int from credit_transactions"),
        250,
      );
    },
  );
});
