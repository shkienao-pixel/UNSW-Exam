-- Preserve every row. Where legacy rotations left competing active rows,
-- keep the key the old lookup would prefer, with a deterministic tie-breaker.
BEGIN;
LOCK TABLE public.api_keys IN SHARE ROW EXCLUSIVE MODE;
WITH ranked AS (
    SELECT id,row_number() OVER (PARTITION BY provider ORDER BY updated_at DESC,id DESC) AS position
    FROM public.api_keys WHERE is_active
)
UPDATE public.api_keys k SET is_active=false
    FROM ranked r WHERE r.position>1 AND k.id=r.id;
CREATE UNIQUE INDEX IF NOT EXISTS api_keys_one_active
    ON public.api_keys(provider) WHERE is_active;

-- Serialize only edits to the same provider. The old key stays visible to
-- readers until commit. A rejected new row rolls back the entire switch.
CREATE OR REPLACE FUNCTION public.manage_provider_key(
    p_action text, p_key_id bigint DEFAULT NULL, p_provider text DEFAULT NULL,
    p_value text DEFAULT NULL, p_label text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    vendor text;
    changed public.api_keys%ROWTYPE;
BEGIN
    IF p_action='add' THEN
        vendor:=p_provider;
        IF vendor IS NULL OR vendor NOT IN ('openai','gemini','deepseek')
            OR left(coalesce(p_value,''),4)<>'enc:' OR length(p_value)<=4 OR p_key_id IS NOT NULL THEN
            RAISE EXCEPTION 'Invalid provider key';
        END IF;
    ELSIF p_action IN ('activate','delete') THEN
        SELECT provider INTO vendor FROM public.api_keys WHERE id=p_key_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
    ELSE
        RAISE EXCEPTION 'Unknown provider key action';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('provider-key:'||vendor,0));
    IF p_action='delete' THEN
        DELETE FROM public.api_keys WHERE id=p_key_id AND provider=vendor RETURNING * INTO changed;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
    ELSE
        IF p_action='activate' THEN
            PERFORM 1 FROM public.api_keys WHERE id=p_key_id AND provider=vendor FOR UPDATE;
            IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','missing'); END IF;
        END IF;
        UPDATE public.api_keys SET is_active=false,updated_at=clock_timestamp()
            WHERE provider=vendor AND is_active AND id IS DISTINCT FROM p_key_id;
        IF p_action='add' THEN
            INSERT INTO public.api_keys(provider,api_key,label,is_active)
            VALUES(vendor,p_value,coalesce(nullif(btrim(p_label),''),vendor),true)
            RETURNING * INTO changed;
        ELSE
            UPDATE public.api_keys SET is_active=true,updated_at=clock_timestamp()
                WHERE id=p_key_id AND provider=vendor RETURNING * INTO changed;
        END IF;
    END IF;
    RETURN jsonb_build_object('ok',true,'id',changed.id,'provider',vendor,
        'label',changed.label,'is_active',changed.is_active);
END;
$$;
REVOKE ALL ON FUNCTION public.manage_provider_key(text,bigint,text,text,text)
    FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_provider_key(text,bigint,text,text,text) TO service_role;
COMMIT;
