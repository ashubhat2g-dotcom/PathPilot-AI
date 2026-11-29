# PathPilot AI

PathPilot AI is a React application for student career discovery, assessed skill gaps, adaptive learning plans, portfolio projects, progress tracking, and personalized career mentoring.

## Run locally

1. Install Node.js 20.19+ or 22.12+.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and set the Supabase project URL and **public anon/publishable key**.
4. Run `npm run dev` and open the URL printed by Vite.

The Supabase values are public browser configuration. Never place a Supabase service-role key, Gemini key, database password, or signing secret in `.env.local` or frontend code.

## Supabase and AI setup

Apply [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL editor, then set up authentication, function secrets, and deploy the Edge Functions using [`supabase/README.md`](supabase/README.md). The Gemini API key and assessment signing secret belong in Supabase Edge Function secrets only.

## Build checks

- `npm run typecheck` checks the TypeScript application code.
- `npm run build` runs the type check and produces the production site in `dist/`.

## Demo screen recording: https://drive.google.com/file/d/1MnX_hYrzrMRI14AitG0cD5pBZnpE4rwd/view?usp=drive_link
