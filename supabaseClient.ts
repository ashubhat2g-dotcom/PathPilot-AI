/** Browser-safe Supabase Auth + PostgREST helpers.
 * Only the project's public anon/publishable key belongs here. Row access is
 * authorized with the signed-in student's access token and enforced by RLS.
 */
export type SupabaseUser = { id: string; email?: string; user_metadata?: Record<string, unknown> };
export type SupabaseSession = { access_token: string; refresh_token: string; expires_at: number; user: SupabaseUser };
export type StudentData = Record<string, Record<string, unknown>[]>;
export type CareerRecommendation = {
  careerTitle: string;
  category: string;
  description: string;
  matchScore: number;
  matchingReasons: string[];
  requiredSkills: string[];
  existingSkills: string[];
  missingSkills: string[];
  practicalNextStep: string;
};
export type CareerRecommendationResponse = { pathwayMode: 'focused'|'exploration'; introduction: string; recommendations: CareerRecommendation[] };
export type AssessmentQuestion = {
  id: string;
  type: 'multiple_choice'|'code_challenge';
  concept: string;
  prompt: string;
  options: { id: string; text: string }[];
  codeContext: string;
  starterCode: string;
};
export type SkillAssessmentSession = { assessmentId: string; skill: string; claimedProficiency: string; gradingToken: string; questions: AssessmentQuestion[] };
export type SkillAssessmentQuestionResult = {
  questionId: string;
  type: 'multiple_choice'|'code_challenge';
  concept: string;
  prompt: string;
  submittedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  score: number;
  maxScore: number;
  explanation: string;
  feedback: string;
};
export type SkillAssessmentResult = {
  assessmentResultId: string;
  skill: string;
  claimedProficiency: string;
  classifiedProficiency: 'beginner'|'intermediate'|'advanced';
  score: number;
  weakConcepts: string[];
  questionResults: SkillAssessmentQuestionResult[];
  completedAt: string;
};
export type SkillGapRequirement = {
  skill: string;
  importance: 'critical'|'high'|'helpful';
  priority: number;
  whyItMatters: string;
  nextStep: string;
  status: 'strong'|'partially_developed'|'missing'|'not_assessed';
  proficiencyLevel: 'beginner'|'intermediate'|'advanced'|'not_assessed';
  assessmentScore: number|null;
  assessmentSkillMatch: string;
  assessmentSkill: string|null;
  assessmentCompletedAt: string|null;
  studentReportedSkillMatch: string;
  weakConcepts: string[];
  evidence: string;
};
export type SkillGapAnalysis = {
  targetCareer: string;
  summary: string;
  coveragePercent: number;
  assessmentCount: number;
  assessmentEvidence: { skill: string; score: number; classifiedProficiency: string; completedAt: string }[];
  requirements: SkillGapRequirement[];
  generatedAt: string;
};
export type SavedSkillGapAnalysis = { id: string; assessedAt: string; analysis: SkillGapAnalysis };
export type RoadmapTask = { id: string; roadmap_id: string; title: string; description: string|null; week_number: number; sort_order: number; estimated_hours: number; status: 'not_started'|'in_progress'|'completed'|'skipped'; metadata: Record<string, unknown> };
export type RoadmapWeek = { week: number; topic: string; objective: string; resources: { title: string; url: string }[]; exercise: string; miniProject: string; milestone: string; tasks: { title: string; description: string; estimatedHours: number; type: 'learn'|'practice'|'project'|'review' }[] };
export type SavedRoadmap = { id: string; title: string; description: string; duration_weeks: number; status: string; roadmap_data: { targetCareer: string; weeklyHours: number; weeks: RoadmapWeek[] }; tasks: RoadmapTask[]; created_at: string };
export type ProjectRecommendation = { title:string; difficulty:'beginner'|'intermediate'|'advanced'; skillsCovered:string[]; problemStatement:string; technologiesRequired:string[]; developmentPlan:string[]; expectedOutcome:string; portfolioValue:string; priority:number; focusSkills:string[] };
export type SavedRecommendedProject = { id:string; title:string; description:string|null; difficulty:string|null; skills:string[]; status:'recommended'|'started'|'completed'|'dismissed'; project_data:ProjectRecommendation; created_at:string };
export type MentorConversation = {id:string;title:string;created_at:string;updated_at:string};
export type MentorMessage = {id:string;conversation_id:string;role:'student'|'mentor';content:string;created_at:string};
export type MentorHistory = {conversations:MentorConversation[];messages:MentorMessage[]};
export type MentorReply = {conversationId:string;conversation:MentorConversation;studentMessage:MentorMessage;mentorMessage:MentorMessage};

