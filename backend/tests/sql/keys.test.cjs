const { test } = require("node:test");
const assert = require("node:assert/strict");
const { migrate, setup } = require("./fixture.cjs");

test("legacy duplicate keys and current provider rotations", async (t) => {
  const { db, scalar } = await setup(t);
  await migrate(db, "008");
  await db.exec(
    "insert into api_keys(provider,api_key,updated_at) values ('gemini','example-a',now()),('gemini','example-b',now()),('openai','example-c',now())",
  );
  await migrate(db, "052", "052");
  const active = async (provider = "gemini") =>
    (
      await db.query(
        "select id from api_keys where is_active and provider=$1",
        [provider],
      )
    ).rows.map((row) => Number(row.id));
  const manage = (
    action,
    id = null,
    provider = null,
    value = null,
    label = null,
  ) =>
    scalar("select manage_provider_key($1,$2,$3,$4,$5)", [
      action,
      id,
      provider,
      value,
      label,
    ]);
  await t.test(
    "upgrade retains all credentials and picks one current key per provider",
    async () => {
      assert.equal(await scalar("select count(*)::int from api_keys"), 3);
      assert.deepEqual(await active(), [2]);
      assert.deepEqual(await active("openai"), [3]);
      await assert.rejects(
        db.exec("update api_keys set is_active=true where id=1"),
      );
    },
  );
  await t.test("failed insert leaves the old credential active", async () => {
    await db.exec(
      "alter table api_keys add constraint failed_storage check(label<>'refused')",
    );
    await assert.rejects(
      manage("add", null, "gemini", "enc:fixture", "refused"),
    );
    await assert.rejects(manage("add", null, "gemini", "cleartext"));
    assert.deepEqual(await active(), [2]);
  });
  await t.test(
    "switch and delete return metadata only and cannot change another provider",
    async () => {
      const row = await manage("add", null, "gemini", "enc:fixture", "Demo");
      assert.deepEqual(Object.keys(row).sort(), [
        "id",
        "is_active",
        "label",
        "ok",
        "provider",
      ]);
      assert.deepEqual(await active(), [row.id]);
      assert.equal((await manage("activate", 1)).id, 1);
      assert.deepEqual(await active(), [1]);
      await manage("delete", 1);
      assert.deepEqual(await manage("activate", 1), {
        ok: false,
        code: "missing",
      });
      assert.deepEqual(await active(), []);
      assert.deepEqual(await active("openai"), [3]);
    },
  );
  await t.test("only service_role can invoke the application RPC", async () => {
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal(
        await scalar(
          "select has_function_privilege($1,'public.manage_provider_key(text,bigint,text,text,text)','EXECUTE')",
          [role],
        ),
        role === "service_role",
      );
    }
  });
});
