const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setup, migrate } = require("./fixture.cjs");

test("a lost grading response can be recovered after the last 50 credits were spent", async (t) => {
  const { db, user, course, change, scalar, balance } = await setup(t);
  await db.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE courses(id uuid PRIMARY KEY); CREATE TABLE artifacts(id bigint PRIMARY KEY);
    INSERT INTO courses VALUES ('${course}'); INSERT INTO auth.users VALUES ('${user}');`);
  await migrate(db, "026", "030", "031", "042", "047", "047");
  await db.query(
    "INSERT INTO exam_questions(course_id,source_type,question_type,question_text) VALUES ($1,'mock','mcq','Test')",
    [course],
  );
  const id = randomUUID();
  const claim = (fp = "a") =>
    scalar("select claim_exam_submission($1,$2,$3,$4,50)", [
      user,
      course,
      id,
      fp.repeat(64),
    ]);
  const answer = {
    question_id: 1,
    user_answer: "B",
    is_correct: false,
    feedback: "A",
  };
  const finish = (ticket) =>
    scalar("select finish_exam_submission($1,$2,$3,$4,50,$5)", [
      user,
      course,
      id,
      ticket,
      JSON.stringify([answer]),
    ]);
  assert.equal((await claim()).code, "insufficient");
  await change(50, "grant");
  const first = await claim();
  assert.ok(first.claim_id);
  assert.equal((await claim()).code, "pending");
  assert.equal((await claim("b")).code, "conflict");
  assert.equal(await balance(), 50);
  await db.exec(
    "update exam_submission_receipts set lease_until=now()-interval '1 minute'",
  );
  const next = await claim();
  assert.notEqual(next.claim_id, first.claim_id);
  assert.equal((await finish(first.claim_id)).code, "stale");
  assert.equal(await balance(), 50);
  await db.exec(
    "alter table exam_submission_receipts add constraint simulated_failure check(results is null)",
  );
  await assert.rejects(finish(next.claim_id), /simulated_failure/);
  assert.equal(await balance(), 50);
  assert.equal(await scalar("select count(*) from exam_attempts"), 0);
  await db.exec(
    "alter table exam_submission_receipts drop constraint simulated_failure",
  );
  const receipt = await finish(next.claim_id);
  assert.deepEqual(receipt.results, [
    { question_id: 1, is_correct: false, feedback: "A" },
  ]);
  assert.equal(await balance(), 0);
  assert.deepEqual(await claim(), receipt);
  assert.deepEqual(await finish(next.claim_id), receipt);
  assert.equal((await claim("c")).code, "conflict");
  assert.equal(
    await scalar(
      "select count(*) from credit_transactions where type='exam_submit'",
    ),
    1,
  );
  assert.equal(
    await scalar(
      "select has_table_privilege('authenticated','exam_submission_receipts','select')",
    ),
    false,
  );
  assert.equal(
    await scalar(
      "select has_function_privilege('anon','claim_exam_submission(uuid,uuid,uuid,text,integer)','execute')",
    ),
    false,
  );
  await db.query("delete from auth.users where id=$1", [user]);
  assert.equal(
    await scalar("select count(*) from exam_submission_receipts"),
    0,
  );
});
