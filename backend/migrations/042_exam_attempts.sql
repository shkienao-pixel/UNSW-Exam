-- Keep all answers, mistake state and the single 50-credit debit in one transaction.
-- Requires 026, 030, 031 and 038.
BEGIN;

CREATE OR REPLACE FUNCTION public.save_exam_attempts(
    p_user_id uuid, p_course_id uuid, p_submission_id uuid, p_cost integer, p_attempts jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    receipt jsonb;
    checked_count integer;
    total integer := jsonb_array_length(p_attempts);
BEGIN
    IF p_cost IS NULL OR p_cost <= 0 OR p_submission_id IS NULL OR coalesce(total,0)=0 THEN
        RETURN jsonb_build_object('ok',false,'code','invalid');
    END IF;
    -- Every id must be unique, belong to this course, and still be accessible.
    SELECT count(DISTINCT q.id) INTO checked_count
    FROM jsonb_to_recordset(p_attempts) a(question_id bigint,user_answer text,is_correct boolean)
    JOIN public.exam_questions q ON q.id=a.question_id AND q.course_id=p_course_id
    WHERE a.is_correct IS NOT NULL AND a.user_answer IS NOT NULL
      AND (q.source_type='mock' OR EXISTS (
          SELECT 1 FROM public.exam_unlocks u
          WHERE u.user_id=p_user_id AND u.artifact_id=q.artifact_id
      ));
    IF checked_count<>total THEN
        RETURN jsonb_build_object('ok',false,'code','unavailable');
    END IF;
    receipt := public.apply_credit_change(
        p_user_id,-p_cost,'exam_submit',p_submission_id::text,NULL,true);
    IF NOT (receipt->>'ok')::boolean OR (receipt->>'duplicate')::boolean THEN
        RETURN receipt;
    END IF;
    INSERT INTO public.exam_attempts AS old
        (user_id,question_id,course_id,user_answer,is_correct,feedback,mistake_status)
    SELECT p_user_id, a.question_id,p_course_id,a.user_answer,a.is_correct,a.feedback,
           CASE WHEN NOT a.is_correct THEN 'active' END
    FROM jsonb_to_recordset(p_attempts) a(
        question_id bigint,user_answer text,is_correct boolean,feedback text)
    ORDER BY a.question_id
    ON CONFLICT(user_id,question_id) DO UPDATE SET
        user_answer=excluded.user_answer,course_id=excluded.course_id,is_correct=excluded.is_correct,
        feedback=excluded.feedback,created_at=now(),
        mistake_status=CASE WHEN excluded.is_correct THEN old.mistake_status ELSE 'active' END,
        mastered_at=CASE WHEN excluded.is_correct THEN old.mastered_at ELSE NULL END;
    RETURN receipt;
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_exam_favorite(
    p_user_id uuid,p_course_id uuid,p_question_id bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.exam_questions q
         WHERE q.id=p_question_id AND q.course_id=p_course_id
           AND (q.source_type='mock' OR EXISTS(
               SELECT 1 FROM public.exam_unlocks u
                WHERE u.user_id=p_user_id AND u.artifact_id=q.artifact_id))
    ) THEN
        RETURN jsonb_build_object('ok',false,'code','unavailable');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || '/' || p_question_id::text,0));
    DELETE FROM public.exam_question_favorites
      WHERE user_id=p_user_id AND question_id=p_question_id;
    IF FOUND THEN
        RETURN jsonb_build_object('ok',true,'is_favorite',false);
    END IF;
    INSERT INTO public.exam_question_favorites(user_id,course_id,question_id)
    VALUES(p_user_id,p_course_id,p_question_id);
    RETURN jsonb_build_object('ok',true,'is_favorite',true);
END;
$$;

REVOKE ALL ON FUNCTION public.save_exam_attempts(uuid,uuid,uuid,integer,jsonb),
    public.toggle_exam_favorite(uuid,uuid,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_exam_attempts(uuid,uuid,uuid,integer,jsonb),
    public.toggle_exam_favorite(uuid,uuid,bigint) TO service_role;
COMMIT;
