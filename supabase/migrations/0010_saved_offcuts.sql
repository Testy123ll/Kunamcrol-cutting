-- KUNAMCROL MULTIBIZ ENTERPRISES — Saved Offcuts Reuse & Manager-Only Deletion
CREATE TABLE IF NOT EXISTS public.saved_offcuts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_job_id uuid REFERENCES public.cutting_jobs(id) ON DELETE SET NULL,
  board_name text NOT NULL CHECK (char_length(trim(board_name)) >= 1),
  board_colour text NOT NULL CHECK (char_length(trim(board_colour)) >= 1),
  thickness text NOT NULL DEFAULT '',
  length_mm integer NOT NULL CHECK (length_mm > 0),
  width_mm integer NOT NULL CHECK (width_mm > 0),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  is_used boolean NOT NULL DEFAULT false,
  used_in_job_id uuid REFERENCES public.cutting_jobs(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.saved_offcuts ENABLE ROW LEVEL SECURITY;

CREATE POLICY saved_offcuts_select_staff ON public.saved_offcuts
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY saved_offcuts_insert_staff ON public.saved_offcuts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_active_staff()));

-- Save offcuts from a job (Secretary or Manager)
CREATE OR REPLACE FUNCTION public.save_job_offcuts(
  p_job_id uuid,
  p_offcuts jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_job public.cutting_jobs%ROWTYPE;
  v_item jsonb;
  v_count integer := 0;
BEGIN
  IF v_staff_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: active staff account required';
  END IF;

  SELECT * INTO v_job FROM public.cutting_jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'Cutting job not found';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_offcuts, '[]'::jsonb))
  LOOP
    INSERT INTO public.saved_offcuts (
      source_job_id, board_name, board_colour, thickness,
      length_mm, width_mm, quantity, created_by
    ) VALUES (
      v_job.id,
      v_job.board_name,
      v_job.board_colour,
      v_job.thickness,
      (v_item->>'length_mm')::integer,
      (v_item->>'width_mm')::integer,
      GREATEST(COALESCE((v_item->>'quantity')::integer, 1), 1),
      v_staff_id
    );
    v_count := v_count + 1;
  END LOOP;

  PERFORM private.log_audit(v_staff_id, 'offcuts_saved', 'cutting_job', v_job.id, jsonb_build_object(
    'count', v_count
  ));

  RETURN jsonb_build_object('saved_count', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.save_job_offcuts(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_job_offcuts(uuid, jsonb) TO authenticated;

-- Mark offcuts as used when a new job consumes them
CREATE OR REPLACE FUNCTION public.mark_offcuts_used(
  p_offcut_ids uuid[],
  p_used_in_job_id uuid
)
RETURNS void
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
  UPDATE public.saved_offcuts
  SET is_used = true, used_in_job_id = p_used_in_job_id
  WHERE id = ANY(p_offcut_ids) AND is_used = false;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_offcuts_used(uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_offcuts_used(uuid[], uuid) TO authenticated;

-- Manager-only delete offcut (logged in audit_log)
CREATE OR REPLACE FUNCTION public.delete_saved_offcut(p_offcut_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_id uuid := (SELECT private.current_staff_id());
  v_role public.staff_role := (SELECT private.current_staff_role());
  v_off public.saved_offcuts%ROWTYPE;
BEGIN
  IF v_staff_id IS NULL OR v_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: only Manager can delete saved offcuts';
  END IF;

  SELECT * INTO v_off FROM public.saved_offcuts WHERE id = p_offcut_id;
  IF v_off.id IS NULL THEN
    RAISE EXCEPTION 'Saved offcut not found';
  END IF;

  DELETE FROM public.saved_offcuts WHERE id = p_offcut_id;

  PERFORM private.log_audit(v_staff_id, 'offcut_deleted', 'saved_offcut', p_offcut_id, jsonb_build_object(
    'board_name', v_off.board_name,
    'board_colour', v_off.board_colour,
    'thickness', v_off.thickness,
    'length_mm', v_off.length_mm,
    'width_mm', v_off.width_mm
  ));

  RETURN jsonb_build_object('deleted', true, 'id', p_offcut_id);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_saved_offcut(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_saved_offcut(uuid) TO authenticated;
