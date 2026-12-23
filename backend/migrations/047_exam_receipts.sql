-- Recover a lost grade response after the 50-credit transaction commits.
-- Keep a payload fingerprint and grades here. Answers remain in exam_attempts.
-- Requires migrations 038 and 042.
BEGIN;

CREATE TABLE IF NOT EXISTS public.exam_submission_receipts (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    fingerprint text NOT NULL,
    claim_id uuid NOT NULL,
    lease_until timestamptz NOT NULL,
    results jsonb,
    PRIMARY KEY (user_id,request_id),
    CHECK (results IS NULL OR jsonb_typeof(results)='array')
);
ALTER TABLE public.exam_submission_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.exam_submission_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.exam_submission_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.claim_exam_submission(
    p_user_id uuid, p_course_id uuid, p_request_id uuid, p_fingerprint text, p_cost integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    previous public.exam_submission_receipts%ROWTYPE;
    ticket uuid := gen_random_uuid();
    available integer;
BEGIN
    IF p_request_id IS NULL OR p_fingerprint IS NULL OR p_fingerprint !~ '^[a-f0-9]{64}$'
        OR p_cost IS NULL OR p_cost<=0 THEN RAISE EXCEPTION 'Invalid grading request'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || p_request_id::text, 3));
    SELECT * INTO previous FROM public.exam_submission_receipts
        WHERE user_id=p_user_id AND request_id=p_request_id FOR UPDATE;
    IF FOUND THEN
        IF previous.course_id IS DISTINCT FROM p_course_id OR previous.fingerprint IS DISTINCT FROM p_fingerprint THEN
            RETURN jsonb_build_object('ok',false,'code','conflict');
        END IF;
        IF previous.results IS NOT NULL THEN
            RETURN jsonb_build_object('ok',true,'results',previous.results);
        END IF;
        IF previous.lease_until>clock_timestamp() THEN
            RETURN jsonb_build_object('ok',false,'code','pending');
        END IF;
    END IF;
    SELECT balance INTO available FROM public.user_credits WHERE user_id=p_user_id;
    IF coalesce(available,0)<p_cost THEN
        RETURN jsonb_build_object('ok',false,'code','insufficient','balance',coalesce(available,0),'required',p_cost);
    END IF;
    INSERT INTO public.exam_submission_receipts
        (user_id,request_id,course_id,fingerprint,claim_id,lease_until)
    VALUES(p_user_id,p_request_id,p_course_id,p_fingerprint,ticket,clock_timestamp()+interval '10 minutes')
    ON CONFLICT(user_id,request_id) DO UPDATE SET claim_id=ticket,lease_until=excluded.lease_until;
    RETURN jsonb_build_object('ok',true,'claim_id',ticket);
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_exam_submission(
    p_user_id uuid,p_course_id uuid,p_submission_id uuid,p_claim_id uuid,p_cost integer,p_attempts jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    active public.exam_submission_receipts%ROWTYPE;
    movement jsonb;
    grades jsonb;
BEGIN
    SELECT * INTO active FROM public.exam_submission_receipts
      WHERE user_id=p_user_id AND request_id=p_submission_id AND course_id=p_course_id FOR UPDATE;
    IF NOT FOUND OR active.claim_id IS DISTINCT FROM p_claim_id THEN
        RETURN jsonb_build_object('ok',false,'code','stale');
    END IF;
    IF active.results IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'results',active.results); END IF;
    IF active.lease_until<=clock_timestamp() THEN RETURN jsonb_build_object('ok',false,'code','stale'); END IF;
    movement := public.save_exam_attempts(p_user_id,p_course_id,p_submission_id,p_cost,p_attempts);
    IF (movement->>'ok')::boolean IS DISTINCT FROM true THEN RETURN movement; END IF;
    IF (movement->>'duplicate')::boolean THEN
        RETURN jsonb_build_object('ok',false,'code','conflict');
    END IF;
    SELECT jsonb_agg(jsonb_build_object('question_id',entry->'question_id','is_correct',entry->'is_correct',
        'feedback',entry->'feedback') ORDER BY position) INTO grades
        FROM jsonb_array_elements(p_attempts) WITH ORDINALITY AS a(entry,position);
    UPDATE public.exam_submission_receipts SET results=grades
        WHERE user_id=p_user_id AND request_id=p_submission_id;
    RETURN jsonb_build_object('ok',true,'results',grades);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_exam_submission(uuid,uuid,uuid,text,integer),
    public.finish_exam_submission(uuid,uuid,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_exam_submission(uuid,uuid,uuid,text,integer),
    public.finish_exam_submission(uuid,uuid,uuid,uuid,integer,jsonb) TO service_role;
COMMIT;
