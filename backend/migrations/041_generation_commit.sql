-- The persistent queue (015, 017–019) also owns interactive classes. Reclaimed
-- work can finish only while it still holds its unique claim token.
-- Deploy with 021_classrooms, 026, 027, 029 and 038 already installed.
BEGIN;

-- Reclaims on the same clock tick must still have different owners.
ALTER TABLE public.generation_jobs ADD COLUMN IF NOT EXISTS claim_id uuid;
CREATE OR REPLACE FUNCTION public.claim_next_generation_job()
RETURNS SETOF public.generation_jobs
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    UPDATE public.generation_jobs AS j
    SET status='processing', updated_at=now(), claim_id=gen_random_uuid(), error_msg=NULL
    WHERE j.id = (
        SELECT id FROM public.generation_jobs WHERE status='pending'
        ORDER BY created_at, id FOR UPDATE SKIP LOCKED LIMIT 1
    ) RETURNING j.*;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_classroom(
    p_user_id uuid, p_course_id uuid, p_artifact_ids bigint[],
    p_price integer, p_max_inflight integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    queue record;
    receipt jsonb;
BEGIN
    IF p_price <= 0 OR coalesce(cardinality(p_artifact_ids),0) = 0 THEN
        RAISE EXCEPTION 'Missing classroom inputs';
    END IF;
    IF (SELECT count(*) FROM public.artifacts WHERE course_id=p_course_id
        AND id=ANY(p_artifact_ids) AND status='approved' AND file_type='pdf')
        <> cardinality(p_artifact_ids) THEN
        RETURN jsonb_build_object('ok',false,'code','unavailable');
    END IF;
    SELECT * INTO STRICT queue FROM public.enqueue_generation_job(
        p_user_id,p_course_id,'classroom',
        jsonb_build_object('artifact_ids',p_artifact_ids,'progress',0),p_max_inflight);
    IF NOT queue.accepted THEN RETURN jsonb_build_object('ok',false,'code','busy'); END IF;
    receipt := public.apply_credit_change(
        p_user_id,-p_price,'gen_classroom',queue.job_id::text,NULL,true);
    IF NOT (receipt->>'ok')::boolean THEN
        DELETE FROM public.generation_jobs WHERE id=queue.job_id;
        RETURN receipt;
    END IF;
    RETURN jsonb_build_object('ok',true,'job_id',queue.job_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_generation(
    p_job_id uuid, p_user_id uuid, p_claim_id uuid,
    p_price integer, p_result jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    job public.generation_jobs%ROWTYPE;
    receipt jsonb;
    output_key bigint;
    lesson_key text;
    session_key text;
    movement text;
    payload jsonb;
BEGIN
    SELECT * INTO job FROM public.generation_jobs WHERE id=p_job_id AND user_id=p_user_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
    IF job.status='done' THEN
        RETURN jsonb_build_object('ok',true,'duplicate',true,'output_id',job.output_id,
            'classroom_id',job.request_payload->>'classroom_id');
    END IF;
    IF job.status<>'processing' OR p_claim_id IS NULL OR job.claim_id IS DISTINCT FROM p_claim_id THEN
        RETURN jsonb_build_object('ok',false,'code','stale');
    END IF;
    IF job.job_type NOT IN ('quiz','flashcards','exam_mock','classroom') OR p_price<=0 THEN
        RAISE EXCEPTION 'Invalid job type or price';
    END IF;
    payload := job.request_payload;
    IF job.job_type <> 'classroom' THEN
        movement := CASE job.job_type WHEN 'quiz' THEN 'gen_quiz'
            WHEN 'flashcards' THEN 'gen_flashcards' ELSE 'gen_exam_mock' END;
        receipt := public.apply_credit_change(p_user_id,-p_price,movement,p_job_id::text,NULL,true);
        IF NOT (receipt->>'ok')::boolean THEN RETURN receipt; END IF;
    END IF;
    IF job.job_type IN ('flashcards','quiz') THEN
        IF coalesce(btrim(p_result->>'content'),'')='' THEN RAISE EXCEPTION 'Empty study output'; END IF;
        INSERT INTO public.outputs(
            user_id,course_id,output_type,content,model_used,scope_set_id,scope_artifact_ids,status
        ) VALUES (
            job.user_id,job.course_id,job.job_type,p_result->>'content',p_result->>'model_used',
            (payload->>'scope_set_id')::bigint,coalesce(p_result->'artifact_ids','[]'::jsonb),'success'
        ) RETURNING id INTO output_key;
    ELSIF job.job_type='exam_mock' THEN
        session_key := payload->>'session_id';
        IF coalesce(session_key,'')='' OR coalesce(jsonb_array_length(p_result->'questions'),0)=0 THEN
            RAISE EXCEPTION 'Empty mock session';
        END IF;
        INSERT INTO public.exam_questions(
            course_id,source_type,mock_session_id,question_index,question_type,question_text,
            options,correct_answer,explanation,page_image_url,has_visual
        )
        SELECT job.course_id,'mock',session_key,q.question_index,q.question_type,q.question_text,
            q.options,q.correct_answer,q.explanation,q.page_image_url,coalesce(q.has_visual,false)
        FROM jsonb_to_recordset(p_result->'questions') AS q(
            question_index integer, question_type text, question_text text, options jsonb,
            correct_answer text, explanation text, page_image_url text, has_visual boolean
        );
    ELSE
        IF coalesce(jsonb_array_length(p_result->'scenes'),0)=0 THEN RAISE EXCEPTION 'Empty classroom'; END IF;
        INSERT INTO public.classrooms(user_id,course_id,title,scenes,artifact_ids)
        VALUES(job.user_id,job.course_id,coalesce(p_result->>'title','互动课堂'),p_result->'scenes',
            ARRAY(SELECT value::integer FROM jsonb_array_elements_text(payload->'artifact_ids')))
        RETURNING id INTO lesson_key;
        payload := payload || jsonb_build_object('classroom_id',lesson_key,'progress',100);
    END IF;
    UPDATE public.generation_jobs
     SET output_id=output_key,status='done',error_msg=NULL,updated_at=now(),request_payload=payload
     WHERE id=p_job_id;
    RETURN jsonb_build_object('ok',true,'output_id',output_key,'classroom_id',lesson_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_generation(
    p_job_id uuid, p_claim_id uuid, p_message text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    job public.generation_jobs%ROWTYPE;
    amount_paid integer;
BEGIN
    SELECT * INTO job FROM public.generation_jobs WHERE id=p_job_id FOR UPDATE;
    IF NOT FOUND OR job.status<>'processing' OR p_claim_id IS NULL OR job.claim_id IS DISTINCT FROM p_claim_id THEN
        RETURN jsonb_build_object('ok',false,'code','stale');
    END IF;
    IF job.job_type='classroom' THEN
        SELECT -amount INTO amount_paid FROM public.credit_transactions
         WHERE user_id=job.user_id AND type='gen_classroom' AND ref_id=p_job_id::text LIMIT 1;
        IF amount_paid > 0 THEN
            PERFORM public.apply_credit_change(job.user_id,amount_paid,'refund',p_job_id::text,
                '互动课堂生成失败退款', true);
        END IF;
    END IF;
    UPDATE public.generation_jobs SET status='failed',error_msg=left(p_message,500),updated_at=now()
    WHERE id=p_job_id;
    RETURN jsonb_build_object('ok',true);
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_classroom(uuid,uuid,bigint[],integer,integer),
    public.complete_generation(uuid,uuid,uuid,integer,jsonb),
    public.fail_generation(uuid,uuid,text),
    public.enqueue_generation_job(uuid,uuid,text,jsonb,integer),
    public.claim_next_generation_job()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_classroom(uuid,uuid,bigint[],integer,integer),
    public.complete_generation(uuid,uuid,uuid,integer,jsonb),
    public.fail_generation(uuid,uuid,text),
    public.enqueue_generation_job(uuid,uuid,text,jsonb,integer),
    public.claim_next_generation_job()
    TO service_role;
COMMIT;
