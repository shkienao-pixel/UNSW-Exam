const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const { uuid_ossp } = require("@electric-sql/pglite/contrib/uuid_ossp");
const { migrate } = require("./fixture.cjs");

// A minimal local stand-in for managed Supabase schemas. Run the real migration
// files byte for byte, including the legacy migrations with duplicate numbers.
test("fresh installation from the complete SQL history", async (t) => {
  const db = new PGlite({ extensions: { "uuid-ossp": uuid_ossp } });
  t.after(() => db.close());
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid language sql as $$ SELECT NULL::uuid $$;
      CREATE FUNCTION auth.role() RETURNS text language sql as $$ SELECT 'authenticated'::text $$;
      CREATE SCHEMA storage; CREATE TABLE storage.buckets (id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE TABLE storage.objects (id uuid PRIMARY KEY,bucket_id text,name text,owner uuid);
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,UPDATE,DELETE,INSERT ON TABLES TO anon,authenticated,service_role;`);
  const files = fs
    .readdirSync(path.resolve(__dirname, "../../migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    try {
      await migrate(db, file);
    } catch (e) {
      throw new Error(file + " failed: " + e.message, { cause: e });
    }
  }
  const verify = fs.readFileSync(
    path.resolve(__dirname, "../../scripts/verify_schema.sql"), "utf8",
  );
  await t.test("the read-only release check identifies accidental grants and missing indexes", async () => {
    await db.exec(verify);
    for (const [statement, failure] of [
      ["GRANT SELECT ON public.credit_orders TO anon", /Unexpected direct API privilege/],
      ["DROP INDEX public.api_keys_one_active", /Missing or invalid unique index/],
      ["GRANT EXECUTE ON FUNCTION public.claim_next_generation_job() TO authenticated", /Unexpected API access/],
    ]) {
      await db.exec("BEGIN");
      try {
        await db.exec(statement);
        await assert.rejects(db.exec(verify), failure);
      } finally {
        await db.exec("ROLLBACK");
      }
    }
    await db.exec(verify);
  });
  const value = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const user = randomUUID(),
    other = randomUUID();
  await db.query(
    "insert into auth.users(id,email_confirmed_at) values($1,now()), ($2,now())",
    [user, other],
  );
  const course = await value(
    "insert into courses(code,name) values('COMP9517','Vision') returning id",
  );
  const upload = (owner, type, hash) =>
    value(
      "insert into artifacts(course_id,user_id,uploaded_by,file_name,file_hash,file_type,status) values($1,$2,$2,'lecture',$3,$4,'pending') returning id",
      [course, owner, hash, type],
    );
  const balance = () =>
    value(
      "select coalesce(sum(balance),0) from user_credits where user_id=$1",
      [user],
    );
  const review = (id, status, reason = null) =>
    value("select moderate_artifact($1,$2,$3)", [id, status, reason]);
  const resolve = (id, status) =>
    value("select moderate_feedback($1,$2)", [id, status]);

  await t.test(
    "storage uploads work without local paths and deduplicate by owner",
    async () => {
      const text = await upload(user, "text", "same");
      assert.notEqual(await upload(other, "text", "same"), text);
      await assert.rejects(upload(user, "text", "same"), /unique/);
      await upload(user, "notebook", "different");
      assert.equal(
        await value(
          "select 'application/x-ipynb+json'=any(allowed_mime_types) from storage.buckets where id='artifacts'",
        ),
        true,
      );
      await assert.rejects(upload(user, "made_up", "none"), /check constraint/);
      assert.equal((await review(99999, "approved")).code, "missing");
      assert.equal((await review(text, "approved")).changed, true);
      assert.equal((await review(text, "approved")).changed, false);
      assert.equal(
        (await review(text, "rejected", " format ")).item.reject_reason,
        "format",
      );
      assert.equal((await review(text, "approved")).item.reject_reason, null);
      assert.equal(Number(await balance()), 1);
      const admin = await upload(null, "pdf", "admin");
      assert.equal((await review(admin, "approved")).changed, true);
      assert.equal(Number(await balance()), 1);
      assert.equal(
        await value(
          "select count(*) from credit_transactions where type='artifact_approved'",
        ),
        1,
      );
    },
  );
  await t.test(
    "a failed grant cannot leave a review marked as rewarded",
    async () => {
      const id = await value(
        "insert into user_feedback(user_id,content,page_url) values($1,'suggestion','/dashboard') returning id",
        [user],
      );
      const paper = await upload(user, "pdf", "another");
      await db.exec(
        "alter table credit_transactions add constraint block_grant check(amount<>1) not valid",
      );
      await assert.rejects(resolve(id, "adopted"), /block_grant/);
      await assert.rejects(review(paper, "approved"), /block_grant/);
      assert.equal(
        await value("select status from user_feedback where id=$1", [id]),
        "pending",
      );
      assert.equal(
        await value("select status from artifacts where id=$1", [paper]),
        "pending",
      );
      await db.exec(
        "alter table credit_transactions drop constraint block_grant",
      );
      for (const status of [
        "in_progress",
        "adopted",
        "resolved",
        "adopted",
        "adopted",
      ])
        assert.equal((await resolve(id, status)).item.status, status);
      assert.equal((await resolve(randomUUID(), "resolved")).code, "missing");
      assert.equal(
        await value(
          "select count(*) from credit_transactions where type='feedback_adopted'",
        ),
        1,
      );
      assert.equal(Number(await balance()), 2);
    },
  );
  await t.test(
    "all new scripts can be reapplied without removing study data",
    async () => {
      for (const file of files.filter((f) => parseInt(f) >= 38))
        await migrate(db, file);
      assert.equal(Number(await balance()), 2);
      assert.equal(
        await value(
          "select count(*) from user_feedback where status='adopted'",
        ),
        1,
      );
    },
  );

  await t.test(
    "PostgREST only grants app table access to the server role",
    async () => {
      for (const name of [
        "api_keys",
        "credit_orders",
        "user_credits",
        "artifacts",
        "generation_jobs",
        "course_content",
        "exam_unlocks",
        "exam_attempts",
        "user_feedback",
        "block_notes",
      ]) {
        for (const role of ["anon", "authenticated"]) {
          assert.equal(
            await value(
              "select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE')",
              [role, name],
            ),
            false,
          );
          assert.equal(
            await value(
              "select relrowsecurity from pg_class where oid=$1::regclass",
              ["public." + name],
            ),
            true,
          );
        }
        assert.equal(
          await value(
            "select has_table_privilege('service_role',$1,'SELECT')",
            [name],
          ),
          true,
        );
      }
      for (const name of [
        "claim_next_generation_job()",
        "enqueue_generation_job(uuid,uuid,text,jsonb,integer)",
        "search_chunks_fts(uuid,text,integer,integer[])",
        "moderate_feedback(uuid,text)",
        "apply_credit_change(uuid,integer,text,text,text,boolean,boolean)",
      ]) {
        for (const role of ["anon", "authenticated", "service_role"]) {
          assert.equal(
            await value("select has_function_privilege($1,$2,'EXECUTE')", [
              role,
              name,
            ]),
            role === "service_role",
          );
        }
      }
      assert.equal(
        await value(
          "select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('users_upload_own','users_read_own','service_manage_storage')",
        ),
        0,
      );
      await db.exec("SET ROLE service_role");
      try {
        const material = await upload(other, "pdf", "after-role-change");
        assert.equal(
          (await review(material, "approved")).item.status,
          "approved",
        );
        assert.equal(
          await value("select balance from user_credits where user_id=$1", [
            other,
          ]),
          1,
        );
      } finally {
        await db.exec("RESET ROLE");
      }
    },
  );
});
