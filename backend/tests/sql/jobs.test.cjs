const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setup, migrate } = require("./fixture.cjs");

async function queue(t, initial = 1000) {
  const state = await setup(t);
  const { db, user, course, scalar, change } = state;
  await db.exec(`
    CREATE TABLE courses(id uuid PRIMARY KEY);
    CREATE TABLE artifacts(id bigint PRIMARY KEY,course_id uuid,file_type text,status text);
    CREATE TABLE outputs(id bigserial PRIMARY KEY,course_id uuid,user_id uuid,output_type text,content text,model_used text,scope_set_id bigint,scope_artifact_ids jsonb,status text);
    INSERT INTO courses(id) VALUES ('${course}');
    INSERT INTO artifacts VALUES(1,'${course}','pdf','approved'),(2,'${course}','pdf','pending'),(3,'${course}','jpg','approved');
  `);
  await migrate(
    db,
    "015",
    "017",
    "018",
    "019",
    "021_classrooms",
    "026",
    "027",
    "029",
    "041",
    "044",
    "044",
  );
  if (initial) await change(initial, "grant");
  const enqueue = (kind, data = {}, limit = 2) =>
    scalar("SELECT to_jsonb(j) FROM enqueue_generation_job($1,$2,$3,$4,$5) j", [
      user,
      course,
      kind,
      JSON.stringify(data),
      limit,
    ]);
  const lesson = (ids = [1], limit = 1) =>
    scalar("SELECT enqueue_classroom($1,$2,$3,300,$4)", [
      user,
      course,
      ids,
      limit,
    ]);
  const claim = async () =>
    (
      await db.query(
        "SELECT to_jsonb(j) AS job FROM claim_next_generation_job() j",
      )
    ).rows[0]?.job;
  const complete = (job, data, owner = user) =>
    scalar("SELECT complete_generation($1,$2,$3,$4,$5)", [
      job.id,
      owner,
      job.claim_id,
      job.job_type === "classroom" ? 300 : 100,
      JSON.stringify(data),
    ]);
  const fail = (job) =>
    scalar("SELECT fail_generation($1,$2,'failure')", [job.id, job.claim_id]);
  return { ...state, enqueue, lesson, claim, complete, fail };
}

test("flashcard completion and charge share the same transaction and receipt", async (t) => {
  const { enqueue, claim, complete, fail, balance, scalar } = await queue(t);
  const queued = await enqueue("flashcards", { scope_set_id: 12 });
  const job = await claim();
  assert.equal(job.id, queued.job_id);
  assert.equal(await claim(), undefined);
  assert.equal((await enqueue("quiz", {}, 1)).accepted, false);
  assert.equal(
    (await complete(job, {}, "44444444-2222-4222-9222-222222222222")).code,
    "missing",
  );
  await assert.rejects(complete(job, {}), /Empty study output/);
  assert.equal(await balance(), 1000);
  const result = await complete(job, {
    content: '[{"front":"Q","back":"A"}]',
    model_used: "model",
    artifact_ids: [1, 2],
  });
  const duplicate = await complete(job, { content: "second" });
  assert.equal(duplicate.output_id, result.output_id);
  assert.equal(duplicate.duplicate, true);
  assert.equal((await fail(job)).code, "stale");
  assert.equal(await scalar("SELECT count(*) FROM outputs"), 1);
  const output = await scalar("SELECT to_jsonb(o) FROM outputs o");
  assert.deepEqual(output.scope_artifact_ids, [1, 2]);
  assert.equal(output.scope_set_id, 12);
  assert.equal(output.output_type, "flashcards");
  assert.equal(await balance(), 900);
});

test("a delayed worker cannot complete or refund a job after ownership changes", async (t) => {
  const { db, enqueue, claim, complete, fail, balance, scalar } =
    await queue(t);
  await enqueue("quiz");
  const old = await claim();
  await db.exec("UPDATE generation_jobs SET status='pending',updated_at=now()");
  const current = await claim();
  assert.notEqual(old.claim_id, current.claim_id);
  assert.equal((await complete(old, { content: "obsolete" })).code, "stale");
  assert.equal((await fail(old)).code, "stale");
  assert.equal(await balance(), 1000);
  assert.equal((await complete(current, { content: "new" })).ok, true);
  assert.equal(await scalar("SELECT content FROM outputs"), "new");
  assert.equal(await balance(), 900);
});

test("insufficient credit leaves no new classroom job or unpaid output", async (t) => {
  const { enqueue, lesson, claim, complete, fail, balance, scalar } =
    await queue(t, 50);
  assert.equal((await lesson()).code, "insufficient");
  assert.equal(await scalar("SELECT count(*) FROM generation_jobs"), 0);
  await enqueue("quiz");
  const job = await claim();
  assert.equal(
    (await complete(job, { content: "valid" })).code,
    "insufficient",
  );
  assert.equal((await fail(job)).ok, true);
  assert.equal(await scalar("SELECT count(*) FROM outputs"), 0);
  assert.equal(await balance(), 50);
});

