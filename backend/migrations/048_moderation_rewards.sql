-- Keep manual review status and its one-credit award in the same transaction.
-- Requires 003, 011, 012 and 038. No retroactive awards for old reviews.
BEGIN;
ALTER TABLE public.user_feedback DROP CONSTRAINT IF EXISTS user_feedback_status_check;
ALTER TABLE public.user_feedback ADD CONSTRAINT user_feedback_status_check
    CHECK (status IN ('pending','in_progress','resolved','adopted'));

CREATE OR REPLACE FUNCTION public.moderate_feedback(p_id uuid, p_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    item public.user_feedback%ROWTYPE;
    movement jsonb;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('pending','in_progress','resolved','adopted') THEN
        RAISE EXCEPTION 'Invalid feedback status';
    END IF;
    SELECT * INTO item FROM public.user_feedback WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
    IF item.status=p_status THEN
        RETURN jsonb_build_object('ok',true,'changed',false,'item',to_jsonb(item));
    END IF;
    UPDATE public.user_feedback SET status=p_status WHERE id=p_id RETURNING * INTO item;
    IF p_status='adopted' AND item.user_id IS NOT NULL THEN
        movement:=public.apply_credit_change(item.user_id,1,'feedback_adopted',p_id::text,'反馈被采纳',true);
        IF (movement->>'ok')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed to confirm award'; END IF;
    END IF;
    RETURN jsonb_build_object('ok',true,'changed',true,'item',to_jsonb(item));
END;
$$;

CREATE OR REPLACE FUNCTION public.moderate_artifact(p_id bigint,p_status text,p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
    item public.artifacts%ROWTYPE;
    owner_id uuid;
    movement jsonb;
    reason text:=CASE WHEN p_status='rejected' THEN nullif(btrim(p_reason),'') END;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('approved','rejected') THEN
        RAISE EXCEPTION 'Invalid material status';
    END IF;
    SELECT * INTO item FROM public.artifacts WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
    IF item.status=p_status AND item.reject_reason IS NOT DISTINCT FROM reason THEN
        RETURN jsonb_build_object('ok',true,'changed',false,'item',to_jsonb(item));
    END IF;
    owner_id:=coalesce(item.user_id,item.uploaded_by);
    IF p_status='approved' AND item.status<>'approved' AND owner_id IS NOT NULL THEN
        movement:=public.apply_credit_change(owner_id,1,'artifact_approved',p_id::text,'文件审核通过',true);
        IF (movement->>'ok')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed to confirm award'; END IF;
    END IF;
    UPDATE public.artifacts SET status=p_status,reject_reason=reason WHERE id=p_id RETURNING * INTO item;
    RETURN jsonb_build_object('ok',true,'changed',true,'item',to_jsonb(item));
END;
$$;

REVOKE ALL ON FUNCTION public.moderate_artifact(bigint,text,text),public.moderate_feedback(uuid,text)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_artifact(bigint,text,text),public.moderate_feedback(uuid,text)
TO service_role;
COMMIT;
