-- Standalone classroom drafts (Next /api/classroom/*). These are not purchased
-- course classrooms. No credits, course materials or account tokens are stored here.
CREATE TABLE IF NOT EXISTS public.studio_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    writer uuid NOT NULL DEFAULT gen_random_uuid(),
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','failed','succeeded')),
    step text NOT NULL DEFAULT 'queued',
    progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    message text NOT NULL DEFAULT 'Classroom generation job queued',
    scenes integer NOT NULL DEFAULT 0 CHECK (scenes >= 0),
    total integer,
    lesson jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status='succeeded') = (lesson IS NOT NULL)),
    CHECK (status<>'succeeded' OR (progress=100 AND scenes>0))
);
CREATE INDEX IF NOT EXISTS studio_jobs_owner_active ON public.studio_jobs(user_id,updated_at)
    WHERE status IN ('queued','running');
ALTER TABLE public.studio_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.studio_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.studio_jobs TO service_role;

CREATE OR REPLACE FUNCTION public.begin_studio_job(p_user_id uuid, p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE new_job public.studio_jobs%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
    UPDATE public.studio_jobs SET status='failed',step='failed',message='Generation timed out',updated_at=now()
        WHERE user_id=p_user_id AND status IN ('queued','running') AND updated_at < now()-interval '30 minutes';
    IF (SELECT count(*) FROM public.studio_jobs WHERE user_id=p_user_id
        AND status IN ('queued','running'))>=greatest(0,p_limit) THEN
        RETURN jsonb_build_object('ok',false,'code','busy');
    END IF;
    INSERT INTO public.studio_jobs(user_id) VALUES(p_user_id) RETURNING * INTO new_job;
    RETURN jsonb_build_object('ok',true,'id',new_job.id,'writer',new_job.writer);
END;
$$;
REVOKE ALL ON FUNCTION public.begin_studio_job(uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_studio_job(uuid,integer) TO service_role;
