-- KUNAMCROL MULTIBIZ ENTERPRISES — Default Settings & Clearly Labelled Sample Data
INSERT INTO public.settings (
  id, company_name, receipt_prefix, saw_cut_mm, edge_trim_mm,
  cutting_charge_mode, cutting_charge_kobo, print_office_copy, receipt_footer
) VALUES (
  true,
  'KUNAMCROL MULTIBIZ ENTERPRISES',
  'K-',
  3,
  0,
  'none',
  0,
  false,
  'Thank you for choosing KUNAMCROL MULTIBIZ ENTERPRISES.'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.customers (full_name, phone, notes)
SELECT v.full_name, v.phone, v.notes
FROM (VALUES
  ('[SAMPLE] Adebayo Furnitures', '0803 555 0142', 'Sample customer for testing'),
  ('[SAMPLE] Chinedu Woodworks', '0802 555 0199', 'Sample customer for testing'),
  ('[SAMPLE] Grace Interiors', '0809 555 0114', 'Sample customer for testing')
) AS v(full_name, phone, notes)
WHERE NOT EXISTS (SELECT 1 FROM public.customers c WHERE c.phone = v.phone);
