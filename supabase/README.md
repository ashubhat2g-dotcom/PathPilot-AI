# PathPilot AI · Supabase setup

## 1. Create and configure a project

Create a Supabase project, then enable **Email** under **Authentication → Providers**. Choose whether new accounts must confirm their email. If confirmation is required, PathPilot asks students to verify their email before signing in.

## 2. Create the database tables and security policies

Run [`schema.sql`](./schema.sql) in **Supabase → SQL Editor**. It creates student-owned career, learning, project, and mentor conversation tables, owner-scoped relationships, indexes, and Row Level Security policies. Re-run this script after updates to add new tables and policies safely. The authenticated role receives CRUD access only where `auth.uid() = user_id`; the anonymous role receives no table grants.

## 3. Connect the frontend

Before loading the PathPilot React entry point, provide the Supabase **Project URL** and the **publishable/anon key**:

```html
<script>
  window.__PATHPILOT_SUPABASE__ = {
    url: "https://YOUR_PROJECT_REF.supabase.co",
    anonKey: "YOUR_PUBLIC_PUBLISHABLE_OR_ANON_KEY"
  };
</script>
```

The frontend never needs the service role key, database password, or any private API key. Do not add those values to browser code or source control. The public key is safe to expose only because Auth is required and RLS is enabled.

## 4. Auth and data behavior

PathPilot uses Supabase Auth password signup/sign-in, email confirmation, access-token refresh, and sign-out. It verifies restored sessions with Supabase Auth. Student records are sent with the authenticated access token; RLS provides the final ownership check. The onboarding profile and its skills/career goal save to `student_profiles`, `student_skills`, and `career_goals`. On sign-in, PathPilot retrieves all ten student tables and hydrates the saved student profile. `supabaseClient.ts` also exports authenticated list, insert, upsert, update, and delete helpers for every student table.

When onboarding saves, it reads the tables back from Supabase before confirming success. A table/RLS/schema error is shown to the student rather than silently reporting a successful save.

## 5. Gemini career recommendations

Create a Gemini API key in Google AI Studio and generate a random assessment signing secret (for example, `openssl rand -hex 32`). Store both only as Edge Function secrets:

```sh
supabase secrets set GEMINI_API_KEY=YOUR_GEMINI_API_KEY ASSESSMENT_SIGNING_SECRET=YOUR_RANDOM_64_CHARACTER_SECRET
supabase functions deploy career-recommendations --project-ref YOUR_PROJECT_REF
supabase functions deploy skill-assessment --project-ref YOUR_PROJECT_REF
supabase functions deploy skill-gap-analysis --project-ref YOUR_PROJECT_REF
supabase functions deploy learning-roadmap --project-ref YOUR_PROJECT_REF
supabase functions deploy project-recommendations --project-ref YOUR_PROJECT_REF
supabase functions deploy career-mentor --project-ref YOUR_PROJECT_REF
```

For local function development, copy `functions/.env.example` to `functions/.env` and put both secrets in that ignored local file. The recommendation and assessment functions keep JWT verification enabled and verify the signed-in user. Recommendations read the profile, skills, and active goals through that user's RLS-scoped Supabase client. The assessment function generates a new 7-question set per attempt (5 multiple choice and 2 coding challenges) using the skill, claimed proficiency, saved proficiency, and recent attempts. Its answer key is encrypted in a short-lived server token, so correct answers are never sent before submission. It grades coding responses on the server, calculates a score and proficiency band, identifies weak concepts, and saves the completed attempt to `skill_assessment_results` through the user's RLS-scoped client. The Gemini-backed functions request structured JSON and validate outputs before returning them. The browser only invokes the Supabase functions and never receives a Gemini or signing key.


The skill gap analysis function requires at least one completed assessment, uses the latest result for each skill (including weak concepts), labels unmatched profile skills as not assessed, validates and prioritizes career requirements, calculates assessment-weighted coverage, and saves the result to skill_gap_analysis through the student's RLS-scoped client.


The learning roadmap function reads the signed-in student profile, target career, timeline, weekly hours, latest skill assessments and saved skill gap analyses. It generates and validates a weekly plan, checks each week task budget and free resource hosts, and writes the roadmap and task rows with the student RLS-scoped token. Task completion is saved to roadmap_tasks and completed_tasks; tasks flagged for extra practice and low assessment scores are adaptation signals when generating a new plan.


The project recommendation function requires a saved skill gap analysis for the chosen career and at least one completed assessment. It ranks buildable portfolio projects around the weakest important assessed skills, validates the structured project plans, and stores each idea in recommended_projects. Students can add ideas to their portfolio, mark them complete, and reopen them; completion records are written to completed_tasks. The function uses authenticated, RLS-scoped access and keeps the Gemini key in Edge Function secrets.


The career mentor function verifies the signed-in student, reads that student profile, assessed skills, matching skill gap analysis, active roadmap and portfolio projects through RLS, and sends the context with a bounded conversation history to Gemini. Student and mentor messages are stored in the owner-protected career_mentor_conversations and career_mentor_messages tables. The chat UI loads and resumes saved conversations; Gemini credentials remain in Edge Function secrets.
