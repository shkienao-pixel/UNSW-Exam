const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, migrate } = require("./fixture.cjs");

test("credit ledger, Stripe settlement and manual reconciliation", async (t) => {
  const { db, user, scalar, balance, change } = await setup(t);
  const id = "88888888-1111-4111-9111-111111111111";
  async function stripe(session, price = 990, currency = "aud", owner = user) {
    return scalar("SELECT settle_credit_order(NULL,$1,$2,$3,$4,$5)", [
      session,
      owner,
      price,
      currency,
      "pi_local",
    ]);
  }
  await t.test(
    "additive migration can run twice and only the service role may execute",
    async () => {
      await migrate(db, "038");
      for (const fn of [
        "apply_credit_change(uuid,integer,text,text,text,boolean,boolean)",
        "settle_credit_order(uuid,text,uuid,integer,text,text)",
      ]) {
        for (const role of ["anon", "authenticated", "service_role"]) {
          assert.equal(
            await scalar("SELECT has_function_privilege($1,$2,'EXECUTE')", [
              role,
              fn,
            ]),
            role === "service_role",
          );
        }
      }
    },
  );
  await t.test(
    "insufficient balance and duplicate operations preserve the journal",
    async () => {
      assert.deepEqual(await change(-100, "gen_quiz"), {
        ok: false,
        code: "insufficient",
        required: 100,
        balance: 0,
      });
      assert.equal((await change(5, "welcome_bonus", null, true)).balance, 5);
      assert.equal(
        (await change(5, "welcome_bonus", null, true)).duplicate,
        true,
      );
      assert.equal(
        (await change(-20, "admin_grant", null, false, true)).transaction
          .amount,
        -5,
      );
      assert.equal(await balance(), 0);
      assert.equal(
        await scalar("select count(*)::int from credit_transactions"),
        2,
      );
    },
  );
  await t.test(
    "unknown orders, amount, currency and account mismatches cannot settle",
    async () => {
      await db.query(
        "INSERT INTO credit_orders(id,user_id,stripe_session_id,credits_amount,price_cents) VALUES($1,$2,'cs_1',1000,990)",
        [id, user],
      );
      assert.equal((await stripe("absent")).code, "missing");
      assert.equal((await stripe("cs_1", 100)).code, "mismatch");
      assert.equal((await stripe("cs_1", 990, "usd")).code, "mismatch");
      assert.equal((await stripe("cs_1", 990, "aud", id)).code, "mismatch");
      assert.equal(await balance(), 0);
    },
  );
  await t.test(
    "a journal error leaves both the order and the balance untouched",
    async () => {
      await db.exec(
        "ALTER TABLE credit_transactions ADD CONSTRAINT injected_failure CHECK(type <> 'purchase')",
      );
      await assert.rejects(stripe("cs_1"), /injected_failure/);
      assert.equal(
        await scalar("SELECT status FROM credit_orders WHERE id=$1", [id]),
        "pending",
      );
      assert.equal(await balance(), 0);
      await db.exec(
        "ALTER TABLE credit_transactions DROP CONSTRAINT injected_failure",
      );
    },
  );
  await t.test(
    "replayed events and an admin retry issue credits exactly once",
    async () => {
      assert.equal((await stripe("cs_1")).credits_granted, 1000);
      assert.equal((await stripe("cs_1")).duplicate, true);
      assert.equal(
        (await scalar("SELECT settle_credit_order($1)", [id])).credits_granted,
        0,
      );
      const second = await scalar(
        "INSERT INTO credit_orders(user_id,stripe_session_id,credits_amount,price_cents) VALUES($1,'cs_2',1000,990) returning id",
        [user],
      );
      assert.equal(
        (await scalar("SELECT settle_credit_order($1)", [second]))
          .credits_granted,
        1000,
      );
      assert.equal((await stripe("cs_2")).credits_granted, 0);
      assert.equal(await balance(), 2000);
      assert.equal(
        await scalar(
          "select count(*)::int from credit_transactions where type='purchase'",
        ),
        2,
      );
      assert.equal(
        await scalar("select sum(amount)::int from credit_transactions"),
        2000,
      );
    },
  );
});
