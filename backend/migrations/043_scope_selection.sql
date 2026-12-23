-- Replace the complete selection, with the parent scope locked and all ids validated first.
BEGIN;
CREATE OR REPLACE FUNCTION public.replace_study_scope(
    p_user_id uuid,p_course_id uuid,p_scope_id bigint,p_artifact_ids bigint[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    selected bigint[];
BEGIN
    PERFORM 1 FROM public.scope_sets
     WHERE id=p_scope_id AND user_id=p_user_id AND course_id=p_course_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok',false,'code','missing');
    END IF;
    selected := ARRAY(SELECT DISTINCT id FROM unnest(p_artifact_ids) AS file(id));
    IF EXISTS (
        SELECT 1 FROM unnest(selected) AS choice(id)
        WHERE NOT EXISTS (
            SELECT 1 FROM public.artifacts a
            WHERE a.id=choice.id AND a.course_id=p_course_id AND a.status='approved'
              AND (a.user_id=p_user_id OR EXISTS(
                  SELECT 1 FROM public.user_unlocked_files u
                   WHERE u.user_id=p_user_id AND u.artifact_id=a.id))
        )
    ) THEN
        RETURN jsonb_build_object('ok',false,'code','unavailable');
    END IF;
    DELETE FROM public.scope_set_items WHERE scope_set_id=p_scope_id AND NOT artifact_id=ANY(selected);
    INSERT INTO public.scope_set_items(scope_set_id,artifact_id)
        SELECT p_scope_id, id FROM unnest(selected) AS choice(id) ON CONFLICT DO NOTHING;
    UPDATE public.scope_sets SET updated_at=now() WHERE id=p_scope_id;
    RETURN jsonb_build_object('ok',true,'count',cardinality(selected));
END;
$$;
REVOKE ALL ON FUNCTION public.replace_study_scope(uuid,uuid,bigint,bigint[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_study_scope(uuid,uuid,bigint,bigint[]) TO service_role;
COMMIT;