type Config = { url?: string; anonKey?: string };
type RuntimeWindow = Window & {
  PATHPILOT_SUPABASE_URL?: string;
  PATHPILOT_SUPABASE_ANON_KEY?: string;
  __PATHPILOT_SUPABASE__?: { url?: string; anonKey?: string };
};

const SESSION_KEY = 'pathpilot-supabase-session';
const TABLES = ['student_profiles', 'career_goals', 'student_skills', 'skill_assessment_results', 'skill_gap_analysis', 'personalized_roadmaps', 'roadmap_tasks', 'recommended_projects', 'completed_tasks', 'learning_progress'] as const;
export type StudentTable = typeof TABLES[number] | 'career_mentor_conversations' | 'career_mentor_messages';
let refreshInFlight: Promise<SupabaseSession> | null = null;

export function getSupabaseConfig(): Config {
  if (typeof window === 'undefined') return {};
  const w = window as RuntimeWindow;
  return {
    url: (w.__PATHPILOT_SUPABASE__?.url || w.PATHPILOT_SUPABASE_URL || '').replace(/\/$/, ''),
    anonKey: w.__PATHPILOT_SUPABASE__?.anonKey || w.PATHPILOT_SUPABASE_ANON_KEY || '',
  };
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getSupabaseConfig();
  return Boolean(url && anonKey);
}

function readSession(): SupabaseSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SupabaseSession;
    return parsed?.access_token && parsed?.refresh_token && parsed?.user?.id ? parsed : null;
  } catch { return null; }
}

