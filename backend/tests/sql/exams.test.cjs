const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setup, migrate } = require("./fixture.cjs");

test("exam access, grading, mistakes and favorites", async (t) => {
  const { db, course, user, change, balance, scalar } = await setup(t);
  const other = randomUUID();
  await db.exec(`
  CREATE TABLE courses(id uuid PRIMARY KEY);
  CREATE TABLE artifacts(id bigint PRIMARY KEY);
  INSERT INTO courses VALUES ('${course}'),('${other}');
  INSERT INTO artifacts VALUES (1);
 `);
  await migrate(db, "026", "030", "031", "042", "042");
  await db.exec(`
  INSERT INTO exam_questions(course_id,artifact_id,source_type,question_type,question_text)
    VALUES ('${course}',1,'past_exam','mcq','paper'),
           ('${course}',NULL,'mock','short_answer','mock'),
           ('${other}',NULL,'mock','mcq','elsewhere');
 `);
  const submit = (items, id = randomUUID()) =>
    scalar("select save_exam_attempts($1,$2,$3,50,$4)", [
      user,
      course,
      id,
      JSON.stringify(items),
    ]);
  const favorite = (id) =>
    scalar("select toggle_exam_favorite($1,$2,$3)", [user, course, id]);
  const first = {
    question_id: 1,
    user_answer: "A",
    is_correct: false,
    feedback: "wrong",
  };
  const second = {
    question_id: 2,
    user_answer: "derivation",
    is_correct: true,
    feedback: "OK",
  };
  await t.test(
    "missing, unauthorized, duplicate and incomplete questions leave no writes",
    async () => {
      for (const items of [
        [],
        [first],
        [second, second],
        [{ ...second, question_id: 3 }],
        [{ ...second, is_correct: null }],
      ])
        assert.equal((await submit(items)).ok, false);
      assert.equal((await favorite(1)).ok, false);
      assert.equal((await favorite(3)).ok, false);
      assert.equal((await submit([second])).code, "insufficient");
      assert.equal(await scalar("select count(*) from exam_attempts"), 0);
    },
  );
  await change(150, "grant");
  await db.query(
    "INSERT INTO exam_unlocks(user_id,artifact_id) VALUES ($1,1)",
    [user],
  );
  await t.test(
    "toggle is restricted to the actual course and entitlement",
    async () => {
      assert.equal((await favorite(1)).is_favorite, true);
      assert.equal((await favorite(1)).is_favorite, false);
      assert.equal(
        await scalar("select count(*) from exam_question_favorites"),
        0,
      );
    },
  );
  await t.test(
    "a database error on the last answer also rolls back the first and the debit",
    async () => {
      await db.exec(
        "ALTER TABLE exam_attempts ADD CONSTRAINT simulate_error CHECK (question_id<>2)",
      );
      await assert.rejects(submit([first, second]), /simulate_error/);
      assert.equal(await balance(), 150);
      assert.equal(await scalar("select count(*) from exam_attempts"), 0);
      await db.exec("ALTER TABLE exam_attempts DROP CONSTRAINT simulate_error");
    },
  );
  await t.test(
    "each submission spends once, preserves manual mastery and reopens repeat errors",
    async () => {
      const id = randomUUID();
      assert.equal((await submit([first, second], id)).ok, true);
      assert.equal((await submit([first, second], id)).duplicate, true);
      assert.equal(await balance(), 100);
      assert.equal(await scalar("select count(*) from exam_attempts"), 2);
      const status = () =>
        scalar("select mistake_status from exam_attempts where question_id=1");
      assert.equal(await status(), "active");
      await db.exec(
        "UPDATE exam_attempts SET mistake_status='mastered', mastered_at=now() WHERE question_id=1",
      );
      await submit([{ ...first, user_answer: "B", is_correct: true }]);
      assert.equal(await status(), "mastered");
      await submit([first]);
      assert.equal(await status(), "active");
      assert.equal(
        await scalar(
          "select mastered_at from exam_attempts where question_id=1",
        ),
        null,
      );
      assert.equal(await balance(), 0);
    },
  );
});
