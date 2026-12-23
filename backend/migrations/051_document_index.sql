-- One revision of a file's SQL passages is visible at a time.
-- Chroma is a disposable accelerator. Only these returned, live IDs are trusted.
BEGIN;
CREATE OR REPLACE FUNCTION public.replace_material_chunks(
    p_course_id uuid, p_artifact_id bigint, p_passages text[]
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
    inserted jsonb;
BEGIN
    IF coalesce(cardinality(p_passages),0) = 0 OR EXISTS (
        SELECT 1 FROM unnest(p_passages) AS passage WHERE nullif(btrim(passage), '') IS NULL
    ) THEN
        RAISE EXCEPTION 'INVALID_PASSAGES' USING ERRCODE = '22023';
    END IF;
    -- Serialize concurrent reindexes and recheck approval after any lock wait.
    PERFORM 1 FROM public.artifacts
        WHERE id=p_artifact_id AND course_id=p_course_id AND status='approved'
        FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MATERIAL_NOT_AVAILABLE' USING ERRCODE = 'P0002';
    END IF;

    DELETE FROM public.artifact_chunks WHERE course_id=p_course_id AND artifact_id=p_artifact_id;
    WITH new_rows AS (
        INSERT INTO public.artifact_chunks (course_id,artifact_id,chunk_index,content,char_count)
            SELECT p_course_id,p_artifact_id,(idx-1)::integer,passage,char_length(passage)
            FROM unnest(p_passages) WITH ORDINALITY AS items(passage,idx)
        RETURNING id,chunk_index
    ) SELECT jsonb_agg(id::text ORDER BY chunk_index) INTO inserted FROM new_rows;
    RETURN inserted;
END
$$;
REVOKE ALL ON FUNCTION public.replace_material_chunks(uuid,bigint,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.replace_material_chunks(uuid,bigint,text[]) TO service_role;
COMMIT;
