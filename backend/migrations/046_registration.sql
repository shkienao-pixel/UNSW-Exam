-- Signup still consumes an invitation only after email confirmation.
-- The cutover is immutable on re-application. Existing verified accounts need
-- no new invitation and no second welcome grant. Keep only their IDs here.
CREATE TABLE IF NOT EXISTS public.registration_cutover (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    activated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.exam_registrations (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    invite_id uuid,
    requested_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    CHECK (completed_at IS NOT NULL OR invite_id IS NOT NULL)
);
-- Keep access even when an existing member subsequently changes email.
WITH deploy AS (
    INSERT INTO public.registration_cutover(singleton) VALUES (true) ON CONFLICT DO NOTHING
    RETURNING activated_at
)
INSERT INTO public.exam_registrations(user_id,completed_at)
    SELECT id,email_confirmed_at FROM auth.users CROSS JOIN deploy
    WHERE email_confirmed_at IS NOT NULL AND email_confirmed_at<=deploy.activated_at
    ON CONFLICT (user_id) DO NOTHING;

ALTER TABLE public.registration_cutover ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.registration_cutover,public.exam_registrations FROM PUBLIC,anon,authenticated;

-- No passwords, OTPs, emails or access tokens are stored. Do not trust editable
-- user_metadata for membership. An obfuscated auth response binds no receipt.
CREATE OR REPLACE FUNCTION public.record_registration(
    p_user_id uuid,p_email text,p_invite_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.exam_registrations(user_id,invite_id)
        SELECT id,p_invite_id FROM auth.users
        WHERE id=p_user_id AND lower(email)=lower(p_email) AND email_confirmed_at IS NULL
    ON CONFLICT (user_id) DO NOTHING;
    RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_registration(
    p_user_id uuid,p_invite_code text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    confirmed timestamptz;
    claim public.exam_registrations%ROWTYPE;
    candidate uuid;
    movement jsonb;
BEGIN
    SELECT email_confirmed_at INTO confirmed FROM auth.users WHERE id=p_user_id;
    IF confirmed IS NULL THEN RETURN jsonb_build_object('ok',false,'code','unverified'); END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text,2));
    SELECT * INTO claim FROM public.exam_registrations WHERE user_id=p_user_id FOR UPDATE;
    IF claim.completed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'existing',true); END IF;

    IF nullif(btrim(p_invite_code),'') IS NOT NULL THEN
        SELECT id INTO candidate FROM public.invites WHERE code=upper(btrim(p_invite_code));
    ELSE
        candidate:=claim.invite_id;
    END IF;
    UPDATE public.invites SET use_count=use_count+1
        WHERE id=candidate AND use_count<max_uses AND (expires_at IS NULL OR expires_at>clock_timestamp());
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','invite_required'); END IF;

    INSERT INTO public.exam_registrations(user_id,invite_id,completed_at)
        VALUES(p_user_id,candidate,now())
        ON CONFLICT (user_id) DO UPDATE SET invite_id=candidate,completed_at=now();
    IF NOT EXISTS(SELECT 1 FROM public.credit_transactions WHERE user_id=p_user_id AND type='welcome_bonus') THEN
        movement := public.apply_credit_change(p_user_id,5,'welcome_bonus',p_user_id::text,'welcome credits',true);
        IF (movement->>'ok')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Welcome grant failed'; END IF;
    END IF;
    RETURN jsonb_build_object('ok',true,'existing',false);
END;
$$;

REVOKE ALL ON FUNCTION public.record_registration(uuid,text,uuid),
    public.activate_registration(uuid,text),public.consume_invite(uuid,integer)
    FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_registration(uuid,text,uuid),
    public.activate_registration(uuid,text),public.consume_invite(uuid,integer) TO service_role;
