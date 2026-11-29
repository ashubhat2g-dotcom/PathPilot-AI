import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const careerSchema = {
  type: 'object',
  properties: {
    pathwayMode: { type: 'string', enum: ['focused', 'exploration'] },
    introduction: { type: 'string' },
    recommendations: {
      type: 'array', minItems: 3, maxItems: 3,
      items: {
        type: 'object',
        properties: {
          careerTitle: { type: 'string' },
          category: { type: 'string' },
          description: { type: 'string' },
          matchScore: { type: 'integer', minimum: 1, maximum: 100 },
          matchingReasons: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'string' } },
          requiredSkills: { type: 'array', minItems: 3, maxItems: 8, items: { type: 'string' } },
          existingSkills: { type: 'array', maxItems: 8, items: { type: 'string' } },
          missingSkills: { type: 'array', maxItems: 8, items: { type: 'string' } },
          practicalNextStep: { type: 'string' },
        },
        required: ['careerTitle', 'category', 'description', 'matchScore', 'matchingReasons', 'requiredSkills', 'existingSkills', 'missingSkills', 'practicalNextStep'],
        propertyOrdering: ['careerTitle', 'category', 'description', 'matchScore', 'matchingReasons', 'requiredSkills', 'existingSkills', 'missingSkills', 'practicalNextStep'],
        additionalProperties: false,
      },
    },
  },
  required: ['pathwayMode', 'introduction', 'recommendations'],
  propertyOrdering: ['pathwayMode', 'introduction', 'recommendations'],
  additionalProperties: false,
};

type Career = {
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
const careerKeys = ['careerTitle','category','description','matchScore','matchingReasons','requiredSkills','existingSkills','missingSkills','practicalNextStep'];
const resultKeys = ['pathwayMode','introduction','recommendations'];
function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, i) => key === [...keys].sort()[i]);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function getPublishableKey(): string | null {
  const legacy = Deno.env.get('SUPABASE_ANON_KEY');
  if (legacy) return legacy;
  const single = Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (single) return single;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}') as Record<string, string>;
    return keys.default || Object.values(keys)[0] || null;
  } catch { return null; }
}

