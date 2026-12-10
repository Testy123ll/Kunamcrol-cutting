# KUNAMCROL MULTIBIZ ENTERPRISES — Cutting System Specification

You are a senior full-stack engineer. Build a staff system for KUNAMCROL MULTIBIZ ENTERPRISES, a company in Nigeria that cuts boards to size using a machine that makes straight cuts only. Customers bring their own boards or buy them from an affiliate company. This app only handles cutting jobs. Boards bought from the affiliate are paid for and recorded on the affiliate's own system, not here.

**Do not build everything at once.** Read this specification, confirm your understanding, list any unclear points, and wait for my stage prompt.

## Stack
- React with TypeScript, Tailwind CSS and shadcn/ui built with Vite
- Supabase: PostgreSQL, Auth, Storage, Row Level Security, database functions and Edge Functions
- Installable PWA with IndexedDB for offline recording
- Currency in Naira, stored as integer kobo. Timezone Africa/Lagos
- Mobile first. Large buttons, plain English, usable on low-cost Android phones and slow networks

## Staff area and login
- A staff-only app. No public pages except the login page.
- Staff sign in with their own accounts. No public sign-up: the Manager creates staff accounts.
- This app has its own accounts. It shares no logins, database or storage with any other system.

## Roles
Only two roles.

| Role | Can do |
|---|---|
| Secretary/Accountant | Create customers and cutting jobs, record and confirm payments, print and share documents, mark jobs Cutting, Ready or Collected, request cancellations, refunds and credit, pay out approved refunds |
| Manager | Everything the Secretary/Accountant can do, plus approve credit, cancellations, refunds and payment reversals, create and manage staff accounts and settings, and view all reports and the audit log |

The machine operator does not need an account. They work from the printed cutting sheet and the Secretary/Accountant updates the job status.

With only two roles there is no second person to check payments, so these controls replace that check:
- A recorded payment can never be edited or deleted. A mistake is fixed by a reversal that the Manager must approve. Both stay on record.
- Cancellations, refunds, credit, and changing a price or quantity after a receipt is issued all need Manager approval. Nobody approves their own request.
- A payment by bank transfer can be saved only after ticking "Seen in the bank account".
- The Manager's dashboard shows every payment recorded each day, with totals by payment method, so the Manager can compare it with the bank.

## Core workflow
1. The Secretary/Accountant opens **New cutting job**: customer name and phone number (required), board name and colour (required), board size, thickness, and the pieces wanted, each with length, width, quantity and **price each**.
2. The system works out how many boards are needed, how each board is cut, and draws a diagram of every board with dimensions and a numbered cutting order.
3. The job is saved as a **Quote**. When the customer pays, the Secretary/Accountant records and confirms the payment and the quote becomes the **Cutting receipt**.
4. The machine operator cuts using the printed **cutting sheet**. The Secretary/Accountant marks the job Cutting, then Ready.
5. The customer collects the finished pieces and the job is marked Collected.
6. The Manager sees who did each step and when.

There are no handwritten receipts. An unconfirmed payment never appears as paid.

## Documents per cutting job
- **Cutting receipt** for the customer: company name, receipt number, date, customer name and phone, board name and colour, one line per size (quantity, price each, amount), total, amount paid, payment method, balance and the name of the staff member.
- **Cutting sheet** for the operator: customer name and phone, board name and colour, piece list, one page per board with the diagram and cut order. It shows no prices.
- Print only the customer copy by default. An admin setting "Print an office copy" is off by default. Everything can be reprinted from the saved job.
- Printing uses the browser print dialog with A4 and 80mm or 58mm layouts. Sharing uses the phone's share menu, with PDF download as a fallback.

## Business rules
- The server assigns a unique, sequential receipt number with a configurable prefix (default "K-"). Users cannot type or change it.
- Pieces may always be turned 90 degrees. There is no grain direction option.
- Straight, edge-to-edge cuts only.
- Every size row must have a price before the receipt can be created. Line amount = quantity x price each. Prices are whole Naira stored as kobo and never negative.
- Optional cutting charge per cut or per piece, set by the Manager in settings, off by default. It appears as its own line.
- Finished pieces are handed over only when payment is confirmed in full, or the Manager has approved credit.
- Part payments are allowed. Payments are recorded and confirmed in one step, and can never be edited or deleted, only reversed with Manager approval. Debt = total less confirmed payments and refunds.
- Cancellation or refund: the Secretary/Accountant requests with a reason, the Manager approves, then the Secretary/Accountant pays any money back. Never refund more than was paid. A refund creates its own refund note linked to the original receipt.
- Nothing financial is hard-deleted. Cancel with a reason and approval.
- Every create, change, approval and status change goes into an audit log that users cannot edit.

## Database
Design migrations for: staff, customers (name, phone), cutting_jobs, cutting_job_boards, cutting_job_pieces, receipts (number, status, created_by), payments, refunds, settings, audit_log.

A cutting job records: customer, board name, colour, thickness, board length and width, boards supplied by the customer (optional), an optional free-text note of where the boards were bought (for example the affiliate's receipt number), status, quote or receipt number and totals.

## Security
- Enable Row Level Security on every table and storage bucket. Deny by default.
- Enforce roles and business rules in the database or server functions, not only in the interface.
- Recording payments, reversals and refunds must run as atomic database transactions that are safe against double taps and simultaneous users.
- Receipts are private. Shared copies are PDF files, not public links to the database.
- Never put the Supabase service role key in frontend code.
- Validate all input on the server.

## Quality
- TypeScript strict mode, reusable components, clear folder structure
- Loading, empty and error states on every screen
- Automated tests for money, permission and cutting rules
- A README explaining setup, environment variables, backups and deployment
