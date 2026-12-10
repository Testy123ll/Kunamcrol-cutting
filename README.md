# KUNAMCROL MULTIBIZ ENTERPRISES — Cutting System

Staff-only board cutting management system for **KUNAMCROL MULTIBIZ ENTERPRISES**.
Completely separate from any other system: own repository, own Supabase project, own staff logins, and own database.

## Setup
1. Create a **new** Supabase project (do not reuse any other project).
2. Run the SQL migrations in `supabase/migrations/` in order (`0001` through `0004`).
3. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Install dependencies and start dev server:
   ```bash
   npm install
   npm run dev
   ```

## Scripts
- `npm run dev` — start Vite development server
- `npm run build` — TypeScript strict check + production Vite build
- `npm run lint` — ESLint check
- `npm test` — run Vitest automated suite (cutting planner, money rules, permissions)

## Backups & Deployment
- Enable daily automated PostgreSQL backups in the Supabase dashboard.
- Never put the Supabase `service_role` key in frontend code or `.env` for Vite.
- Deploy `dist/` to Vercel, Netlify, or Cloudflare Pages with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configured.
