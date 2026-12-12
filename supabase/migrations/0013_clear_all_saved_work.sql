-- 0013_clear_all_saved_work.sql
-- Removes ALL saved cutting jobs, receipts, payments, refunds, saved offcuts, and sample customers
-- so KUNAMCROL starts completely fresh. Keeps staff accounts and app settings intact.

DELETE FROM public.refunds;
DELETE FROM public.payment_reversals;
DELETE FROM public.payments;
DELETE FROM public.receipts;
DELETE FROM public.saved_offcuts;
DELETE FROM public.cutting_job_boards;
DELETE FROM public.cutting_job_pieces;
DELETE FROM public.cutting_jobs;
DELETE FROM public.customers;

UPDATE public.settings
SET next_receipt_seq = 1,
    next_quote_seq = 1,
    updated_at = now()
WHERE id = true;
