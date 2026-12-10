-- KUNAMCROL MULTIBIZ ENTERPRISES — Receipts, Immutable Payments, Reversals & Credit
CREATE TABLE IF NOT EXISTS public.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL UNIQUE REFERENCES public.cutting_jobs(id),
  receipt_number text NOT NULL UNIQUE,
  status public.job_status NOT NULL DEFAULT 'part_paid',
  total_kobo bigint NOT NULL CHECK (total_kobo >= 0),
  created_by uuid NOT NULL REFERENCES public.staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Payments are immutable: never updated or deleted by clients. Mistakes use payment_reversals.
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.cutting_jobs(id),
  receipt_id uuid NOT NULL REFERENCES public.receipts(id),
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  method public.payment_method NOT NULL,
  seen_in_bank boolean NOT NULL DEFAULT false,
  reference text NOT NULL DEFAULT '',
  status public.payment_status NOT NULL DEFAULT 'confirmed',
  idempotency_key text NOT NULL UNIQUE,
  recorded_by uuid NOT NULL REFERENCES public.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_transfer_seen_in_bank CHECK (method <> 'transfer' OR seen_in_bank = true)
);

CREATE TABLE IF NOT EXISTS public.payment_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id),
  job_id uuid NOT NULL REFERENCES public.cutting_jobs(id),
  reason text NOT NULL CHECK (char_length(trim(reason)) >= 3),
  status public.approval_status NOT NULL DEFAULT 'pending',
  requested_by uuid NOT NULL REFERENCES public.staff(id),
  reviewed_by uuid REFERENCES public.staff(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.cutting_jobs(id),
  receipt_id uuid NOT NULL REFERENCES public.receipts(id),
  refund_number text NOT NULL UNIQUE,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  reason text NOT NULL CHECK (char_length(trim(reason)) >= 3),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  requested_by uuid NOT NULL REFERENCES public.staff(id),
  approved_by uuid REFERENCES public.staff(id),
  paid_by uuid REFERENCES public.staff(id),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- RLS (deny by default; mutations via SECURITY DEFINER RPCs)
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;

CREATE POLICY receipts_select_staff ON public.receipts
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY payments_select_staff ON public.payments
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY reversals_select_staff ON public.payment_reversals
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY refunds_select_staff ON public.refunds
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

-- Atomic RPC: Record & Confirm Payment in one step (converts Quote -> Cutting Receipt)
CREATE OR REPLACE FUNCTION public.record_and_confirm_payment(
  p_job_id uuid,
  p_amount_kobo bigint,
  p_method public.payment_method,
  p_seen_in_bank boolean DEFAULT false,
  p_reference text DEFAULT '',
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_idem text := COALESCE(NULLIF(trim(p_idempotency_key), ''), gen_random_uuid()::text);
  v_existing public.payments%ROWTYPE;
  v_job public.cutting_jobs%ROWTYPE;
  v_receipt public.receipts%ROWTYPE;
  v_settings public.settings%ROWTYPE;
  v_seq integer;
  v_receipt_number text;
  v_confirmed_before bigint;
  v_new_paid bigint;
  v_payment_id uuid;
  v_next_status public.job_status;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;

  -- Idempotent double-tap guard
  SELECT * INTO v_existing FROM public.payments WHERE idempotency_key = v_idem;
  IF v_existing.id IS NOT NULL THEN
    SELECT * INTO v_receipt FROM public.receipts WHERE id = v_existing.receipt_id;
    RETURN jsonb_build_object(
      'payment_id', v_existing.id,
      'receipt_id', v_receipt.id,
      'receipt_number', v_receipt.receipt_number,
      'duplicate', true
    );
  END IF;

  IF p_amount_kobo IS NULL OR p_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  IF p_method = 'transfer' AND NOT COALESCE(p_seen_in_bank, false) THEN
    RAISE EXCEPTION 'Bank transfer requires ticking "Seen in the bank account" first';
  END IF;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Cutting job not found';
  END IF;
  IF v_job.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot record payment on a cancelled job';
  END IF;

  SELECT COALESCE(SUM(amount_kobo), 0)::bigint
    INTO v_confirmed_before
  FROM public.payments
  WHERE job_id = v_job.id AND status = 'confirmed';

  IF v_confirmed_before + p_amount_kobo > v_job.total_kobo THEN
    RAISE EXCEPTION 'Overpayment blocked: remaining balance is % kobo',
      GREATEST(v_job.total_kobo - v_confirmed_before, 0);
  END IF;

  -- Create receipt on first confirmed payment (Quote -> Cutting receipt)
  SELECT * INTO v_receipt FROM public.receipts WHERE job_id = v_job.id FOR UPDATE;
  IF v_receipt.id IS NULL THEN
    SELECT * INTO v_settings FROM public.settings WHERE id = true FOR UPDATE;
    v_seq := v_settings.next_receipt_seq;
    UPDATE public.settings SET next_receipt_seq = next_receipt_seq + 1 WHERE id = true;
    v_receipt_number := COALESCE(NULLIF(trim(v_settings.receipt_prefix), ''), 'K-')
      || to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY')
      || '-' || lpad(v_seq::text, 5, '0');

    INSERT INTO public.receipts (job_id, receipt_number, status, total_kobo, created_by)
    VALUES (v_job.id, v_receipt_number, 'part_paid', v_job.total_kobo, v_staff_id)
    RETURNING * INTO v_receipt;
  END IF;

  INSERT INTO public.payments (
    job_id, receipt_id, amount_kobo, method, seen_in_bank, reference,
    status, idempotency_key, recorded_by
  ) VALUES (
    v_job.id, v_receipt.id, p_amount_kobo, p_method,
    CASE WHEN p_method = 'transfer' THEN true ELSE COALESCE(p_seen_in_bank, false) END,
    trim(COALESCE(p_reference, '')), 'confirmed', v_idem, v_staff_id
  )
  RETURNING id INTO v_payment_id;

  v_new_paid := v_confirmed_before + p_amount_kobo;
  IF v_job.status IN ('cutting', 'ready', 'collected') THEN
    v_next_status := v_job.status;
  ELSIF v_new_paid >= v_job.total_kobo THEN
    v_next_status := 'paid'::public.job_status;
  ELSE
    v_next_status := 'part_paid'::public.job_status;
  END IF;

  UPDATE public.cutting_jobs SET status = v_next_status, updated_at = now() WHERE id = v_job.id;
  UPDATE public.receipts SET status = v_next_status WHERE id = v_receipt.id;

  PERFORM private.log_audit(v_staff_id, 'payment_confirmed', 'payment', v_payment_id, jsonb_build_object(
    'job_id', v_job.id,
    'receipt_number', v_receipt.receipt_number,
    'amount_kobo', p_amount_kobo,
    'method', p_method,
    'seen_in_bank', p_seen_in_bank
  ));

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'receipt_id', v_receipt.id,
    'receipt_number', v_receipt.receipt_number,
    'confirmed_paid_kobo', v_new_paid,
    'balance_kobo', GREATEST(v_job.total_kobo - v_new_paid, 0),
    'status', v_next_status,
    'duplicate', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_and_confirm_payment(uuid, bigint, public.payment_method, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_and_confirm_payment(uuid, bigint, public.payment_method, boolean, text, text) TO authenticated;

-- Request Payment Reversal
CREATE OR REPLACE FUNCTION public.request_payment_reversal(
  p_payment_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_payment public.payments%ROWTYPE;
  v_rev_id uuid;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;
  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Reversal reason (min 3 characters) is required';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF v_payment.id IS NULL THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;
  IF v_payment.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only confirmed payments can be reversed';
  END IF;

  INSERT INTO public.payment_reversals (payment_id, job_id, reason, requested_by)
  VALUES (v_payment.id, v_payment.job_id, trim(p_reason), v_staff_id)
  RETURNING id INTO v_rev_id;

  PERFORM private.log_audit(v_staff_id, 'payment_reversal_requested', 'payment_reversal', v_rev_id, jsonb_build_object(
    'payment_id', v_payment.id,
    'reason', trim(p_reason)
  ));

  RETURN jsonb_build_object('reversal_id', v_rev_id, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.request_payment_reversal(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_payment_reversal(uuid, text) TO authenticated;

-- Manager reviews Payment Reversal (cannot approve own request)
CREATE OR REPLACE FUNCTION public.review_payment_reversal(
  p_reversal_id uuid,
  p_approve boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_role public.staff_role := (SELECT private.current_staff_role());
  v_rev public.payment_reversals%ROWTYPE;
  v_job public.cutting_jobs%ROWTYPE;
  v_paid_after bigint;
  v_next_status public.job_status;
BEGIN
  IF v_staff_id IS NULL OR v_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: only Manager can approve or reject payment reversals';
  END IF;

  SELECT * INTO v_rev FROM public.payment_reversals WHERE id = p_reversal_id FOR UPDATE;
  IF v_rev.id IS NULL THEN
    RAISE EXCEPTION 'Reversal request not found';
  END IF;
  IF v_rev.status <> 'pending' THEN
    RAISE EXCEPTION 'Reversal request already reviewed';
  END IF;
  IF v_rev.requested_by = v_staff_id THEN
    RAISE EXCEPTION 'Self-approval blocked: another Manager must review your request';
  END IF;

  IF NOT p_approve THEN
    UPDATE public.payment_reversals
    SET status = 'rejected', reviewed_by = v_staff_id, reviewed_at = now()
    WHERE id = v_rev.id;
    PERFORM private.log_audit(v_staff_id, 'payment_reversal_rejected', 'payment_reversal', v_rev.id, '{}'::jsonb);
    RETURN jsonb_build_object('reversal_id', v_rev.id, 'status', 'rejected');
  END IF;

  UPDATE public.payment_reversals
  SET status = 'approved', reviewed_by = v_staff_id, reviewed_at = now()
  WHERE id = v_rev.id;

  UPDATE public.payments SET status = 'reversed' WHERE id = v_rev.payment_id;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = v_rev.job_id FOR UPDATE;
  SELECT COALESCE(SUM(amount_kobo), 0)::bigint
    INTO v_paid_after
  FROM public.payments
  WHERE job_id = v_job.id AND status = 'confirmed';

  v_next_status := CASE
    WHEN v_paid_after >= v_job.total_kobo THEN 'paid'::public.job_status
    ELSE 'part_paid'::public.job_status
  END;

  UPDATE public.cutting_jobs SET status = v_next_status, updated_at = now() WHERE id = v_job.id;
  UPDATE public.receipts SET status = v_next_status WHERE job_id = v_job.id;

  PERFORM private.log_audit(v_staff_id, 'payment_reversal_approved', 'payment_reversal', v_rev.id, jsonb_build_object(
    'payment_id', v_rev.payment_id,
    'confirmed_paid_after_kobo', v_paid_after
  ));

  RETURN jsonb_build_object('reversal_id', v_rev.id, 'status', 'approved', 'confirmed_paid_kobo', v_paid_after);
END;
$$;

REVOKE ALL ON FUNCTION public.review_payment_reversal(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_payment_reversal(uuid, boolean) TO authenticated;

-- Credit approval (request + Manager review)
CREATE OR REPLACE FUNCTION public.request_credit_approval(p_job_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;
  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Credit reason (min 3 characters) is required';
  END IF;

  UPDATE public.cutting_jobs
  SET credit_requested_by = v_staff_id, credit_reason = trim(p_reason), updated_at = now()
  WHERE id = p_job_id;

  PERFORM private.log_audit(v_staff_id, 'credit_requested', 'cutting_job', p_job_id, jsonb_build_object('reason', trim(p_reason)));
  RETURN jsonb_build_object('job_id', p_job_id, 'credit_requested', true);
END;
$$;

REVOKE ALL ON FUNCTION public.request_credit_approval(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_credit_approval(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_credit_job(p_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_role public.staff_role := (SELECT private.current_staff_role());
  v_job public.cutting_jobs%ROWTYPE;
BEGIN
  IF v_staff_id IS NULL OR v_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: only Manager can approve credit';
  END IF;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Job not found';
  END IF;
  IF v_job.credit_requested_by = v_staff_id THEN
    RAISE EXCEPTION 'Self-approval blocked: cannot approve your own credit request';
  END IF;

  UPDATE public.cutting_jobs
  SET credit_approved = true, credit_approved_by = v_staff_id, updated_at = now()
  WHERE id = p_job_id;

  PERFORM private.log_audit(v_staff_id, 'credit_approved', 'cutting_job', p_job_id, '{}'::jsonb);
  RETURN jsonb_build_object('job_id', p_job_id, 'credit_approved', true);
END;
$$;

REVOKE ALL ON FUNCTION public.approve_credit_job(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_credit_job(uuid) TO authenticated;

-- List jobs with receipt & paid summary
CREATE OR REPLACE FUNCTION public.list_jobs(p_search text DEFAULT '', p_status text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_q text := '%' || lower(trim(COALESCE(p_search, ''))) || '%';
  v_res jsonb;
BEGIN
  IF NOT (SELECT private.is_active_staff()) THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;

  SELECT COALESCE(jsonb_agg(row_obj ORDER BY (row_obj->>'created_at') DESC), '[]'::jsonb)
  INTO v_res
  FROM (
    SELECT jsonb_build_object(
      'id', j.id,
      'quote_number', j.quote_number,
      'receipt_number', r.receipt_number,
      'customer_id', j.customer_id,
      'customer_name', c.full_name,
      'customer_phone', c.phone,
      'board_name', j.board_name,
      'board_colour', j.board_colour,
      'boards_needed', j.boards_needed,
      'total_pieces', j.total_pieces,
      'total_kobo', j.total_kobo,
      'confirmed_paid_kobo', COALESCE((SELECT SUM(py.amount_kobo) FROM public.payments py WHERE py.job_id = j.id AND py.status = 'confirmed'), 0),
      'status', j.status,
      'credit_approved', j.credit_approved,
      'created_by_name', s.full_name,
      'created_at', j.created_at
    ) AS row_obj
    FROM public.cutting_jobs j
    JOIN public.customers c ON c.id = j.customer_id
    JOIN public.staff s ON s.id = j.created_by
    LEFT JOIN public.receipts r ON r.job_id = j.id
    WHERE (p_status = '' OR j.status::text = p_status)
      AND (
        v_q = '%%'
        OR lower(j.quote_number) LIKE v_q
        OR lower(COALESCE(r.receipt_number, '')) LIKE v_q
        OR lower(c.full_name) LIKE v_q
        OR lower(c.phone) LIKE v_q
        OR lower(j.board_name) LIKE v_q
      )
    LIMIT 150
  ) sub;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.list_jobs(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_jobs(text, text) TO authenticated;

-- Full job detail for Receipt, Cutting Sheet & Payment screen
CREATE OR REPLACE FUNCTION public.get_job_detail(p_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job public.cutting_jobs%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_receipt public.receipts%ROWTYPE;
  v_staff_name text;
  v_pieces jsonb;
  v_boards jsonb;
  v_payments jsonb;
  v_reversals jsonb;
  v_paid bigint;
BEGIN
  IF NOT (SELECT private.is_active_staff()) THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Job not found';
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = v_job.customer_id;
  SELECT * INTO v_receipt FROM public.receipts WHERE job_id = v_job.id;
  SELECT full_name INTO v_staff_name FROM public.staff WHERE id = v_job.created_by;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'row_index', p.row_index,
    'piece_letter', p.piece_letter,
    'label', p.label,
    'length_mm', p.length_mm,
    'width_mm', p.width_mm,
    'quantity', p.quantity,
    'unit_price_kobo', p.unit_price_kobo,
    'line_total_kobo', p.line_total_kobo
  ) ORDER BY p.row_index), '[]'::jsonb)
  INTO v_pieces
  FROM public.cutting_job_pieces p WHERE p.job_id = v_job.id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'board_index', b.board_index,
    'placements', b.placements_json,
    'cuts', b.cuts_json,
    'leftovers', b.leftovers_json,
    'offcuts', b.offcuts_json
  ) ORDER BY b.board_index), '[]'::jsonb)
  INTO v_boards
  FROM public.cutting_job_boards b WHERE b.job_id = v_job.id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', py.id,
    'amount_kobo', py.amount_kobo,
    'method', py.method,
    'seen_in_bank', py.seen_in_bank,
    'reference', py.reference,
    'status', py.status,
    'recorded_by_name', st.full_name,
    'created_at', py.created_at
  ) ORDER BY py.created_at), '[]'::jsonb)
  INTO v_payments
  FROM public.payments py
  JOIN public.staff st ON st.id = py.recorded_by
  WHERE py.job_id = v_job.id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', rv.id,
    'payment_id', rv.payment_id,
    'reason', rv.reason,
    'status', rv.status,
    'requested_by', rv.requested_by,
    'created_at', rv.created_at
  ) ORDER BY rv.created_at DESC), '[]'::jsonb)
  INTO v_reversals
  FROM public.payment_reversals rv
  WHERE rv.job_id = v_job.id;

  SELECT COALESCE(SUM(amount_kobo), 0)::bigint INTO v_paid
  FROM public.payments WHERE job_id = v_job.id AND status = 'confirmed';

  RETURN jsonb_build_object(
    'id', v_job.id,
    'quote_number', v_job.quote_number,
    'receipt_id', v_receipt.id,
    'receipt_number', v_receipt.receipt_number,
    'customer_id', v_customer.id,
    'customer_name', v_customer.full_name,
    'customer_phone', v_customer.phone,
    'board_name', v_job.board_name,
    'board_colour', v_job.board_colour,
    'thickness', v_job.thickness,
    'board_source', v_job.board_source,
    'board_note', v_job.board_note,
    'unit', v_job.unit,
    'board_length_mm', v_job.board_length_mm,
    'board_width_mm', v_job.board_width_mm,
    'kerf_mm', v_job.kerf_mm,
    'trim_mm', v_job.trim_mm,
    'boards_supplied', v_job.boards_supplied,
    'boards_needed', v_job.boards_needed,
    'total_pieces', v_job.total_pieces,
    'total_cuts', v_job.total_cuts,
    'waste_pct', v_job.waste_pct,
    'cutting_charge_kobo', v_job.cutting_charge_kobo,
    'total_kobo', v_job.total_kobo,
    'confirmed_paid_kobo', v_paid,
    'balance_kobo', GREATEST(v_job.total_kobo - v_paid, 0),
    'status', v_job.status,
    'credit_approved', v_job.credit_approved,
    'credit_reason', v_job.credit_reason,
    'created_by_name', COALESCE(v_staff_name, 'Staff'),
    'created_at', v_job.created_at,
    'pieces', v_pieces,
    'boards', v_boards,
    'payments', v_payments,
    'reversals', v_reversals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_job_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_job_detail(uuid) TO authenticated;
