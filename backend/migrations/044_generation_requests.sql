-- Resolve the same browser action to the same queue entry, even after it has finished.
-- Pre-existing callers can omit the key. Keys are private to each account.
ALTER TABLE public.generation_jobs ADD COLUMN IF NOT EXISTS request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS generation_request_owner
  ON public.generation_jobs (user_id, request_id) WHERE request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.submit_generation(
    p_user_id uuid, p_course_id uuid, p_job_type text, p_request_id uuid,
    p_payload jsonb, p_max_inflight integer, p_classroom_price integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    previous public.generation_jobs%ROWTYPE;
    admission record;
    result jsonb;
    entry uuid;
    files bigint[];
BEGIN
    IF p_job_type NOT IN ('quiz','flashcards','exam_mock','classroom')
        OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
        RAISE EXCEPTION 'Unknown generation request';
    END IF;
    -- Use the same per-user lock as enqueue_generation_job (019).
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
    IF p_request_id IS NOT NULL THEN
        SELECT * INTO previous FROM public.generation_jobs
         WHERE user_id=p_user_id AND request_id=p_request_id;
        IF FOUND THEN
            -- A mock session is allocated on the server. Classroom progress changes while running.
            IF previous.job_type IS DISTINCT FROM p_job_type
                OR previous.course_id IS DISTINCT FROM p_course_id
                OR (CASE p_job_type
                    WHEN 'classroom' THEN previous.request_payload->'artifact_ids' IS DISTINCT FROM p_payload->'artifact_ids'
                    WHEN 'exam_mock' THEN previous.request_payload - 'session_id' IS DISTINCT FROM p_payload - 'session_id'
                    ELSE previous.request_payload IS DISTINCT FROM p_payload
                END) THEN
                RETURN jsonb_build_object('ok',false,'code','conflict');
            END IF;
            RETURN jsonb_build_object('ok',true,'job_id',previous.id,
                'session_id',previous.request_payload->>'session_id','duplicate',true);
        END IF;
    END IF;

    IF p_job_type='classroom' THEN
        files := ARRAY(SELECT value::bigint FROM jsonb_array_elements_text(p_payload->'artifact_ids'));
        result := public.enqueue_classroom(p_user_id,p_course_id,files,p_classroom_price,p_max_inflight);
        IF NOT (result->>'ok')::boolean THEN RETURN result; END IF;
        entry := (result->>'job_id')::uuid;
    ELSE
        SELECT * INTO STRICT admission FROM public.enqueue_generation_job(
            p_user_id,p_course_id,p_job_type,p_payload,p_max_inflight);
        IF NOT admission.accepted THEN
            RETURN jsonb_build_object('ok',false,'code','busy');
        END IF;
        entry := admission.job_id;
    END IF;
    IF p_request_id IS NOT NULL THEN
        UPDATE public.generation_jobs SET request_id=p_request_id WHERE id=entry;
    END IF;
    RETURN jsonb_build_object('ok',true,'job_id',entry,'session_id',p_payload->>'session_id');
END;
$$;

REVOKE ALL ON FUNCTION public.submit_generation(uuid,uuid,text,uuid,jsonb,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_generation(uuid,uuid,text,uuid,jsonb,integer,integer)
  TO service_role;
