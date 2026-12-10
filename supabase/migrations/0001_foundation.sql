-- KUNAMCROL MULTIBIZ ENTERPRISES — Foundation Schema, Roles, RLS & Audit Log
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS private;

DO $$ BEGIN
  CREATE TYPE public.staff_role AS ENUM ('secretary', 'manager');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.job_status AS ENUM (
    'quote', 'part_paid', 'paid', 'cutting', 'ready', 'collected', 'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_method AS ENUM ('cash', 'transfer', 'pos');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM ('confirmed', 'reversed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.approval_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Staff table (only Manager creates/manages staff)
CREATE TABLE IF NOT EXISTS public.staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email text NOT NULL UNIQUE,
  phone text NOT NULL DEFAULT '',
  role public.staff_role NOT NULL DEFAULT 'secretary',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Customers table (name & phone required)
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  phone text NOT NULL CHECK (char_length(trim(phone)) >= 7),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Settings singleton
CREATE TABLE IF NOT EXISTS public.settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  company_name text NOT NULL DEFAULT 'KUNAMCROL MULTIBIZ ENTERPRISES',
  company_address text NOT NULL DEFAULT '',
  company_phone text NOT NULL DEFAULT '',
  receipt_prefix text NOT NULL DEFAULT 'K-',
  next_receipt_seq integer NOT NULL DEFAULT 1 CHECK (next_receipt_seq >= 1),
  next_quote_seq integer NOT NULL DEFAULT 1 CHECK (next_quote_seq >= 1),
  saw_cut_mm integer NOT NULL DEFAULT 3 CHECK (saw_cut_mm >= 0),
  edge_trim_mm integer NOT NULL DEFAULT 0 CHECK (edge_trim_mm >= 0),
  cutting_charge_mode text NOT NULL DEFAULT 'none' CHECK (cutting_charge_mode IN ('none', 'per_cut', 'per_piece')),
  cutting_charge_kobo bigint NOT NULL DEFAULT 0 CHECK (cutting_charge_kobo >= 0),
  print_office_copy boolean NOT NULL DEFAULT false,
  receipt_footer text NOT NULL DEFAULT 'Thank you for your patronage.',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Immutable Audit Log
CREATE TABLE IF NOT EXISTS public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_staff_id uuid REFERENCES public.staff(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Private helper functions
CREATE OR REPLACE FUNCTION private.current_staff_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM public.staff
  WHERE auth_user_id = auth.uid() AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_staff_role()
RETURNS public.staff_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role FROM public.staff
  WHERE auth_user_id = auth.uid() AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff
    WHERE auth_user_id = auth.uid() AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.log_audit(
  p_actor_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_log (actor_staff_id, action, entity_type, entity_id, details)
  VALUES (p_actor_id, p_action, p_entity_type, p_entity_id, COALESCE(p_details, '{}'::jsonb));
$$;

-- Enable RLS (deny by default)
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- Staff policies
CREATE POLICY staff_select_self_or_manager ON public.staff
  FOR SELECT TO authenticated
  USING (
    auth_user_id = auth.uid()
    OR (SELECT private.current_staff_role()) = 'manager'
  );

CREATE POLICY staff_insert_manager ON public.staff
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.current_staff_role()) = 'manager');

CREATE POLICY staff_update_manager ON public.staff
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_staff_role()) = 'manager')
  WITH CHECK ((SELECT private.current_staff_role()) = 'manager');

-- Customer policies
CREATE POLICY customers_select_staff ON public.customers
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY customers_insert_staff ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_active_staff()));

CREATE POLICY customers_update_staff ON public.customers
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_active_staff()))
  WITH CHECK ((SELECT private.is_active_staff()));

-- Settings policies
CREATE POLICY settings_select_staff ON public.settings
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY settings_update_manager ON public.settings
  FOR UPDATE TO authenticated
  USING ((SELECT private.current_staff_role()) = 'manager')
  WITH CHECK ((SELECT private.current_staff_role()) = 'manager');

-- Audit log policies: Manager can read; no direct insert/update/delete from client
CREATE POLICY audit_select_manager ON public.audit_log
  FOR SELECT TO authenticated
  USING ((SELECT private.current_staff_role()) = 'manager');

-- RPC to fetch current logged-in staff profile
CREATE OR REPLACE FUNCTION public.get_my_staff_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.staff%ROWTYPE;
BEGIN
  SELECT * INTO v_row
  FROM public.staff
  WHERE auth_user_id = auth.uid() AND is_active = true
  LIMIT 1;

  IF v_row.id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'full_name', v_row.full_name,
    'email', v_row.email,
    'phone', v_row.phone,
    'role', v_row.role,
    'is_active', v_row.is_active
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_staff_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_staff_profile() TO authenticated;
