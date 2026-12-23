-- Course selection and each one-time unlock commit the entitlement and debit
-- together. Migrations 014, 022, 025, 030 and 038 must already be present.
BEGIN;

CREATE OR REPLACE FUNCTION public.lock_study_account(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.user_credits(user_id) VALUES(p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
    PERFORM balance FROM public.user_credits WHERE user_id=p_user_id FOR UPDATE;
END;
$$;

CREATE OR REPLACE FUNCTION public.enroll_with_credits(
    p_user_id uuid, p_course_id uuid, p_term text, p_year integer, p_limit integer, p_cost integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    enrolled public.enrollments%ROWTYPE;
    receipt jsonb;
BEGIN
    IF p_cost < 0 OR p_limit < 0 THEN RAISE EXCEPTION 'Invalid enrollment policy'; END IF;
    PERFORM public.lock_study_account(p_user_id);
    PERFORM 1 FROM public.courses WHERE id=p_course_id FOR KEY SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
    IF EXISTS (SELECT FROM public.enrollments WHERE user_id=p_user_id
               AND course_id=p_course_id AND term=p_term AND year=p_year) THEN
        RETURN jsonb_build_object('ok',false,'code','enrolled');
    END IF;
    IF (SELECT count(*) FROM public.enrollments
        WHERE user_id=p_user_id AND term=p_term AND year=p_year) >= p_limit THEN
        RETURN jsonb_build_object('ok',false,'code','full');
    END IF;
    receipt := public.apply_credit_change(p_user_id,-p_cost,'enroll_course',p_course_id::text);
    IF NOT (receipt->>'ok')::boolean THEN RETURN receipt; END IF;
    INSERT INTO public.enrollments(user_id,course_id,term,year)
    VALUES (p_user_id,p_course_id,p_term,p_year) RETURNING * INTO enrolled;
    RETURN jsonb_build_object('ok',true,'enrollment',to_jsonb(enrolled));
END;
$$;

CREATE OR REPLACE FUNCTION public.unlock_study_content(
    p_user_id uuid, p_course_id uuid, p_kind text, p_cost integer, p_artifact_id bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    prior boolean;
    movement text;
    ref text;
    receipt jsonb;
BEGIN
    IF p_cost < 0 THEN RAISE EXCEPTION 'Invalid unlock cost'; END IF;
    PERFORM public.lock_study_account(p_user_id);
    IF p_kind='past_exam' THEN
        PERFORM 1 FROM public.artifacts WHERE id=p_artifact_id AND course_id=p_course_id
            AND doc_type='past_exam' AND status='approved' FOR SHARE;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
        prior := EXISTS (SELECT FROM public.exam_unlocks
            WHERE user_id=p_user_id AND artifact_id=p_artifact_id);
        ref := p_artifact_id::text;
        movement := 'exam_past_unlock';
    ELSIF p_kind IN ('summary','outline') THEN
        PERFORM 1 FROM public.course_content WHERE course_id=p_course_id
            AND content_type=p_kind AND status='published' FOR SHARE;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
        prior := EXISTS (SELECT FROM public.user_content_unlocks
            WHERE user_id=p_user_id AND course_id=p_course_id AND content_type=p_kind);
        ref := p_course_id::text;
        movement := 'unlock_' || p_kind;
    ELSE
        RAISE EXCEPTION 'Unknown study content type';
    END IF;
    IF prior THEN RETURN jsonb_build_object('ok',true,'already_unlocked',true); END IF;
    receipt := public.apply_credit_change(p_user_id,-p_cost,movement,ref);
    IF NOT (receipt->>'ok')::boolean THEN RETURN receipt; END IF;
    IF p_kind='past_exam' THEN
        INSERT INTO public.exam_unlocks(user_id,artifact_id) VALUES(p_user_id,p_artifact_id);
    ELSE
        INSERT INTO public.user_content_unlocks(user_id,course_id,content_type,credits_spent)
        VALUES(p_user_id,p_course_id,p_kind,p_cost);
    END IF;
    RETURN jsonb_build_object('ok',true,'already_unlocked',false,'credits_spent',p_cost);
END;
$$;

-- A NULL artifact id means the existing "unlock all" action. Lock the eligible
-- files first and charge only the specific ids that will be granted.
CREATE OR REPLACE FUNCTION public.unlock_study_files(
    p_user_id uuid, p_course_id uuid, p_cost integer, p_artifact_id bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    selected public.artifacts%ROWTYPE;
    available bigint[];
    targets bigint[];
    cost integer;
    receipt jsonb;
BEGIN
    IF p_cost < 0 THEN RAISE EXCEPTION 'Invalid file price'; END IF;
    PERFORM public.lock_study_account(p_user_id);
    IF p_artifact_id IS NOT NULL THEN
        SELECT * INTO selected FROM public.artifacts
         WHERE id=p_artifact_id AND course_id=p_course_id FOR SHARE;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
        IF selected.status IS DISTINCT FROM 'approved' THEN
            RETURN jsonb_build_object('ok',false,'code','unapproved');
        END IF;
        IF selected.user_id=p_user_id OR EXISTS (
            SELECT FROM public.user_unlocked_files
            WHERE user_id=p_user_id AND artifact_id=p_artifact_id
        ) THEN
            RETURN jsonb_build_object('ok',true,'already_unlocked',true,'storage_url',selected.storage_url);
        END IF;
        targets := ARRAY[p_artifact_id];
    ELSE
        available := ARRAY(SELECT id FROM public.artifacts
          WHERE course_id=p_course_id AND status='approved' AND user_id IS DISTINCT FROM p_user_id
          ORDER BY id FOR SHARE);
        targets := ARRAY(SELECT id FROM unnest(available) AS f(id)
          WHERE NOT EXISTS (SELECT FROM public.user_unlocked_files
                 WHERE user_id=p_user_id AND artifact_id=f.id));
    END IF;
    cost := cardinality(targets) * p_cost;
    IF cardinality(targets) > 0 THEN
        receipt := public.apply_credit_change(p_user_id, -cost,
            CASE WHEN p_artifact_id IS NULL THEN 'unlock_all' ELSE 'unlock_upload' END,
            p_artifact_id::text,
            CASE WHEN p_artifact_id IS NULL THEN '批量解锁资料 ' || cardinality(targets) || ' 份'
                 ELSE '解锁资料 ' || selected.file_name END);
        IF NOT (receipt->>'ok')::boolean THEN RETURN receipt; END IF;
        INSERT INTO public.user_unlocked_files(user_id,artifact_id)
        SELECT p_user_id,id FROM unnest(targets) AS f(id);
    END IF;
    IF p_artifact_id IS NOT NULL THEN
        RETURN jsonb_build_object('ok',true,'already_unlocked',false,'storage_url',selected.storage_url);
    END IF;
    RETURN jsonb_build_object('ok',true,'locked_count',cardinality(available),
        'unlocked_count',cardinality(targets),'credits_spent',cost);
END;
$$;

REVOKE ALL ON FUNCTION public.lock_study_account(uuid),
    public.enroll_with_credits(uuid,uuid,text,integer,integer,integer),
    public.unlock_study_content(uuid,uuid,text,integer,bigint),
    public.unlock_study_files(uuid,uuid,integer,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_study_account(uuid),
    public.enroll_with_credits(uuid,uuid,text,integer,integer,integer),
    public.unlock_study_content(uuid,uuid,text,integer,bigint),
    public.unlock_study_files(uuid,uuid,integer,bigint)
    TO service_role;

COMMIT;
