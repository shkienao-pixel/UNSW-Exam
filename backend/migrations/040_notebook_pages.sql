-- Migration 037 added a page column, but 035 still restricted each notebook to
-- one row. Create replacement indexes before removing the old uniqueness rules.
BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS block_notes_global_page_idx
  ON public.block_notes (user_id, page) WHERE course_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS block_notes_course_page_idx
  ON public.block_notes (user_id, course_id, page) WHERE course_id IS NOT NULL;
DROP INDEX IF EXISTS public.block_notes_user_global_idx;
DROP INDEX IF EXISTS public.block_notes_user_course_idx;

CREATE OR REPLACE FUNCTION public.save_block_note(
    p_user_id text, p_course_id text, p_page integer, p_content jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    saved uuid;
BEGIN
    IF p_page NOT BETWEEN 1 AND 20 OR jsonb_typeof(p_content) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid notebook page';
    END IF;
    IF p_course_id IS NULL THEN
        INSERT INTO public.block_notes(user_id,page,content)
        VALUES(p_user_id,p_page,p_content)
        ON CONFLICT (user_id,page) WHERE course_id IS NULL
        DO UPDATE SET content=excluded.content, updated_at=now()
        RETURNING id INTO saved;
    ELSE
        INSERT INTO public.block_notes(user_id,course_id,page,content)
        VALUES(p_user_id,p_course_id,p_page,p_content)
        ON CONFLICT (user_id,course_id,page) WHERE course_id IS NOT NULL
        DO UPDATE SET content=excluded.content, updated_at=now()
        RETURNING id INTO saved;
    END IF;
    RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.save_block_note(text,text,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_block_note(text,text,integer,jsonb) TO service_role;
COMMIT;