function validCareer(value: unknown): value is Career {
  if (!value || typeof value !== 'object') return false;
  const c = value as Record<string, unknown>;
  if (!exactKeys(c, careerKeys)) return false;
  const strings = ['careerTitle', 'category', 'description', 'practicalNextStep'];
  const lists = ['matchingReasons', 'requiredSkills', 'existingSkills', 'missingSkills'];
  return strings.every(k => typeof c[k] === 'string' && (c[k] as string).trim().length > 0)
    && Number.isInteger(c.matchScore) && Number(c.matchScore) >= 1 && Number(c.matchScore) <= 100
    && lists.every(k => Array.isArray(c[k]) && (c[k] as unknown[]).every(x => typeof x === 'string' && x.trim().length > 0))
    && (c.matchingReasons as string[]).length >= 2 && (c.matchingReasons as string[]).length <= 5
    && (c.requiredSkills as string[]).length >= 3 && (c.requiredSkills as string[]).length <= 8
    && (c.existingSkills as string[]).length <= 8 && (c.missingSkills as string[]).length <= 8
    && new Set((c.requiredSkills as string[]).map(x => x.toLocaleLowerCase())).size === (c.requiredSkills as string[]).length;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  try {
    const authorization = req.headers.get('Authorization');
    if (!authorization?.startsWith('Bearer ')) return json({ error: 'Sign in to request career recommendations.' }, 401);
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseKey = getPublishableKey();
    const geminiKey = Deno.env.get('GEMINI_API_KEY');
    if (!supabaseUrl || !supabaseKey) return json({ error: 'Supabase function credentials are not configured.' }, 500);
    if (!geminiKey) return json({ error: 'Gemini is not configured. Add GEMINI_API_KEY to Supabase function secrets.' }, 503);

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: userResult, error: authError } = await supabase.auth.getUser();
    if (authError || !userResult.user) return json({ error: 'Your session is invalid or expired. Please sign in again.' }, 401);
    const userId = userResult.user.id;

    const [profileResult, skillsResult, goalsResult] = await Promise.all([
      supabase.from('student_profiles').select('full_name, education, technical_skills, interests, career_goal, unsure_about_career, weekly_hours, target_timeline').eq('user_id', userId).maybeSingle(),
      supabase.from('student_skills').select('name, proficiency').eq('user_id', userId),
      supabase.from('career_goals').select('title, description, status').eq('user_id', userId).eq('status', 'active'),
    ]);
    if (profileResult.error || skillsResult.error || goalsResult.error) {
      return json({ error: 'Could not load your saved student profile. Make sure the PathPilot schema is applied.', details: profileResult.error?.message || skillsResult.error?.message || goalsResult.error?.message }, 500);
    }
    const profile = profileResult.data;
    if (!profile) return json({ error: 'Complete your student onboarding before requesting recommendations.' }, 400);

    const normalizedProfile = {
      education: profile.education || {},
      technicalSkills: Array.isArray(profile.technical_skills) && profile.technical_skills.length
        ? profile.technical_skills
        : (skillsResult.data || []).map((s: { name: string; proficiency: string }) => ({ name: s.name, proficiency: s.proficiency })),
      interests: Array.isArray(profile.interests) ? profile.interests : [],
      careerAspiration: profile.unsure_about_career ? 'Student is unsure and wants to explore several suitable paths.' : (profile.career_goal || ''),
      otherActiveCareerGoals: (goalsResult.data || []).map((g: { title: string; description: string | null }) => ({ title: g.title, description: g.description })),
      availableLearningHoursPerWeek: profile.weekly_hours || 'Not specified',
      targetTimeline: profile.target_timeline || 'Not specified',
    };
    const unsure = Boolean(profile.unsure_about_career) || !profile.career_goal?.trim();
    const systemPrompt = `You are PathPilot AI, a careful technology career advisor for college students. Recommend exactly three suitable technology career paths from the student's saved profile. Base every match on educational background, skills and stated proficiency, interests, stated career aspiration, and available weekly learning time/timeline. Be encouraging without overstating certainty. Never infer protected characteristics. Keep practical next steps beginner-friendly and concrete. For a student who is unsure, recommend three distinct possible technology paths from different areas, label the mode as "exploration", and help them explore rather than implying they already chose a direction. For a student with an aspiration, use mode "focused"; include the goal and adjacent realistic paths, but still rank the three strongest fits. Required skills are core skills for the path; existingSkills must be drawn from the student's profile; missingSkills must be required skills not represented in their existing skills (case-insensitive). Return only the requested JSON schema.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 40_000);
    let geminiResponse: Response;
    try {
      geminiResponse = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ unsureAboutCareer: unsure, studentProfile: normalizedProfile }) }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: careerSchema, maxOutputTokens: 3500 },
        }),
      });
    } finally { clearTimeout(timeout); }
    if (!geminiResponse.ok) {
      const detail = await geminiResponse.text();
      console.error('Gemini request failed', geminiResponse.status, detail.slice(0, 500));
      return json({ error: 'Gemini could not generate recommendations right now. Please try again.' }, 502);
    }
    const modelPayload = await geminiResponse.json();
    const text = modelPayload?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('').trim();
    if (!text) return json({ error: 'Gemini returned an empty recommendation. Please try again.' }, 502);
    let result: unknown;
    try { result = JSON.parse(text); } catch { return json({ error: 'Gemini returned an unreadable response. Please try again.' }, 502); }
    if (!result || typeof result !== 'object') return json({ error: 'Gemini returned an invalid response.' }, 502);
    const output = result as Record<string, unknown>;
    if (!exactKeys(output, resultKeys) || !Array.isArray(output.recommendations) || output.recommendations.length !== 3 || !output.recommendations.every(validCareer)
      || typeof output.introduction !== 'string' || output.introduction.trim().length === 0
      || output.pathwayMode !== (unsure ? 'exploration' : 'focused')) {
      return json({ error: 'Gemini returned recommendations that did not pass validation. Please try again.' }, 502);
    }
    const recommendations = output.recommendations as Career[];
    const distinctTitles = new Set(recommendations.map(c => c.careerTitle.trim().toLocaleLowerCase()));
    const distinctAreas = new Set(recommendations.map(c => c.category.trim().toLocaleLowerCase()));
    if (distinctTitles.size !== 3 || (unsure && distinctAreas.size < 2)) {
      return json({ error: 'Gemini returned duplicate or overly similar paths. Please try again.' }, 502);
    }
    const allowedSkills = new Set((normalizedProfile.technicalSkills as { name?: string }[]).map(s => String(s.name || '').trim().toLocaleLowerCase()));
    for (const career of recommendations) {
      if (career.existingSkills.some(s => !allowedSkills.has(s.toLocaleLowerCase()))) {
        return json({ error: 'Gemini returned skills that were not in your profile. Please try again.' }, 502);
      }
      const required = new Set(career.requiredSkills.map(s => s.toLocaleLowerCase()));
      if (career.missingSkills.some(s => !required.has(s.toLocaleLowerCase()) || allowedSkills.has(s.toLocaleLowerCase()))) {
        return json({ error: 'Gemini returned an inconsistent skill-gap analysis. Please try again.' }, 502);
      }
    }
    return json({ pathwayMode: unsure ? 'exploration' : 'focused', introduction: output.introduction, recommendations });
  } catch (error) {
    console.error('Career recommendation error', error);
    return json({ error: error instanceof DOMException && error.name === 'AbortError' ? 'Career recommendations timed out. Please try again.' : 'Career recommendations are temporarily unavailable.' }, 500);
  }
});