function writeSession(raw: Record<string, unknown>): SupabaseSession {
  const expiresIn = Number(raw.expires_in || 3600);
  const session = {
    access_token: String(raw.access_token || ''),
    refresh_token: String(raw.refresh_token || ''),
    expires_at: Number(raw.expires_at || Math.floor(Date.now() / 1000) + expiresIn),
    user: raw.user as SupabaseUser,
  };
  if (!session.access_token || !session.refresh_token || !session.user?.id) throw new Error('Supabase returned an incomplete session. Please try again.');
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

async function request(path: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) throw new Error('Supabase is not configured. Add the project URL and public anon key.');
  const headers = new Headers(init.headers);
  headers.set('apikey', anonKey);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  else if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${anonKey}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${url}${path}`, { ...init, headers });
  return response;
}

async function responseData<T>(response: Response): Promise<T> {
  const body = await response.text();
  const parsed = body ? JSON.parse(body) : null;
  if (!response.ok) {
    const message = parsed?.msg || parsed?.message || parsed?.error_description || parsed?.error || `Supabase request failed (${response.status}).`;
    throw new Error(String(message));
  }
  return parsed as T;
}

async function refreshSession(session: SupabaseSession): Promise<SupabaseSession> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const response = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token }) });
      return writeSession(await responseData<Record<string, unknown>>(response));
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

async function authenticatedRequest(path: string, init: RequestInit, session: SupabaseSession): Promise<Response> {
  const stored = readSession();
  let active = stored?.user.id === session.user.id ? stored : session;
  if (active.expires_at <= Math.floor(Date.now() / 1000) + 45) active = await refreshSession(active);
  const response = await request(path, init, active.access_token);
  if (response.status === 401) {
    localStorage.removeItem(SESSION_KEY);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('pathpilot-session-expired'));
    throw new Error('Your session expired. Please sign in again.');
  }
  return response;
}

export async function signIn(email: string, password: string): Promise<SupabaseSession> {
  const response = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
  return writeSession(await responseData<Record<string, unknown>>(response));
}

export async function signUp(email: string, password: string, fullName: string): Promise<{ session: SupabaseSession | null; confirmationRequired: boolean }> {
  const redirectTo = typeof window === 'undefined' ? '' : `?redirect_to=${encodeURIComponent(window.location.origin)}`;
  const response = await request(`/auth/v1/signup${redirectTo}`, { method: 'POST', body: JSON.stringify({ email, password, data: { full_name: fullName } }) });
  const result = await responseData<Record<string, unknown>>(response);
  if (result.access_token && result.refresh_token) return { session: writeSession(result), confirmationRequired: false };
  return { session: null, confirmationRequired: true };
}

export async function resendSignUpConfirmation(email: string): Promise<void> {
  const redirectTo = typeof window === 'undefined' ? '' : `?redirect_to=${encodeURIComponent(window.location.origin)}`;
  const response = await request(`/auth/v1/resend${redirectTo}`, { method: 'POST', body: JSON.stringify({ type: 'signup', email }) });
  await responseData<unknown>(response);
}

export async function signOut(session: SupabaseSession | null): Promise<void> {
  try { if (session?.access_token) await request('/auth/v1/logout', { method: 'POST' }, session.access_token); }
  finally { localStorage.removeItem(SESSION_KEY); }
}

export async function restoreSession(): Promise<SupabaseSession | null> {
  let session = readSession();
  if (!session) return null;
  if (session.expires_at > Math.floor(Date.now() / 1000) + 45) return session;
  try { return await refreshSession(session); }
  catch { localStorage.removeItem(SESSION_KEY); return null; }
}

export async function verifySession(session: SupabaseSession): Promise<SupabaseUser> {
  const response = await request('/auth/v1/user', { method: 'GET' }, session.access_token);
  return responseData<SupabaseUser>(response);
}

export async function listOwnedRows<T extends Record<string, unknown> = Record<string, unknown>>(table: StudentTable, session: SupabaseSession): Promise<T[]> {
  const response = await authenticatedRequest(`/rest/v1/${table}?select=*`, { method: 'GET' }, session);
  return responseData<T[]>(response);
}

export async function insertOwnedRow<T extends Record<string, unknown> = Record<string, unknown>>(table: StudentTable, data: Record<string, unknown>, session: SupabaseSession): Promise<T> {
  const response = await authenticatedRequest(`/rest/v1/${table}?select=*`, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...data, user_id: session.user.id }) }, session);
  const rows = await responseData<T[]>(response);
  if (!rows?.[0]) throw new Error('Supabase saved no row. Check the table schema and permissions.');
  return rows[0];
}

export async function upsertOwnedRow<T extends Record<string, unknown> = Record<string, unknown>>(table: StudentTable, data: Record<string, unknown>, session: SupabaseSession, conflict = 'user_id'): Promise<T | null> {
  const response = await authenticatedRequest(`/rest/v1/${table}?on_conflict=${encodeURIComponent(conflict)}&select=*`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ ...data, user_id: session.user.id }) }, session);
  const rows = await responseData<T[]>(response);
  return rows?.[0] || null;
}

export async function updateOwnedRow(table: StudentTable, id: string, data: Record<string, unknown>, session: SupabaseSession): Promise<void> {
  const response = await authenticatedRequest(`/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(data) }, session);
  await responseData<unknown>(response);
}

