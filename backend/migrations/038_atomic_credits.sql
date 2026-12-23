-- Apply after 012, 013 and 036. These additive operations run as the calling
-- service role. Neither operation is a browser RPC. Existing rows are untouched.
BEGIN;

CREATE OR REPLACE FUNCTION public.apply_credit_change(
    p_user_id uuid,
    p_delta integer,
    p_type text,
    p_ref_id text DEFAULT NULL,
    p_note text DEFAULT NULL,
    p_once boolean DEFAULT false,
    p_clamp boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    current_balance integer;
    applied_delta integer := p_delta;
    movement public.credit_transactions%ROWTYPE;
BEGIN
    IF p_delta IS NULL OR p_type IS NULL OR p_type = '' THEN
        RAISE EXCEPTION 'Missing credit change information';
    END IF;
    IF p_clamp AND p_type <> 'admin_grant' THEN
        RAISE EXCEPTION 'Only an administrative deduction may be reduced';
    END IF;
    INSERT INTO public.user_credits (user_id) VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT balance INTO STRICT current_balance
    FROM public.user_credits WHERE user_id = p_user_id FOR UPDATE;

    -- Serialize the idempotency check with the balance update for this user.
    IF p_once THEN
        SELECT * INTO movement FROM public.credit_transactions
         WHERE user_id = p_user_id AND type = p_type
           AND ref_id IS NOT DISTINCT FROM p_ref_id
         ORDER BY created_at LIMIT 1;
        IF FOUND THEN
            IF movement.amount <> p_delta THEN
                RAISE EXCEPTION 'Credit reference has a different amount';
            END IF;
            RETURN jsonb_build_object('ok', true, 'duplicate', true,
                'balance', current_balance, 'transaction', to_jsonb(movement));
        END IF;
    END IF;
    IF p_clamp THEN
        applied_delta := greatest(-current_balance, p_delta);
    END IF;
    IF current_balance + applied_delta < 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'insufficient',
            'balance', current_balance, 'required', -applied_delta);
    END IF;

    UPDATE public.user_credits SET balance = current_balance + applied_delta,
        updated_at = now() WHERE user_id = p_user_id;
    INSERT INTO public.credit_transactions (user_id, amount, type, ref_id, note)
    VALUES (p_user_id, applied_delta, p_type, p_ref_id, p_note) RETURNING * INTO movement;
    RETURN jsonb_build_object('ok', true, 'duplicate', false,
        'balance', current_balance + applied_delta, 'transaction', to_jsonb(movement));
END;
$$;

-- Both confirmed Checkout events and manual reconciliation take this same row
-- lock. A failed ledger insert rolls back the order and the balance together.
CREATE OR REPLACE FUNCTION public.settle_credit_order(
    p_order_id uuid DEFAULT NULL,
    p_session_id text DEFAULT NULL,
    p_user_id uuid DEFAULT NULL,
    p_amount_total integer DEFAULT NULL,
    p_currency text DEFAULT NULL,
    p_payment_intent text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    purchase public.credit_orders%ROWTYPE;
    receipt jsonb;
    reference text;
BEGIN
    IF (p_order_id IS NULL) = (p_session_id IS NULL) THEN
        RAISE EXCEPTION 'Provide one order reference';
    END IF;
    SELECT * INTO purchase FROM public.credit_orders
     WHERE (p_order_id IS NOT NULL AND id = p_order_id)
        OR (p_session_id IS NOT NULL AND stripe_session_id = p_session_id)
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'missing');
    END IF;
    IF purchase.credits_amount <= 0 OR purchase.price_cents <= 0 OR
       (p_session_id IS NOT NULL AND (
           p_user_id IS DISTINCT FROM purchase.user_id OR
           p_amount_total IS DISTINCT FROM purchase.price_cents OR
           lower(p_currency) IS DISTINCT FROM lower(purchase.currency)
       )) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'mismatch');
    END IF;
    IF purchase.status = 'paid' THEN
        RETURN jsonb_build_object('ok', true, 'duplicate', true, 'order_id', purchase.id, 'credits_granted', 0);
    END IF;
    IF purchase.status <> 'pending' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'not_pending');
    END IF;
    reference := coalesce(nullif(purchase.stripe_session_id, ''), purchase.id::text);
    receipt := public.apply_credit_change(
        purchase.user_id, purchase.credits_amount, 'purchase', reference,
        CASE WHEN p_session_id IS NULL THEN '管理员手动补发' ELSE 'Stripe 充值' END, true
    );
    IF (receipt->>'ok')::boolean IS NOT TRUE THEN
        RAISE EXCEPTION 'Credit journal did not confirm the purchase';
    END IF;
    UPDATE public.credit_orders SET status='paid', paid_at=now(),
        stripe_payment_intent=coalesce(p_payment_intent, stripe_payment_intent)
    WHERE id=purchase.id;
    RETURN jsonb_build_object('ok', true, 'order_id', purchase.id,
        'duplicate', (receipt->>'duplicate')::boolean,
        'credits_granted', CASE WHEN (receipt->>'duplicate')::boolean THEN 0 ELSE purchase.credits_amount END);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_credit_change(uuid,integer,text,text,text,boolean,boolean)
    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_credit_order(uuid,text,uuid,integer,text,text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_credit_change(uuid,integer,text,text,text,boolean,boolean)
    TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_credit_order(uuid,text,uuid,integer,text,text)
    TO service_role;

COMMIT;
