-- 0012_extra_charges.sql
-- Add optional extra charge amount and note to cutting jobs

ALTER TABLE public.cutting_jobs
  ADD COLUMN IF NOT EXISTS extra_charge_kobo bigint NOT NULL DEFAULT 0 CHECK (extra_charge_kobo >= 0),
  ADD COLUMN IF NOT EXISTS extra_charge_note text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.create_cutting_job(
  p_customer_id uuid, p_board_name text, p_board_colour text, p_thickness text,
  p_board_source text, p_board_note text, p_unit text, p_board_length_mm integer,
  p_board_width_mm integer, p_kerf_mm integer, p_trim_mm integer, p_boards_supplied integer,
  p_boards_needed integer, p_total_pieces integer, p_total_cuts integer, p_waste_pct numeric,
  p_pieces jsonb, p_boards jsonb, p_plan_json jsonb DEFAULT '{}'::jsonb, p_client_offline_id text DEFAULT NULL,
  p_edge_tape_mm integer DEFAULT 0, p_grain_direction text DEFAULT 'none', p_edge_banding_note text DEFAULT '',
  p_min_offcut_mm integer DEFAULT 100,
  p_price_per_board_kobo bigint DEFAULT NULL,
  p_extra_charge_kobo bigint DEFAULT 0,
  p_extra_charge_note text DEFAULT ''
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_staff_id uuid; v_existing public.cutting_jobs%ROWTYPE; v_settings public.settings%ROWTYPE;
  v_quote_seq integer; v_quote_number text; v_job_id uuid; v_pieces_total bigint := 0; v_cutting_charge bigint := 0;
  v_board_price bigint; v_extra bigint := GREATEST(COALESCE(p_extra_charge_kobo, 0), 0);
  v_piece jsonb; v_board jsonb; v_idx integer := 0; v_qty integer; v_unit_price bigint; v_line_total bigint;
BEGIN
  v_staff_id := (SELECT private.current_staff_id());
  IF v_staff_id IS NULL THEN RAISE EXCEPTION 'Forbidden: active staff account required'; END IF;
  IF p_client_offline_id IS NOT NULL AND length(trim(p_client_offline_id)) > 0 THEN
    SELECT * INTO v_existing FROM public.cutting_jobs WHERE client_offline_id = trim(p_client_offline_id);
    IF v_existing.id IS NOT NULL THEN
      RETURN jsonb_build_object('job_id', v_existing.id, 'quote_number', v_existing.quote_number, 'total_kobo', v_existing.total_kobo, 'duplicate', true);
    END IF;
  END IF;
  IF p_customer_id IS NULL THEN RAISE EXCEPTION 'Customer is required'; END IF;
  IF trim(COALESCE(p_board_name, '')) = '' OR trim(COALESCE(p_board_colour, '')) = '' THEN RAISE EXCEPTION 'Board name and colour are required'; END IF;
  IF p_pieces IS NULL OR jsonb_array_length(p_pieces) = 0 THEN RAISE EXCEPTION 'At least one piece row is required'; END IF;
  SELECT * INTO v_settings FROM public.settings WHERE id = true FOR UPDATE;
  v_quote_seq := v_settings.next_quote_seq;
  UPDATE public.settings SET next_quote_seq = next_quote_seq + 1 WHERE id = true;
  v_quote_number := 'Q-' || to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY') || '-' || lpad(v_quote_seq::text, 5, '0');
  v_board_price := COALESCE(p_price_per_board_kobo, NULLIF(p_plan_json->>'pricePerBoardKobo', '')::bigint);

  FOR v_piece IN SELECT * FROM jsonb_array_elements(p_pieces) LOOP
    v_qty := (v_piece->>'quantity')::integer; v_unit_price := COALESCE((v_piece->>'unit_price_kobo')::bigint, 0);
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Piece quantity must be greater than zero'; END IF;
    IF v_unit_price < 0 THEN RAISE EXCEPTION 'Every piece row must have a valid non-negative price'; END IF;
    v_pieces_total := v_pieces_total + (v_qty * v_unit_price);
  END LOOP;

  IF v_board_price IS NOT NULL THEN
    IF v_board_price < 0 THEN RAISE EXCEPTION 'Price per board cannot be negative'; END IF;
    v_pieces_total := GREATEST(p_boards_needed, 0) * v_board_price;
  END IF;

  IF v_settings.cutting_charge_mode = 'per_cut' THEN v_cutting_charge := GREATEST(p_total_cuts, 0) * v_settings.cutting_charge_kobo;
  ELSIF v_settings.cutting_charge_mode = 'per_piece' THEN v_cutting_charge := GREATEST(p_total_pieces, 0) * v_settings.cutting_charge_kobo; END IF;

  INSERT INTO public.cutting_jobs (
    quote_number, customer_id, board_name, board_colour, thickness, board_source, board_note, unit,
    board_length_mm, board_width_mm, kerf_mm, edge_tape_mm, trim_mm, min_offcut_mm,
    boards_supplied, boards_needed, total_pieces, total_cuts, waste_pct,
    price_per_board_kobo, extra_charge_kobo, extra_charge_note, cutting_charge_kobo, total_kobo, status, plan_json, client_offline_id,
    grain_direction, edge_banding_note, created_by
  ) VALUES (
    v_quote_number, p_customer_id, trim(p_board_name), trim(p_board_colour), trim(COALESCE(p_thickness, '')),
    COALESCE(p_board_source, 'affiliate'), trim(COALESCE(p_board_note, '')), COALESCE(p_unit, 'mm'),
    p_board_length_mm, p_board_width_mm, p_kerf_mm, GREATEST(COALESCE(p_edge_tape_mm, 0), 0), p_trim_mm,
    GREATEST(COALESCE(p_min_offcut_mm, 100), 0), p_boards_supplied, p_boards_needed, p_total_pieces,
    p_total_cuts, p_waste_pct, v_board_price, v_extra, trim(COALESCE(p_extra_charge_note, '')),
    v_cutting_charge, v_pieces_total + v_cutting_charge + v_extra, 'quote',
    COALESCE(p_plan_json, '{}'::jsonb), NULLIF(trim(COALESCE(p_client_offline_id, '')), ''),
    COALESCE(NULLIF(p_grain_direction, ''), 'none'), trim(COALESCE(p_edge_banding_note, '')), v_staff_id
  ) RETURNING id INTO v_job_id;

  FOR v_piece IN SELECT * FROM jsonb_array_elements(p_pieces) LOOP
    v_idx := v_idx + 1; v_qty := (v_piece->>'quantity')::integer; v_unit_price := COALESCE((v_piece->>'unit_price_kobo')::bigint, 0); v_line_total := v_qty * v_unit_price;
    INSERT INTO public.cutting_job_pieces (
      job_id, row_index, piece_letter, label, length_mm, width_mm, quantity, unit_price_kobo, line_total_kobo,
      tape_top, tape_bottom, tape_left, tape_right, grain_direction
    ) VALUES (
      v_job_id, v_idx - 1, COALESCE(v_piece->>'piece_letter', chr(64 + v_idx)), COALESCE(v_piece->>'label', ''),
      (v_piece->>'length_mm')::integer, (v_piece->>'width_mm')::integer, v_qty, v_unit_price, v_line_total,
      COALESCE((v_piece->>'tape_top')::boolean, false),
      COALESCE((v_piece->>'tape_bottom')::boolean, false),
      COALESCE((v_piece->>'tape_left')::boolean, false),
      COALESCE((v_piece->>'tape_right')::boolean, false),
      COALESCE(NULLIF(p_piece->>'grain_direction', ''), 'none')
    );
  END LOOP;

  v_idx := 0;
  FOR v_board IN SELECT * FROM jsonb_array_elements(COALESCE(p_boards, '[]'::jsonb)) LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.cutting_job_boards (job_id, board_index, placements_json, cuts_json, leftovers_json, offcuts_json)
    VALUES (v_job_id, v_idx, COALESCE(v_board->'placements', '[]'::jsonb), COALESCE(v_board->'cuts', '[]'::jsonb), COALESCE(v_board->'leftovers', '[]'::jsonb), COALESCE(v_board->'offcuts', '[]'::jsonb));
  END LOOP;

  PERFORM private.log_audit(v_staff_id, 'job_created', 'cutting_job', v_job_id, jsonb_build_object('quote_number', v_quote_number, 'total_kobo', v_pieces_total + v_cutting_charge + v_extra));
  RETURN jsonb_build_object('job_id', v_job_id, 'quote_number', v_quote_number, 'total_kobo', v_pieces_total + v_cutting_charge + v_extra, 'duplicate', false);
END;
$$;
REVOKE ALL ON FUNCTION public.create_cutting_job(uuid, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, numeric, jsonb, jsonb, jsonb, text, integer, text, text, integer, bigint, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_cutting_job(uuid, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, numeric, jsonb, jsonb, jsonb, text, integer, text, text, integer, bigint, bigint, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_cutting_job(
  p_job_id uuid, p_customer_id uuid, p_board_name text, p_board_colour text, p_thickness text,
  p_board_source text, p_board_note text, p_unit text, p_board_length_mm integer,
  p_board_width_mm integer, p_kerf_mm integer, p_trim_mm integer, p_boards_supplied integer,
  p_boards_needed integer, p_total_pieces integer, p_total_cuts integer, p_waste_pct numeric,
  p_pieces jsonb, p_boards jsonb, p_plan_json jsonb DEFAULT '{}'::jsonb,
  p_edge_tape_mm integer DEFAULT 0, p_grain_direction text DEFAULT 'none', p_edge_banding_note text DEFAULT '',
  p_min_offcut_mm integer DEFAULT 100,
  p_price_per_board_kobo bigint DEFAULT NULL,
  p_extra_charge_kobo bigint DEFAULT 0,
  p_extra_charge_note text DEFAULT ''
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_staff_id uuid; v_role text; v_job public.cutting_jobs%ROWTYPE; v_settings public.settings%ROWTYPE;
  v_pieces_total bigint := 0; v_cutting_charge bigint := 0;
  v_board_price bigint; v_extra bigint := GREATEST(COALESCE(p_extra_charge_kobo, 0), 0);
  v_piece jsonb; v_board jsonb; v_idx integer := 0; v_qty integer; v_unit_price bigint; v_line_total bigint;
BEGIN
  v_staff_id := (SELECT private.current_staff_id());
  v_role := (SELECT private.current_staff_role());
  IF v_staff_id IS NULL THEN RAISE EXCEPTION 'Forbidden: active staff account required'; END IF;
  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN RAISE EXCEPTION 'Job not found'; END IF;
  IF v_job.status IN ('collected', 'cancelled') THEN RAISE EXCEPTION 'Collected or cancelled jobs cannot be edited'; END IF;
  IF v_job.status <> 'quote' AND v_role <> 'manager' THEN RAISE EXCEPTION 'Only a manager can edit a job after quote stage'; END IF;
  IF p_customer_id IS NULL THEN RAISE EXCEPTION 'Customer is required'; END IF;
  IF trim(COALESCE(p_board_name, '')) = '' OR trim(COALESCE(p_board_colour, '')) = '' THEN RAISE EXCEPTION 'Board name and colour are required'; END IF;
  IF p_pieces IS NULL OR jsonb_array_length(p_pieces) = 0 THEN RAISE EXCEPTION 'At least one piece row is required'; END IF;
  SELECT * INTO v_settings FROM public.settings WHERE id = true;
  v_board_price := COALESCE(p_price_per_board_kobo, NULLIF(p_plan_json->>'pricePerBoardKobo', '')::bigint);

  FOR v_piece IN SELECT * FROM jsonb_array_elements(p_pieces) LOOP
    v_qty := (v_piece->>'quantity')::integer; v_unit_price := COALESCE((v_piece->>'unit_price_kobo')::bigint, 0);
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Piece quantity must be greater than zero'; END IF;
    IF v_unit_price < 0 THEN RAISE EXCEPTION 'Every piece row must have a valid non-negative price'; END IF;
    v_pieces_total := v_pieces_total + (v_qty * v_unit_price);
  END LOOP;

  IF v_board_price IS NOT NULL THEN
    IF v_board_price < 0 THEN RAISE EXCEPTION 'Price per board cannot be negative'; END IF;
    v_pieces_total := GREATEST(p_boards_needed, 0) * v_board_price;
  END IF;

  IF v_settings.cutting_charge_mode = 'per_cut' THEN v_cutting_charge := GREATEST(p_total_cuts, 0) * v_settings.cutting_charge_kobo;
  ELSIF v_settings.cutting_charge_mode = 'per_piece' THEN v_cutting_charge := GREATEST(p_total_pieces, 0) * v_settings.cutting_charge_kobo; END IF;

  UPDATE public.cutting_jobs SET
    customer_id = p_customer_id,
    board_name = trim(p_board_name),
    board_colour = trim(p_board_colour),
    thickness = trim(COALESCE(p_thickness, '')),
    board_source = COALESCE(p_board_source, 'affiliate'),
    board_note = trim(COALESCE(p_board_note, '')),
    unit = COALESCE(p_unit, 'mm'),
    board_length_mm = p_board_length_mm,
    board_width_mm = p_board_width_mm,
    kerf_mm = p_kerf_mm,
    edge_tape_mm = GREATEST(COALESCE(p_edge_tape_mm, 0), 0),
    trim_mm = p_trim_mm,
    min_offcut_mm = GREATEST(COALESCE(p_min_offcut_mm, 100), 0),
    boards_supplied = p_boards_supplied,
    boards_needed = p_boards_needed,
    total_pieces = p_total_pieces,
    total_cuts = p_total_cuts,
    waste_pct = p_waste_pct,
    price_per_board_kobo = v_board_price,
    extra_charge_kobo = v_extra,
    extra_charge_note = trim(COALESCE(p_extra_charge_note, '')),
    cutting_charge_kobo = v_cutting_charge,
    total_kobo = v_pieces_total + v_cutting_charge + v_extra,
    plan_json = COALESCE(p_plan_json, '{}'::jsonb),
    grain_direction = COALESCE(NULLIF(p_grain_direction, ''), 'none'),
    edge_banding_note = trim(COALESCE(p_edge_banding_note, '')),
    updated_at = now()
  WHERE id = v_job.id;

  DELETE FROM public.cutting_job_pieces WHERE job_id = v_job.id;
  FOR v_piece IN SELECT * FROM jsonb_array_elements(p_pieces) LOOP
    v_idx := v_idx + 1; v_qty := (v_piece->>'quantity')::integer; v_unit_price := COALESCE((v_piece->>'unit_price_kobo')::bigint, 0); v_line_total := v_qty * v_unit_price;
    INSERT INTO public.cutting_job_pieces (
      job_id, row_index, piece_letter, label, length_mm, width_mm, quantity, unit_price_kobo, line_total_kobo,
      tape_top, tape_bottom, tape_left, tape_right, grain_direction
    ) VALUES (
      v_job.id, v_idx - 1, COALESCE(v_piece->>'piece_letter', chr(64 + v_idx)), COALESCE(v_piece->>'label', ''),
      (v_piece->>'length_mm')::integer, (v_piece->>'width_mm')::integer, v_qty, v_unit_price, v_line_total,
      COALESCE((v_piece->>'tape_top')::boolean, false),
      COALESCE((v_piece->>'tape_bottom')::boolean, false),
      COALESCE((v_piece->>'tape_left')::boolean, false),
      COALESCE((v_piece->>'tape_right')::boolean, false),
      COALESCE(NULLIF(p_piece->>'grain_direction', ''), 'none')
    );
  END LOOP;

  DELETE FROM public.cutting_job_boards WHERE job_id = v_job.id;
  v_idx := 0;
  FOR v_board IN SELECT * FROM jsonb_array_elements(COALESCE(p_boards, '[]'::jsonb)) LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.cutting_job_boards (job_id, board_index, placements_json, cuts_json, leftovers_json, offcuts_json)
    VALUES (v_job.id, v_idx, COALESCE(v_board->'placements', '[]'::jsonb), COALESCE(v_board->'cuts', '[]'::jsonb), COALESCE(v_board->'leftovers', '[]'::jsonb), COALESCE(v_board->'offcuts', '[]'::jsonb));
  END LOOP;

  PERFORM private.log_audit(v_staff_id, 'job_updated', 'cutting_job', v_job.id, jsonb_build_object('total_kobo', v_pieces_total + v_cutting_charge + v_extra));
  RETURN jsonb_build_object('job_id', v_job.id, 'total_kobo', v_pieces_total + v_cutting_charge + v_extra);
END;
$$;
REVOKE ALL ON FUNCTION public.update_cutting_job(uuid, uuid, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, numeric, jsonb, jsonb, jsonb, integer, text, text, integer, bigint, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_cutting_job(uuid, uuid, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, numeric, jsonb, jsonb, jsonb, integer, text, text, integer, bigint, bigint, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_job_detail(p_job_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_job public.cutting_jobs%ROWTYPE; v_customer public.customers%ROWTYPE; v_receipt public.receipts%ROWTYPE;
  v_staff_name text; v_pieces jsonb; v_boards jsonb; v_payments jsonb; v_reversals jsonb; v_paid bigint;
BEGIN
  IF NOT (SELECT private.is_active_staff()) THEN RAISE EXCEPTION 'Forbidden: active staff account required'; END IF;
  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN RAISE EXCEPTION 'Job not found'; END IF;
  SELECT * INTO v_customer FROM public.customers WHERE id = v_job.customer_id;
  SELECT * INTO v_receipt FROM public.receipts WHERE job_id = v_job.id;
  SELECT full_name INTO v_staff_name FROM public.staff WHERE id = v_job.created_by;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id, 'row_index', p.row_index, 'piece_letter', p.piece_letter, 'label', p.label,
    'length_mm', p.length_mm, 'width_mm', p.width_mm, 'quantity', p.quantity,
    'unit_price_kobo', p.unit_price_kobo, 'line_total_kobo', p.line_total_kobo,
    'tape_top', p.tape_top, 'tape_bottom', p.tape_bottom, 'tape_left', p.tape_left, 'tape_right', p.tape_right,
    'grain_direction', p.grain_direction
  ) ORDER BY p.row_index), '[]'::jsonb) INTO v_pieces FROM public.cutting_job_pieces p WHERE p.job_id = v_job.id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('board_index', b.board_index, 'placements', b.placements_json, 'cuts', b.cuts_json, 'leftovers', b.leftovers_json, 'offcuts', b.offcuts_json) ORDER BY b.board_index), '[]'::jsonb) INTO v_boards FROM public.cutting_job_boards b WHERE b.job_id = v_job.id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', py.id, 'amount_kobo', py.amount_kobo, 'method', py.method, 'seen_in_bank', py.seen_in_bank, 'reference', py.reference, 'status', py.status, 'recorded_by_name', st.full_name, 'created_at', py.created_at) ORDER BY py.created_at), '[]'::jsonb) INTO v_payments FROM public.payments py JOIN public.staff st ON st.id = py.recorded_by WHERE py.job_id = v_job.id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', rv.id, 'payment_id', rv.payment_id, 'reason', rv.reason, 'status', rv.status, 'requested_by', rv.requested_by, 'created_at', rv.created_at) ORDER BY rv.created_at DESC), '[]'::jsonb) INTO v_reversals FROM public.payment_reversals rv WHERE rv.job_id = v_job.id;
  SELECT COALESCE(SUM(amount_kobo), 0)::bigint INTO v_paid FROM public.payments WHERE job_id = v_job.id AND status = 'confirmed';
  RETURN jsonb_build_object('id', v_job.id, 'quote_number', v_job.quote_number, 'receipt_id', v_receipt.id, 'receipt_number', v_receipt.receipt_number, 'customer_id', v_customer.id, 'customer_name', v_customer.full_name, 'customer_phone', v_customer.phone, 'board_name', v_job.board_name, 'board_colour', v_job.board_colour, 'thickness', v_job.thickness, 'board_source', v_job.board_source, 'board_note', v_job.board_note, 'unit', v_job.unit, 'board_length_mm', v_job.board_length_mm, 'board_width_mm', v_job.board_width_mm, 'kerf_mm', v_job.kerf_mm, 'edge_tape_mm', v_job.edge_tape_mm, 'trim_mm', v_job.trim_mm, 'min_offcut_mm', v_job.min_offcut_mm, 'grain_direction', v_job.grain_direction, 'edge_banding_note', v_job.edge_banding_note, 'boards_supplied', v_job.boards_supplied, 'boards_needed', v_job.boards_needed, 'total_pieces', v_job.total_pieces, 'total_cuts', v_job.total_cuts, 'waste_pct', v_job.waste_pct, 'price_per_board_kobo', v_job.price_per_board_kobo, 'extra_charge_kobo', v_job.extra_charge_kobo, 'extra_charge_note', v_job.extra_charge_note, 'cutting_charge_kobo', v_job.cutting_charge_kobo, 'total_kobo', v_job.total_kobo, 'confirmed_paid_kobo', v_paid, 'balance_kobo', GREATEST(v_job.total_kobo - v_paid, 0), 'status', v_job.status, 'credit_approved', v_job.credit_approved, 'credit_reason', v_job.credit_reason, 'created_by_name', COALESCE(v_staff_name, 'Staff'), 'created_at', v_job.created_at, 'pieces', v_pieces, 'boards', v_boards, 'payments', v_payments, 'reversals', v_reversals);
END;
$$;
REVOKE ALL ON FUNCTION public.get_job_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_job_detail(uuid) TO authenticated;
