export type StaffRole = "secretary" | "manager";
export type JobStatus =
  | "quote"
  | "part_paid"
  | "paid"
  | "cutting"
  | "ready"
  | "collected"
  | "cancelled";
export type PaymentMethod = "cash" | "transfer" | "pos";
export type PaymentStatus = "confirmed" | "reversed";
export type UnitType = "mm" | "cm" | "in" | "ft";
export type BoardSource = "affiliate" | "own";

export interface StaffProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: StaffRole;
  is_active: boolean;
}

export interface Customer {
  id: string;
  full_name: string;
  phone: string;
  notes: string;
  created_at: string;
}

export interface AppSettings {
  company_name: string;
  company_address: string;
  company_phone: string;
  receipt_prefix: string;
  saw_cut_mm: number;
  edge_tape_mm: number;
  edge_trim_mm: number;
  min_offcut_mm: number;
  cutting_charge_mode: "none" | "per_cut" | "per_piece";
  cutting_charge_kobo: number;
  print_office_copy: boolean;
  receipt_footer: string;
}

export interface JobSummary {
  id: string;
  quote_number: string;
  receipt_number: string | null;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  board_name: string;
  board_colour: string;
  boards_needed: number;
  total_pieces: number;
  total_kobo: number;
  confirmed_paid_kobo: number;
  status: JobStatus;
  credit_approved: boolean;
  created_by_name: string;
  created_at: string;
}

export interface JobPieceDetail {
  id: string;
  row_index: number;
  piece_letter: string;
  label: string;
  length_mm: number;
  width_mm: number;
  quantity: number;
  unit_price_kobo: number;
  line_total_kobo: number;
  tape_top?: boolean;
  tape_bottom?: boolean;
  tape_left?: boolean;
  tape_right?: boolean;
  grain_direction?: "none" | "along_length" | "along_width";
}

export interface JobPaymentDetail {
  id: string;
  amount_kobo: number;
  method: PaymentMethod;
  seen_in_bank: boolean;
  reference: string;
  status: PaymentStatus;
  recorded_by_name: string;
  created_at: string;
}

export interface PaymentReversalDetail {
  id: string;
  payment_id: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  requested_by: string;
  created_at: string;
}

export interface JobDetail {
  id: string;
  quote_number: string;
  receipt_id: string | null;
  receipt_number: string | null;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  board_name: string;
  board_colour: string;
  thickness: string;
  board_source: BoardSource;
  board_note: string;
  unit: UnitType;
  board_length_mm: number;
  board_width_mm: number;
  kerf_mm: number;
  edge_tape_mm?: number;
  trim_mm: number;
  min_offcut_mm?: number;
  grain_direction?: "none" | "along_length" | "along_width";
  edge_banding_note?: string;
  boards_supplied: number | null;
  boards_needed: number;
  total_pieces: number;
  total_cuts: number;
  waste_pct: number;
  price_per_board_kobo?: number | null;
  extra_charge_kobo?: number | null;
  extra_charge_note?: string | null;
  cutting_charge_kobo: number;
  total_kobo: number;
  confirmed_paid_kobo: number;
  balance_kobo: number;
  status: JobStatus;
  credit_approved: boolean;
  credit_reason: string;
  created_by_name: string;
  created_at: string;
  pieces: JobPieceDetail[];
  boards: Array<{
    board_index: number;
    placements: Array<{ x: number; y: number; w: number; h: number; row: number }>;
    cuts: Array<{
      dir: "V" | "H";
      pos: number;
      region: { x: number; y: number; w: number; h: number };
    }>;
    leftovers: Array<{ x: number; y: number; w: number; h: number }>;
    offcuts: Array<{ x: number; y: number; w: number; h: number }>;
  }>;
  payments: JobPaymentDetail[];
  reversals: PaymentReversalDetail[];
}