test("classrooms reject invalid sources, charge on enqueue and refund failure once", async (t) => {
  const { lesson, claim, complete, fail, balance, scalar } = await queue(t);
  for (const ids of [[1, 2], [3], [98]])
    assert.equal((await lesson(ids)).code, "unavailable");
  assert.equal(await balance(), 1000);
  assert.equal((await lesson()).ok, true);
  assert.equal((await lesson()).code, "busy");
  assert.equal(await balance(), 700);
  const job = await claim();
  await assert.rejects(complete(job, { scenes: [] }), /Empty classroom/);
  assert.equal((await fail(job)).ok, true);
  assert.equal((await fail(job)).code, "stale");
  assert.equal(await balance(), 1000);
  assert.equal(
    await scalar(
      "SELECT count(*) FROM credit_transactions WHERE type='refund'",
    ),
    1,
  );
  await lesson();
  const second = await claim();
  const result = await complete(second, {
    title: "Week 1",
    scenes: [{ type: "slide" }],
  });
  assert.ok(result.classroom_id);
  assert.equal((await complete(second, {})).classroom_id, result.classroom_id);
  assert.equal(
    await scalar(
      "SELECT request_payload->>'classroom_id' FROM generation_jobs WHERE status='done'",
    ),
    result.classroom_id,
  );
  assert.deepEqual(await scalar("SELECT artifact_ids FROM classrooms"), [1]);
  assert.equal(await balance(), 700);
});

test("mock questions commit as one batch with the correct session and a single payment", async (t) => {
  const { enqueue, claim, complete, balance, scalar } = await queue(t);
  await enqueue("exam_mock", { session_id: "s1" });
  const job = await claim();
  const choose = {
    question_index: 1,
    question_type: "mcq",
    question_text: "What?",
    options: ["a", "b"],
    correct_answer: "B",
  };
  await assert.rejects(
    complete(job, {
      questions: [choose, { ...choose, question_type: "invalid" }],
    }),
    /check constraint/,
  );
  assert.equal(await scalar("select count(*) from exam_questions"), 0);
  assert.equal(await balance(), 1000);
  const payload = {
    questions: [
      choose,
      {
        question_index: 2,
        question_type: "short_answer",
        question_text: "Why?",
      },
    ],
  };
  assert.equal((await complete(job, payload)).ok, true);
  assert.equal((await complete(job, payload)).duplicate, true);
  assert.equal(
    await scalar(
      "SELECT count(*) FROM exam_questions WHERE mock_session_id='s1'",
    ),
    2,
  );
  assert.equal(await balance(), 900);
});

function submit(
  state,
  key,
  kind,
  payload,
  who = state.user,
  course = state.course,
) {
  return state.scalar("SELECT submit_generation($1,$2,$3,$4,$5,1,300)", [
    who,
    course,
    kind,
    key,
    JSON.stringify(payload),
  ]);
}
const request = "fe555555-3333-4333-b333-111111111111";
test("retrying before, during and after a mobile disconnect creates a single purchase", async (t) => {
  const q = await queue(t);
  const data = { artifact_ids: [1] };
  const launch = () => submit(q, request, "classroom", data);
  const job = await launch();
  assert.equal(job.ok, true);
  assert.equal((await launch()).job_id, job.job_id);
  const running = await q.claim();
  assert.equal((await launch()).duplicate, true);
  assert.equal(
    (await submit(q, request, "classroom", { artifact_ids: [2] })).code,
    "conflict",
  );
  assert.equal((await submit(q, request, "quiz", {})).code, "conflict");
  assert.equal(await q.balance(), 700);
  await q.complete(running, { title: "Lesson", scenes: [{ type: "slide" }] });
  assert.equal((await launch()).job_id, job.job_id);
  assert.equal(await q.balance(), 700);
  assert.equal(await q.scalar("SELECT count(*) FROM generation_jobs"), 1);
  assert.equal(await q.scalar("SELECT count(*) FROM classrooms"), 1);
  assert.equal(
    await q.scalar(
      "SELECT has_function_privilege('authenticated','submit_generation(uuid,uuid,text,uuid,jsonb,integer,integer)','EXECUTE')",
    ),
    false,
  );
});

test("an exam receipt retains its original session, is scoped by owner and cannot change inputs", async (t) => {
  const q = await queue(t);
  const body = { num_mcq: 1, num_short: 2, session_id: "first-session" };
  const job = await submit(q, request, "exam_mock", body);
  const replay = await submit(q, request, "exam_mock", {
    ...body,
    session_id: "another-session",
  });
  assert.equal(replay.job_id, job.job_id);
  assert.equal(replay.session_id, body.session_id);
  assert.equal(
    (await submit(q, request, "exam_mock", { ...body, num_mcq: 2 })).code,
    "conflict",
  );
  const other = "66666666-1111-4111-9111-111111111111";
  assert.equal(
    (await submit(q, request, "exam_mock", body, q.user, other)).code,
    "conflict",
  );
  const different = await submit(q, request, "exam_mock", body, other);
  assert.equal(different.ok, true);
  assert.notEqual(different.job_id, job.job_id);
});

test("rejected inputs leave the key free and unkeyed clients still respect queue limits", async (t) => {
  const q = await queue(t, 0);
  const failure = await submit(q, request, "classroom", { artifact_ids: [1] });
  assert.equal(failure.code, "insufficient");
  const job = await submit(q, request, "flashcards", { scope_set_id: 4 });
  assert.equal(
    (await submit(q, request, "flashcards", { scope_set_id: 4 })).job_id,
    job.job_id,
  );
  assert.equal(
    (await submit(q, request, "flashcards", { scope_set_id: 3 })).code,
    "conflict",
  );
  assert.equal((await submit(q, null, "quiz", {})).code, "busy");
  const current = await q.claim();
  await q.fail(current);
  assert.equal((await submit(q, null, "quiz", {})).ok, true);
  assert.equal(await q.scalar("SELECT count(*) FROM generation_jobs"), 2);
});