export async function deleteOwnedRow(table: StudentTable, id: string, session: SupabaseSession): Promise<void> {
  const response = await authenticatedRequest(`/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }, session);
  await responseData<unknown>(response);
}

export async function loadStudentData(session: SupabaseSession): Promise<StudentData> {
  const rows = await Promise.all(TABLES.map(table => listOwnedRows(table, session)));
  return Object.fromEntries(TABLES.map((table, index) => [table, rows[index]])) as StudentData;
}

export async function getCareerRecommendations(session: SupabaseSession): Promise<CareerRecommendationResponse> {
  const response = await authenticatedRequest('/functions/v1/career-recommendations', {
    method: 'POST',
    body: JSON.stringify({}),
  }, session);
  return responseData<CareerRecommendationResponse>(response);
}

export async function generateSkillAssessment(skill: string, claimedProficiency: string, session: SupabaseSession): Promise<SkillAssessmentSession> {
  const response = await authenticatedRequest('/functions/v1/skill-assessment', {
    method: 'POST', body: JSON.stringify({ action: 'generate', skill, claimedProficiency }),
  }, session);
  return responseData<SkillAssessmentSession>(response);
}

export async function submitSkillAssessment(gradingToken: string, answers: { questionId: string; answer: string }[], session: SupabaseSession): Promise<SkillAssessmentResult> {
  const response = await authenticatedRequest('/functions/v1/skill-assessment', {
    method: 'POST', body: JSON.stringify({ action: 'grade', gradingToken, answers }),
  }, session);
  return responseData<SkillAssessmentResult>(response);
}

export async function generateSkillGapAnalysis(career: string, session: SupabaseSession): Promise<SavedSkillGapAnalysis> {
  const response = await authenticatedRequest('/functions/v1/skill-gap-analysis', {
    method: 'POST', body: JSON.stringify({ career }),
  }, session);
  return responseData<SavedSkillGapAnalysis>(response);
}

export async function generateLearningRoadmap(session: SupabaseSession, career: string): Promise<SavedRoadmap> {
  const response = await authenticatedRequest('/functions/v1/learning-roadmap', { method: 'POST', body: JSON.stringify({ career }) }, session);
  return responseData<SavedRoadmap>(response);
}

export async function generateProjectRecommendations(session: SupabaseSession, career: string): Promise<{introduction:string;projects:SavedRecommendedProject[]}> {
  const response = await authenticatedRequest('/functions/v1/project-recommendations', { method: 'POST', body: JSON.stringify({ career }) }, session);
  return responseData<{introduction:string;projects:SavedRecommendedProject[]}>(response);
}

export async function loadCareerMentorHistory(session: SupabaseSession): Promise<MentorHistory> {
  const response=await authenticatedRequest('/rest/v1/career_mentor_conversations?select=id,title,created_at,updated_at&order=updated_at.desc&limit=30',{method:'GET'},session);
  return {conversations:await responseData<MentorConversation[]>(response),messages:[]};
}

export async function loadCareerMentorMessages(conversationId:string,session:SupabaseSession):Promise<MentorMessage[]> {
  const response=await authenticatedRequest(`/rest/v1/career_mentor_messages?select=id,conversation_id,role,content,created_at&conversation_id=eq.${encodeURIComponent(conversationId)}&order=created_at.asc&limit=100`,{method:'GET'},session);
  return responseData<MentorMessage[]>(response);
}

export async function sendCareerMentorMessage(conversationId: string|null, message: string, session: SupabaseSession): Promise<MentorReply> {
  const response=await authenticatedRequest('/functions/v1/career-mentor',{method:'POST',body:JSON.stringify({conversationId,message})},session);
  return responseData<MentorReply>(response);
}

export async function saveStudentProfile(profile: {
  education: Record<string, string>;
  skills: { name: string; level: string }[];
  interests: string[];
  careerGoal: string;
  unsure: boolean;
  hoursPerWeek: string;
  timeline: string;
}, session: SupabaseSession): Promise<void> {
  const name = String(session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'Student');
  const profileRow = {
    full_name: name,
    education: profile.education,
    technical_skills: profile.skills.map(skill => ({ name: skill.name, proficiency: skill.level })),
    interests: profile.interests,
    career_goal: profile.careerGoal || null,
    unsure_about_career: profile.unsure,
    weekly_hours: profile.hoursPerWeek,
    target_timeline: profile.timeline,
    updated_at: new Date().toISOString(),
  };
  await upsertOwnedRow('student_profiles', profileRow, session);
  for (const skill of profile.skills) {
    await upsertOwnedRow('student_skills', { name: skill.name, proficiency: skill.level, source: 'student', updated_at: new Date().toISOString() }, session, 'user_id,name');
  }
  const wanted = new Set(profile.skills.map(skill => skill.name.toLocaleLowerCase()));
  const savedSkills = await listOwnedRows('student_skills', session);
  for (const skill of savedSkills) {
    if (typeof skill.id === 'string' && !wanted.has(String(skill.name || '').toLocaleLowerCase())) {
      await deleteOwnedRow('student_skills', skill.id, session);
    }
  }
  const onboardingGoals = await listOwnedRows('career_goals', session);
  if (profile.careerGoal && !profile.unsure) {
    await upsertOwnedRow('career_goals', { title: profile.careerGoal, description: 'Selected during student onboarding.', metadata: { source: 'onboarding' }, updated_at: new Date().toISOString() }, session, 'user_id,title');
  }
  for (const goal of onboardingGoals) {
    const metadata = goal.metadata && typeof goal.metadata === 'object' ? goal.metadata as Record<string, unknown> : {};
    const isOldOnboardingGoal = metadata.source === 'onboarding' && (profile.unsure || goal.title !== profile.careerGoal);
    if (isOldOnboardingGoal && typeof goal.id === 'string') await deleteOwnedRow('career_goals', goal.id, session);
  }
}

export function clearStoredSession(): void { localStorage.removeItem(SESSION_KEY); }
