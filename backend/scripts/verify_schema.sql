-- Run after 038–052 as the database owner. Reads the catalog and a singleton
-- marker only. Does not issue RPCs, change privileges or touch student records.
DO $verification$
DECLARE
    item text;
    target oid;
BEGIN
    FOREACH item IN ARRAY ARRAY[
        'apply_credit_change(uuid,integer,text,text,text,boolean,boolean)',
        'settle_credit_order(uuid,text,uuid,integer,text,text)',
        'lock_study_account(uuid)',
        'enroll_with_credits(uuid,uuid,text,integer,integer,integer)',
        'unlock_study_content(uuid,uuid,text,integer,bigint)',
        'unlock_study_files(uuid,uuid,integer,bigint)',
        'save_block_note(text,text,integer,jsonb)',
        'enqueue_classroom(uuid,uuid,bigint[],integer,integer)',
        'complete_generation(uuid,uuid,uuid,integer,jsonb)',
        'fail_generation(uuid,uuid,text)',
        'enqueue_generation_job(uuid,uuid,text,jsonb,integer)',
        'claim_next_generation_job()',
        'save_exam_attempts(uuid,uuid,uuid,integer,jsonb)',
        'toggle_exam_favorite(uuid,uuid,bigint)',
        'replace_study_scope(uuid,uuid,bigint,bigint[])',
        'submit_generation(uuid,uuid,text,uuid,jsonb,integer,integer)',
        'begin_studio_job(uuid,integer)',
        'record_registration(uuid,text,uuid)',
        'activate_registration(uuid,text)',
        'consume_invite(uuid,integer)',
        'claim_exam_submission(uuid,uuid,uuid,text,integer)',
        'finish_exam_submission(uuid,uuid,uuid,uuid,integer,jsonb)',
        'moderate_artifact(bigint,text,text)',
        'moderate_feedback(uuid,text)',
        'search_chunks_fts(uuid,text,integer,integer[])',
        'replace_material_chunks(uuid,bigint,text[])',
        'manage_provider_key(text,bigint,text,text,text)'
    ] LOOP
        target := to_regprocedure('public.' || item);
        IF target IS NULL THEN
            RAISE EXCEPTION 'Missing function public.%', item;
        END IF;
        IF has_function_privilege('anon', target, 'EXECUTE')
          OR has_function_privilege('authenticated', target, 'EXECUTE')
          OR NOT has_function_privilege('service_role', target, 'EXECUTE') THEN
            RAISE EXCEPTION 'Unexpected API access to public.%', item;
        END IF;
    END LOOP;

    FOREACH item IN ARRAY ARRAY[
        'api_keys','artifacts','artifact_chunks','block_notes','courses',
        'course_content','credit_orders','credit_transactions','enrollments',
        'exam_attempts','exam_questions','exam_submission_receipts','exam_unlocks',
        'generation_jobs','invites','outputs','planner_progress','scope_sets',
        'studio_jobs','user_content_unlocks','user_credits','user_feedback',
        'user_unlocked_files','exam_registrations','registration_cutover'
    ] LOOP
        target := to_regclass('public.' || item);
        IF target IS NULL OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=target) THEN
            RAISE EXCEPTION 'Missing table or RLS on public.%', item;
        END IF;
        IF has_table_privilege('anon',target,'SELECT,INSERT,UPDATE,DELETE')
          OR has_table_privilege('authenticated',target,'SELECT,INSERT,UPDATE,DELETE') THEN
            RAISE EXCEPTION 'Unexpected direct API privilege on public.%', item;
        END IF;
        IF item NOT IN ('exam_registrations','registration_cutover')
          AND NOT has_table_privilege('service_role',target,'SELECT') THEN
            RAISE EXCEPTION 'Service role cannot read public.%', item;
        END IF;
    END LOOP;

    FOREACH item IN ARRAY ARRAY[
        'block_notes_global_page_idx','block_notes_course_page_idx',
        'generation_request_owner','artifacts_course_owner_hash','api_keys_one_active'
    ] LOOP
        IF NOT EXISTS (SELECT FROM pg_index WHERE indexrelid=to_regclass('public.'||item)
                       AND indisunique AND indisvalid AND indisready) THEN
            RAISE EXCEPTION 'Missing or invalid unique index public.%',item;
        END IF;
    END LOOP;
    IF NOT EXISTS (SELECT FROM public.registration_cutover WHERE singleton) THEN
        RAISE EXCEPTION 'Registration cutover is missing';
    END IF;
    IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
                   AND table_name='artifacts' AND column_name='file_path' AND is_nullable='YES') THEN
        RAISE EXCEPTION 'Storage uploads require a nullable artifacts.file_path';
    END IF;
    IF EXISTS (SELECT FROM storage.buckets WHERE id='artifacts' AND public) THEN
        RAISE EXCEPTION 'The artifacts bucket must be private';
    END IF;
END;
$verification$;
