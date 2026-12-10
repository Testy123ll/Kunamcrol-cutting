-- KUNAMCROL MULTIBIZ ENTERPRISES — Cutting Jobs, Boards & Pieces
CREATE TABLE IF NOT EXISTS public.cutting_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  board_name text NOT NULL CHECK (char_length(trim(board_name)) >= 1),
  board_colour text NOT NULL CHECK (char_length(trim(board_colour)) >= 1),
  thickness text NOT NULL DEFAULT '',
  board_source text NOT NULL DEFAULT 'affiliate' CHECK (board_source IN ('affiliate', 'own')),
  board_note text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT 'mm' CHECK (unit IN ('mm', 'cm', 'in', 'ft')),
  board_length_mm integer NOT NULL CHECK (board_length_mm > 0),
  board_width_mm integer NOT NULL CHECK (board_width_mm > 0),
  kerf_mm integer NOT NULL DEFAULT 3 CHECK (kerf_mm >= 0),
  trim_mm integer NOT NULL DEFAULT 0 CHECK (trim_mm >= 0),
  boards_supplied integer CHECK (boards_supplied IS NULL OR boards_supplied >= 0),
  boards_needed integer NOT NULL CHECK (boards_needed >= 1),
  total_pieces integer NOT NULL CHECK (total_pieces >= 1),
  total_cuts integer NOT NULL CHECK (total_cuts >= 0),
  waste_pct numeric(5,1) NOT NULL DEFAULT 0,
  cutting_charge_kobo bigint NOT NULL DEFAULT 0 CHECK (cutting_charge_kobo >= 0),
  total_kobo bigint NOT NULL CHECK (total_kobo >= 0),
  status public.job_status NOT NULL DEFAULT 'quote',
  credit_approved boolean NOT NULL DEFAULT false,
  credit_requested_by uuid REFERENCES public.staff(id),
  credit_approved_by uuid REFERENCES public.staff(id),
  credit_reason text NOT NULL DEFAULT '',
  plan_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES public.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cutting_job_pieces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.cutting_jobs(id) ON DELETE CASCADE,
  row_index integer NOT NULL,
  piece_letter text NOT NULL,
  label text NOT NULL DEFAULT '',
  length_mm integer NOT NULL CHECK (length_mm > 0),
  width_mm integer NOT NULL CHECK (width_mm > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_kobo bigint NOT NULL CHECK (unit_price_kobo >= 0),
  line_total_kobo bigint NOT NULL CHECK (line_total_kobo >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cutting_job_boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.cutting_jobs(id) ON DELETE CASCADE,
  board_index integer NOT NULL CHECK (board_index >= 1),
  placements_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  cuts_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  leftovers_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  offcuts_json jsonb NOT NULL DEFAULT '[]'::jsonb
);

ALTER TABLE public.cutting_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cutting_job_pieces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cutting_job_boards ENABLE ROW LEVEL SECURITY;

CREATE POLICY cutting_jobs_select_staff ON public.cutting_jobs
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY cutting_job_pieces_select_staff ON public.cutting_job_pieces
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY cutting_job_boards_select_staff ON public.cutting_job_boards
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

-- Atomic RPC to create a cutting job as a Quote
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
  p_plan_json jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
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

  -- Validate every piece row and sum prices server-side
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
    plan_json, created_by
  ) VALUES (
    v_quote_number, p_customer_id, trim(p_board_name), trim(p_board_colour), trim(COALESCE(p_thickness, '')),
    COALESCE(p_board_source, 'affiliate'), trim(COALESCE(p_board_note, '')), COALESCE(p_unit, 'mm'),
    p_board_length_mm, p_board_width_mm, p_kerf_mm, p_trim_mm, p_boards_supplied,
    p_boards_needed, p_total_pieces, p_total_cuts, p_waste_pct, v_cutting_charge,
    v_pieces_total + v_cutting_charge, 'quote', COALESCE(p_plan_json, '{}'::jsonb), v_staff_id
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
    'total_kobo', v_pieces_total + v_cutting_charge
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_cutting_job(uuid, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, numeric, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_cutting_job(uuid, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, numeric, jsonb, jsonb, jsonb) TO authenticated;
