-- PathPilot AI schema. Apply this file in the Supabase SQL editor.
-- Every student-owned row is keyed to auth.users and protected by RLS.

create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  education jsonb not null default '{}'::jsonb,
  technical_skills jsonb not null default '[]'::jsonb,
  interests text[] not null default '{}',
  career_goal text,
  unsure_about_career boolean not null default false,
  weekly_hours text,
  target_timeline text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.career_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  target_date date,
  status text not null default 'active' check (status in ('active','completed','paused')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, title)
);

create table if not exists public.student_skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  proficiency text not null default 'Beginner' check (proficiency in ('Beginner','Intermediate','Advanced','Expert')),
  source text not null default 'student' check (source in ('student','assessment','imported')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (user_id, id)
);

create table if not exists public.skill_assessment_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_key text not null,
  score numeric(5,2) check (score between 0 and 100),
  answers jsonb not null default '{}'::jsonb,
  results jsonb not null default '{}'::jsonb,
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table if not exists public.personalized_roadmaps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  career_goal_id uuid,
  title text not null,
  description text,
  duration_weeks integer check (duration_weeks is null or duration_weeks > 0),
  status text not null default 'active' check (status in ('active','completed','paused')),
  roadmap_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  constraint roadmap_goal_owner_fk foreign key (user_id, career_goal_id)
    references public.career_goals(user_id, id) on delete set null (career_goal_id)
);

create table if not exists public.skill_gap_analysis (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  career_goal_id uuid,
  roadmap_id uuid,
  analysis jsonb not null default '{}'::jsonb,
  assessed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint gap_goal_owner_fk foreign key (user_id, career_goal_id)
    references public.career_goals(user_id, id) on delete set null (career_goal_id),
  constraint gap_roadmap_owner_fk foreign key (user_id, roadmap_id)
    references public.personalized_roadmaps(user_id, id) on delete set null (roadmap_id)
);

create table if not exists public.roadmap_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  roadmap_id uuid not null,
  title text not null,
  description text,
  week_number integer check (week_number is null or week_number > 0),
  sort_order integer not null default 0,
  estimated_hours numeric(5,2) check (estimated_hours is null or estimated_hours >= 0),
  status text not null default 'not_started' check (status in ('not_started','in_progress','completed','skipped')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  constraint task_roadmap_owner_fk foreign key (user_id, roadmap_id)
    references public.personalized_roadmaps(user_id, id) on delete cascade
);

create table if not exists public.recommended_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  difficulty text check (difficulty is null or difficulty in ('beginner','intermediate','advanced')),
  skills text[] not null default '{}',
  source text not null default 'pathpilot',
  status text not null default 'recommended' check (status in ('recommended','started','completed','dismissed')),
  project_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table if not exists public.completed_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  roadmap_task_id uuid,
  project_id uuid,
  title text not null,
  completed_at timestamptz not null default now(),
  reflection text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint completed_task_owner_fk foreign key (user_id, roadmap_task_id)
    references public.roadmap_tasks(user_id, id) on delete set null (roadmap_task_id),
  constraint completed_project_owner_fk foreign key (user_id, project_id)
    references public.recommended_projects(user_id, id) on delete set null (project_id),
  constraint completed_task_has_reference check (roadmap_task_id is not null or project_id is not null)
);

create table if not exists public.learning_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  roadmap_id uuid,
  progress_date date not null default current_date,
  minutes_learned integer not null default 0 check (minutes_learned >= 0),
  skills_practiced text[] not null default '{}',
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint progress_roadmap_owner_fk foreign key (user_id, roadmap_id)
    references public.personalized_roadmaps(user_id, id) on delete set null (roadmap_id),
  unique (user_id, id)
);

create table if not exists public.career_mentor_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table if not exists public.career_mentor_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  role text not null check (role in ('student','mentor')),
  content text not null check (length(content) between 1 and 6000),
  created_at timestamptz not null default now(),
  constraint mentor_message_conversation_owner_fk foreign key (user_id, conversation_id)
    references public.career_mentor_conversations(user_id, id) on delete cascade,
  unique (user_id, id)
);

create index if not exists career_goals_user_status_idx on public.career_goals(user_id, status);
create index if not exists student_skills_user_idx on public.student_skills(user_id);
create index if not exists assessment_results_user_date_idx on public.skill_assessment_results(user_id, completed_at desc);
create unique index if not exists assessment_results_user_key_uq on public.skill_assessment_results(user_id, assessment_key);
create index if not exists roadmaps_user_status_idx on public.personalized_roadmaps(user_id, status);
create index if not exists skill_gap_user_date_idx on public.skill_gap_analysis(user_id, assessed_at desc);
create index if not exists roadmap_tasks_user_roadmap_order_idx on public.roadmap_tasks(user_id, roadmap_id, sort_order);
create index if not exists projects_user_status_idx on public.recommended_projects(user_id, status);
create index if not exists completed_tasks_user_date_idx on public.completed_tasks(user_id, completed_at desc);
create index if not exists learning_progress_user_date_idx on public.learning_progress(user_id, progress_date desc);
create index if not exists mentor_conversations_user_updated_idx on public.career_mentor_conversations(user_id, updated_at desc);
create index if not exists mentor_messages_conversation_date_idx on public.career_mentor_messages(user_id, conversation_id, created_at desc);

-- RLS on every student-owned table; the policy scope applies to all CRUD operations.
do $$
declare tbl text;
begin
  foreach tbl in array array[
    'student_profiles','career_goals','student_skills','skill_assessment_results',
    'skill_gap_analysis','personalized_roadmaps','roadmap_tasks',
    'recommended_projects','completed_tasks','learning_progress',
    'career_mentor_conversations','career_mentor_messages'
  ] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('alter table public.%I force row level security', tbl);
    execute format('drop policy if exists student_owns_rows on public.%I', tbl);
    execute format(
      'create policy student_owns_rows on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      tbl
    );
    execute format('revoke all on public.%I from public, anon', tbl);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tbl);
  end loop;
end $$;

grant usage on schema public to authenticated;
