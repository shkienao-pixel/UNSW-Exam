-- Storage-backed files do not have a local path. The same content may be
-- submitted by two people; their approvals and download rights are independent.
BEGIN;
ALTER TABLE public.artifacts ALTER COLUMN file_path DROP NOT NULL;
ALTER TABLE public.artifacts DROP CONSTRAINT IF EXISTS chk_artifacts_file_type;
ALTER TABLE public.artifacts ADD CONSTRAINT chk_artifacts_file_type
    CHECK (file_type IN ('pdf','word','python','url','other','text','notebook')) NOT VALID;

-- Preserve historical data if a customised deployment has extra file types.
-- Only new records are checked until any legacy types have been reconciled.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM public.artifacts WHERE file_type NOT IN
          ('pdf','word','python','url','other','text','notebook')) THEN
        ALTER TABLE public.artifacts VALIDATE CONSTRAINT chk_artifacts_file_type;
    END IF;
END;
$$;

ALTER TABLE public.artifacts DROP CONSTRAINT IF EXISTS uq_artifacts_course_hash;
CREATE UNIQUE INDEX IF NOT EXISTS artifacts_course_owner_hash ON public.artifacts
    (course_id,coalesce(uploaded_by,user_id),file_hash)
    WHERE coalesce(uploaded_by,user_id) IS NOT NULL;

-- Keep all existing allowed formats. A NULL list already permits any type.
UPDATE storage.buckets
    SET allowed_mime_types=array_append(allowed_mime_types,'application/x-ipynb+json')
    WHERE id='artifacts' AND allowed_mime_types IS NOT NULL
      AND NOT ('application/x-ipynb+json'=ANY(allowed_mime_types));

COMMIT;
