-- KUNAMCROL MULTIBIZ ENTERPRISES — Prompts 4-6: Workflow, Refunds, Dashboard, Audit & Offline Idempotency

ALTER TABLE public.cutting_jobs
  ADD COLUMN IF NOT EXISTS client_offline_id text UNIQUE;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS next_refund_seq integer NOT NULL DEFAULT 1 CHECK (next_refund_seq >= 1);

-- 1. Update create_cutting_job to support idempotent client_offline_id
CREATE OR REPLACE FUNCTION public.create_cutting_job(
  p_customer_id uuid,
  p_board_name text,
  p_board_colour text,
  p_thickness text DEFAULT '',
  p_board_source text DEFAULT 'affiliate',
  p_board_note text DEFAULT '',
  p_unit text DEFAULT 'mm',
  p_board_length_mm integer DEFAULT 2440,
  p_board_width_mm integer DEFAULT 1220,
  p_kerf_mm integer DEFAULT 3,
  p_trim_mm integer DEFAULT 0,
  p_boards_supplied integer DEFAULT NULL,
  p_boards_needed integer DEFAULT 1,
  p_total_pieces integer DEFAULT 1,
  p_total_cuts integer DEFAULT 0,
  p_waste_pct numeric DEFAULT 0,
  p_pieces jsonb DEFAULT '[]'::jsonb,
  p_boards jsonb DEFAULT '[]'::jsonb,
  p_plan_json jsonb DEFAULT '{}'::jsonb,
  p_client_offline_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_existing public.cutting_jobs%ROWTYPE;
  v_settings public.settings%ROWTYPE;
  v_quote_seq integer;
  v_quote_number text;
  v_job_id uuid;
  v_piece jsonb;
  v_board jsonb;
  v_idx integer := 0;
  v_pieces_total bigint := 0;
  v_cutting_charge bigint := 0;
  v_unit_price bigint;
  v_qty integer;
  v_line_total bigint;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;

  IF NULLIF(trim(COALESCE(p_client_offline_id, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.cutting_jobs WHERE client_offline_id = trim(p_client_offline_id);
    IF v_existing.id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'job_id', v_existing.id,
        'quote_number', v_existing.quote_number,
        'total_kobo', v_existing.total_kobo,
        'duplicate', true
      );
    END IF;
  END IF;

  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Customer is required';
  END IF;
  IF char_length(trim(COALESCE(p_board_name, ''))) = 0 OR char_length(trim(COALESCE(p_board_colour, ''))) = 0 THEN
    RAISE EXCEPTION 'Board name and colour are required';
  END IF;
  IF jsonb_array_length(COALESCE(p_pieces, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'At least one piece row is required';
  END IF;

  SELECT * INTO v_settings FROM public.settings WHERE id = true FOR UPDATE;
  v_quote_seq := v_settings.next_quote_seq;
  UPDATE public.settings SET next_quote_seq = next_quote_seq + 1 WHERE id = true;
  v_quote_number := 'Q-' || to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY') || '-' || lpad(v_quote_seq::text, 5, '0');

  FOR v_piece IN SELECT * FROM jsonb_array_elements(p_pieces)
  LOOP
    v_qty := (v_piece->>'quantity')::integer;
    v_unit_price := (v_piece->>'unit_price_kobo')::bigint;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Piece quantity must be greater than zero';
    END IF;
    IF v_unit_price IS NULL OR v_unit_price < 0 THEN
      RAISE EXCEPTION 'Every piece row must have a valid non-negative price';
    END IF;
    v_pieces_total := v_pieces_total + (v_qty * v_unit_price);
  END LOOP;

  IF v_settings.cutting_charge_mode = 'per_cut' THEN
    v_cutting_charge := GREATEST(p_total_cuts, 0) * v_settings.cutting_charge_kobo;
  ELSIF v_settings.cutting_charge_mode = 'per_piece' THEN
    v_cutting_charge := GREATEST(p_total_pieces, 0) * v_settings.cutting_charge_kobo;
  END IF;

  INSERT INTO public.cutting_jobs (
    quote_number, customer_id, board_name, board_colour, thickness,
    board_source, board_note, unit, board_length_mm, board_width_mm,
    kerf_mm, trim_mm, boards_supplied, boards_needed, total_pieces,
    total_cuts, waste_pct, cutting_charge_kobo, total_kobo, status,
    plan_json, client_offline_id, created_by
  ) VALUES (
    v_quote_number, p_customer_id, trim(p_board_name), trim(p_board_colour), trim(COALESCE(p_thickness, '')),
    COALESCE(p_board_source, 'affiliate'), trim(COALESCE(p_board_note, '')), COALESCE(p_unit, 'mm'),
    p_board_length_mm, p_board_width_mm, p_kerf_mm, p_trim_mm, p_boards_supplied,
    p_boards_needed, p_total_pieces, p_total_cuts, p_waste_pct, v_cutting_charge,
    v_pieces_total + v_cutting_charge, 'quote', COALESCE(p_plan_json, '{}'::jsonb),
    NULLIF(trim(COALESCE(p_client_offline_id, '')), ''), v_staff_id
  )
  RETURNING id INTO v_job_id;

  FOR v_piece IN SELECT * FROM jsonb_array_elements(p_pieces)
  LOOP
    v_idx := v_idx + 1;
    v_qty := (v_piece->>'quantity')::integer;
    v_unit_price := (v_piece->>'unit_price_kobo')::bigint;
    v_line_total := v_qty * v_unit_price;
    INSERT INTO public.cutting_job_pieces (
      job_id, row_index, piece_letter, label, length_mm, width_mm,
      quantity, unit_price_kobo, line_total_kobo
    ) VALUES (
      v_job_id, v_idx - 1, COALESCE(v_piece->>'piece_letter', chr(64 + v_idx)),
      COALESCE(v_piece->>'label', ''), (v_piece->>'length_mm')::integer,
      (v_piece->>'width_mm')::integer, v_qty, v_unit_price, v_line_total
    );
  END LOOP;

  v_idx := 0;
  FOR v_board IN SELECT * FROM jsonb_array_elements(COALESCE(p_boards, '[]'::jsonb))
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.cutting_job_boards (
      job_id, board_index, placements_json, cuts_json, leftovers_json, offcuts_json
    ) VALUES (
      v_job_id, v_idx,
      COALESCE(v_board->'placements', '[]'::jsonb),
      COALESCE(v_board->'cuts', '[]'::jsonb),
      COALESCE(v_board->'leftovers', '[]'::jsonb),
      COALESCE(v_board->'offcuts', '[]'::jsonb)
    );
  END LOOP;

  PERFORM private.log_audit(v_staff_id, 'job_created', 'cutting_job', v_job_id, jsonb_build_object(
    'quote_number', v_quote_number,
    'total_kobo', v_pieces_total + v_cutting_charge
  ));

  RETURN jsonb_build_object(
    'job_id', v_job_id,
    'quote_number', v_quote_number,
    'total_kobo', v_pieces_total + v_cutting_charge,
    'duplicate', false
  );
END;
$$;

-- 2. Job Status Progression (Cutting -> Ready -> Collected, blocking unpaid handover)
CREATE OR REPLACE FUNCTION public.update_job_stage(
  p_job_id uuid,
  p_next_status public.job_status
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_job public.cutting_jobs%ROWTYPE;
  v_paid bigint;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;
  IF p_next_status NOT IN ('cutting', 'ready', 'collected') THEN
    RAISE EXCEPTION 'Invalid stage transition';
  END IF;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Job not found';
  END IF;
  IF v_job.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot update a cancelled job';
  END IF;

  SELECT COALESCE(SUM(amount_kobo), 0)::bigint INTO v_paid
  FROM public.payments WHERE job_id = v_job.id AND status = 'confirmed';

  IF p_next_status = 'collected' AND v_paid < v_job.total_kobo AND NOT v_job.credit_approved THEN
    RAISE EXCEPTION 'Handover blocked: payment must be confirmed in full or Manager must approve credit';
  END IF;

  UPDATE public.cutting_jobs
  SET status = p_next_status, updated_at = now()
  WHERE id = v_job.id;

  UPDATE public.receipts
  SET status = p_next_status
  WHERE job_id = v_job.id;

  PERFORM private.log_audit(v_staff_id, 'job_stage_updated', 'cutting_job', v_job.id, jsonb_build_object(
    'from', v_job.status,
    'to', p_next_status
  ));

  RETURN jsonb_build_object('job_id', v_job.id, 'status', p_next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.update_job_stage(uuid, public.job_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_job_stage(uuid, public.job_status) TO authenticated;

-- 3. Refunds & Cancellations
CREATE OR REPLACE FUNCTION public.request_refund_or_cancel(
  p_job_id uuid,
  p_amount_kobo bigint,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_job public.cutting_jobs%ROWTYPE;
  v_receipt public.receipts%ROWTYPE;
  v_settings public.settings%ROWTYPE;
  v_paid bigint;
  v_already_refunded bigint;
  v_seq integer;
  v_refund_num text;
  v_refund_id uuid;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;
  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Reason (min 3 characters) is required';
  END IF;
  IF p_amount_kobo IS NULL OR p_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be greater than zero';
  END IF;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Job not found';
  END IF;
  SELECT * INTO v_receipt FROM public.receipts WHERE job_id = v_job.id;
  IF v_receipt.id IS NULL THEN
    RAISE EXCEPTION 'No receipt found for this job';
  END IF;

  SELECT COALESCE(SUM(amount_kobo), 0)::bigint INTO v_paid
  FROM public.payments WHERE job_id = v_job.id AND status = 'confirmed';

  SELECT COALESCE(SUM(amount_kobo), 0)::bigint INTO v_already_refunded
  FROM public.refunds WHERE job_id = v_job.id AND status IN ('pending', 'approved', 'paid');

  IF v_already_refunded + p_amount_kobo > v_paid THEN
    RAISE EXCEPTION 'Refund exceeds confirmed paid amount (max refundable: % kobo)',
      GREATEST(v_paid - v_already_refunded, 0);
  END IF;

  SELECT * INTO v_settings FROM public.settings WHERE id = true FOR UPDATE;
  v_seq := v_settings.next_refund_seq;
  UPDATE public.settings SET next_refund_seq = next_refund_seq + 1 WHERE id = true;
  v_refund_num := 'RN-' || to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY') || '-' || lpad(v_seq::text, 5, '0');

  INSERT INTO public.refunds (
    job_id, receipt_id, refund_number, amount_kobo, reason, status, requested_by
  ) VALUES (
    v_job.id, v_receipt.id, v_refund_num, p_amount_kobo, trim(p_reason), 'pending', v_staff_id
  )
  RETURNING id INTO v_refund_id;

  PERFORM private.log_audit(v_staff_id, 'refund_requested', 'refund', v_refund_id, jsonb_build_object(
    'refund_number', v_refund_num,
    'amount_kobo', p_amount_kobo,
    'reason', trim(p_reason)
  ));

  RETURN jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_refund_num, 'status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.request_refund_or_cancel(uuid, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_refund_or_cancel(uuid, bigint, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_refund(p_refund_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_role public.staff_role := (SELECT private.current_staff_role());
  v_ref public.refunds%ROWTYPE;
BEGIN
  IF v_staff_id IS NULL OR v_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: only Manager can approve or reject refunds';
  END IF;
  SELECT * INTO v_ref FROM public.refunds WHERE id = p_refund_id FOR UPDATE;
  IF v_ref.id IS NULL THEN
    RAISE EXCEPTION 'Refund not found';
  END IF;
  IF v_ref.status <> 'pending' THEN
    RAISE EXCEPTION 'Refund already reviewed';
  END IF;
  IF v_ref.requested_by = v_staff_id THEN
    RAISE EXCEPTION 'Self-approval blocked: cannot approve your own refund request';
  END IF;

  UPDATE public.refunds
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      approved_by = v_staff_id
  WHERE id = v_ref.id;

  PERFORM private.log_audit(v_staff_id, CASE WHEN p_approve THEN 'refund_approved' ELSE 'refund_rejected' END, 'refund', v_ref.id, '{}'::jsonb);
  RETURN jsonb_build_object('refund_id', v_ref.id, 'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
END;
$$;

REVOKE ALL ON FUNCTION public.review_refund(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_refund(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.payout_refund(p_refund_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_ref public.refunds%ROWTYPE;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;
  SELECT * INTO v_ref FROM public.refunds WHERE id = p_refund_id FOR UPDATE;
  IF v_ref.id IS NULL THEN
    RAISE EXCEPTION 'Refund not found';
  END IF;
  IF v_ref.status <> 'approved' THEN
    RAISE EXCEPTION 'Refund must be approved by a Manager before payout';
  END IF;

  UPDATE public.refunds
  SET status = 'paid', paid_by = v_staff_id, paid_at = now()
  WHERE id = v_ref.id;

  PERFORM private.log_audit(v_staff_id, 'refund_paid', 'refund', v_ref.id, jsonb_build_object('amount_kobo', v_ref.amount_kobo));
  RETURN jsonb_build_object('refund_id', v_ref.id, 'status', 'paid');
END;
$$;

REVOKE ALL ON FUNCTION public.payout_refund(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payout_refund(uuid) TO authenticated;

-- 4. Manager Dashboard & Audit Log
CREATE OR REPLACE FUNCTION public.get_manager_dashboard(
  p_date_from date DEFAULT (now() AT TIME ZONE 'Africa/Lagos')::date,
  p_date_to date DEFAULT (now() AT TIME ZONE 'Africa/Lagos')::date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role public.staff_role := (SELECT private.current_staff_role());
  v_payments jsonb;
  v_by_method jsonb;
  v_by_status jsonb;
  v_busiest_boards jsonb;
  v_total_received bigint;
  v_ready_count integer;
  v_total_debts bigint;
  v_total_refunds bigint;
BEGIN
  IF v_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: only Manager can access Manager Dashboard';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', py.id,
    'receipt_number', r.receipt_number,
    'customer_name', c.full_name,
    'amount_kobo', py.amount_kobo,
    'method', py.method,
    'seen_in_bank', py.seen_in_bank,
    'recorded_by_name', s.full_name,
    'created_at', py.created_at
  ) ORDER BY py.created_at DESC), '[]'::jsonb),
  COALESCE(SUM(py.amount_kobo), 0)::bigint
  INTO v_payments, v_total_received
  FROM public.payments py
  JOIN public.receipts r ON r.id = py.receipt_id
  JOIN public.cutting_jobs j ON j.id = py.job_id
  JOIN public.customers c ON c.id = j.customer_id
  JOIN public.staff s ON s.id = py.recorded_by
  WHERE py.status = 'confirmed'
    AND (py.created_at AT TIME ZONE 'Africa/Lagos')::date BETWEEN p_date_from AND p_date_to;

  SELECT jsonb_build_object(
    'cash', COALESCE(SUM(py.amount_kobo) FILTER (WHERE py.method = 'cash'), 0),
    'transfer', COALESCE(SUM(py.amount_kobo) FILTER (WHERE py.method = 'transfer'), 0),
    'pos', COALESCE(SUM(py.amount_kobo) FILTER (WHERE py.method = 'pos'), 0)
  )
  INTO v_by_method
  FROM public.payments py
  WHERE py.status = 'confirmed'
    AND (py.created_at AT TIME ZONE 'Africa/Lagos')::date BETWEEN p_date_from AND p_date_to;

  SELECT COALESCE(jsonb_object_agg(status, cnt), '{}'::jsonb)
  INTO v_by_status
  FROM (
    SELECT status::text AS status, COUNT(*)::integer AS cnt
    FROM public.cutting_jobs
    WHERE (created_at AT TIME ZONE 'Africa/Lagos')::date BETWEEN p_date_from AND p_date_to
    GROUP BY status
  ) s;

  SELECT COUNT(*)::integer INTO v_ready_count FROM public.cutting_jobs WHERE status = 'ready';

  SELECT COALESCE(SUM(GREATEST(j.total_kobo - COALESCE((
    SELECT SUM(py.amount_kobo) FROM public.payments py WHERE py.job_id = j.id AND py.status = 'confirmed'
  ), 0), 0)), 0)::bigint
  INTO v_total_debts
  FROM public.cutting_jobs j
  WHERE j.status NOT IN ('quote', 'cancelled');

  SELECT COALESCE(SUM(amount_kobo), 0)::bigint
  INTO v_total_refunds
  FROM public.refunds
  WHERE status = 'paid'
    AND (paid_at AT TIME ZONE 'Africa/Lagos')::date BETWEEN p_date_from AND p_date_to;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('size', sz, 'jobs', cnt)), '[]'::jsonb)
  INTO v_busiest_boards
  FROM (
    SELECT (board_length_mm || ' × ' || board_width_mm || ' mm') AS sz, COUNT(*)::integer AS cnt
    FROM public.cutting_jobs
    GROUP BY board_length_mm, board_width_mm
    ORDER BY cnt DESC
    LIMIT 5
  ) b;

  RETURN jsonb_build_object(
    'total_received_kobo', v_total_received,
    'totals_by_method', v_by_method,
    'payments', v_payments,
    'jobs_by_status', v_by_status,
    'ready_count', v_ready_count,
    'total_debts_kobo', v_total_debts,
    'total_refunds_kobo', v_total_refunds,
    'busiest_boards', v_busiest_boards
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_manager_dashboard(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_manager_dashboard(date, date) TO authenticated;
