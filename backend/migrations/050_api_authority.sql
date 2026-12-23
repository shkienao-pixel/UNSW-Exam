-- PostgREST data access for this app goes through the FastAPI service client.
-- Scope changes to tables and legacy RPCs created by Exam Master. Keep Auth,
-- Storage, unrelated schemas, and the role defaults of the project intact.
BEGIN;

DO $$
DECLARE
    relation text;
    seq record;
BEGIN
    FOREACH relation IN ARRAY ARRAY[
        'api_keys','artifact_chunks','artifacts','block_notes','cards','classroom_jobs','classrooms',
        'course_content','course_review_nodes','course_review_settings','courses','credit_orders',
        'credit_transactions','decks','enrollments','exam_attempts','exam_question_favorites',
        'exam_questions','exam_submission_receipts','exam_unlocks','flashcard_mistakes','flashcards',
        'generation_jobs','invites','mistakes','operation_metrics','outputs','planner_blueprints',
        'planner_progress','scope_set_items','scope_sets','studio_jobs','user_content_unlocks',
        'user_credits','user_feedback','user_notes','user_rate_limits','user_unlocked_files'
    ] LOOP
        IF to_regclass(format('public.%I',relation)) IS NULL THEN CONTINUE; END IF;
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated',relation);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role',relation);
        FOR seq IN
            SELECT pg_get_serial_sequence(format('public.%I',relation),column_name) AS name
            FROM information_schema.columns WHERE table_schema='public' AND table_name=relation
            AND (column_default LIKE 'nextval(%' OR is_identity='YES')
        LOOP
            IF seq.name IS NULL THEN CONTINUE; END IF;
            EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC,anon,authenticated',seq.name);
            EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO service_role',seq.name);
        END LOOP;
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_generation_job(uuid,uuid,text,jsonb,integer),
  public.claim_next_generation_job(),public.search_chunks_fts(uuid,text,integer,integer[])
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_generation_job(uuid,uuid,text,jsonb,integer),
  public.claim_next_generation_job(),public.search_chunks_fts(uuid,text,integer,integer[]) TO service_role;

-- These policies came from 003/004. Files are served by the application after
-- access checks. Other bucket policies are not modified.
DROP POLICY IF EXISTS "service_manage_courses" ON public.courses;
DROP POLICY IF EXISTS "service_update_artifacts" ON public.artifacts;
DROP POLICY IF EXISTS "users_read_own" ON storage.objects;
DROP POLICY IF EXISTS "users_upload_own" ON storage.objects;
DROP POLICY IF EXISTS "service_manage_storage" ON storage.objects;

COMMIT;
