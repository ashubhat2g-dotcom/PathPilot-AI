import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
};
const GAP_SCHEMA={
  type:'object',
  properties:{
    summary:{type:'string'},
    requiredSkills:{
      type:'array',minItems:6,maxItems:10,
      items:{
        type:'object',
        properties:{
          skill:{type:'string'},
          importance:{type:'string',enum:['critical','high','helpful']},
          priority:{type:'integer',minimum:1,maximum:10},
          whyItMatters:{type:'string'},
          assessmentSkillMatch:{type:'string'},
          studentReportedSkillMatch:{type:'string'},
          nextStep:{type:'string'},
        },
        required:['skill','importance','priority','whyItMatters','assessmentSkillMatch','studentReportedSkillMatch','nextStep'],
        propertyOrdering:['skill','importance','priority','whyItMatters','assessmentSkillMatch','studentReportedSkillMatch','nextStep'],
        additionalProperties:false,
      },
    },
  },
  required:['summary','requiredSkills'],propertyOrdering:['summary','requiredSkills'],additionalProperties:false,
};
type Requirement={skill:string;importance:'critical'|'high'|'helpful';priority:number;whyItMatters:string;assessmentSkillMatch:string;studentReportedSkillMatch:string;nextStep:string};
type AssessmentEvidence={skill:string;score:number;classifiedProficiency:string;weakConcepts:string[];completedAt:string};
function json(data:unknown,status=200):Response{return new Response(JSON.stringify(data),{status,headers:{...corsHeaders,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}})}
function exactKeys(value:Record<string,unknown>,expected:string[]):boolean{const a=Object.keys(value).sort(),b=[...expected].sort();return a.length===b.length&&a.every((k,i)=>k===b[i])}
function getPublishableKey():string|null{
  const old=Deno.env.get('SUPABASE_ANON_KEY');if(old)return old;
  const single=Deno.env.get('SUPABASE_PUBLISHABLE_KEY');if(single)return single;
  try{const keys=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}') as Record<string,string>;return keys.default||Object.values(keys)[0]||null}catch{return null}
}
async function geminiJson(apiKey:string,system:string,input:unknown):Promise<{summary:unknown;requiredSkills:unknown}>{
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),45_000);
  try{
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',{
      method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},signal:controller.signal,
      body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:[{role:'user',parts:[{text:JSON.stringify(input)}]}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:GAP_SCHEMA,maxOutputTokens:3500}}),
    });
    if(!response.ok){console.error('Skill gap Gemini request failed',response.status,(await response.text()).slice(0,300));throw new Error('Gemini could not prepare your skill gap analysis. Please try again.')}
    const body=await response.json();const text=body?.candidates?.[0]?.content?.parts?.map((p:{text?:string})=>p.text||'').join('').trim();
    if(!text)throw new Error('Gemini returned an empty skill gap analysis. Please try again.');
    return JSON.parse(text);
  }finally{clearTimeout(timer)}
}
function canonicalMatch(requested:string,allowed:string[]):string|null{
  const match=allowed.find(value=>value.toLocaleLowerCase()===requested.trim().toLocaleLowerCase());
  return match||null;
}

Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeaders});
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  try{
    const authorization=req.headers.get('Authorization');
    if(!authorization?.startsWith('Bearer '))return json({error:'Sign in to analyze your skill gaps.'},401);
    const url=Deno.env.get('SUPABASE_URL');const publishableKey=getPublishableKey();const geminiKey=Deno.env.get('GEMINI_API_KEY');
    if(!url||!publishableKey)return json({error:'Supabase function credentials are not configured.'},500);
    if(!geminiKey)return json({error:'Gemini is not configured on this project.'},503);
    const supabase=createClient(url,publishableKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data:authData,error:authError}=await supabase.auth.getUser();
    if(authError||!authData.user)return json({error:'Your session is invalid or expired. Please sign in again.'},401);
    const userId=authData.user.id;
    const raw=await req.text();if(raw.length>12_000)return json({error:'Analysis request is too large.'},413);
    let body:Record<string,unknown>|null;try{body=JSON.parse(raw) as Record<string,unknown>}catch{body=null}
    if(!body||typeof body.career!=='string'||body.career.trim().length<2||body.career.trim().length>100)return json({error:'Choose a target career to analyze.'},400);
    const career=body.career.trim();

    const [profileResult,skillsResult,assessmentsResult,goalResult]=await Promise.all([
      supabase.from('student_profiles').select('education, technical_skills, interests, career_goal, unsure_about_career, weekly_hours, target_timeline').eq('user_id',userId).maybeSingle(),
      supabase.from('student_skills').select('name, proficiency').eq('user_id',userId),
      supabase.from('skill_assessment_results').select('results, completed_at').eq('user_id',userId).order('completed_at',{ascending:false}).limit(100),
      supabase.from('career_goals').select('id,title').eq('user_id',userId).eq('title',career).maybeSingle(),
    ]);
    const dbError=profileResult.error||skillsResult.error||assessmentsResult.error||goalResult.error;
    if(dbError)return json({error:'Could not load your profile and assessment evidence. Check the PathPilot schema and try again.'},500);
    if(!profileResult.data)return json({error:'Complete student onboarding before analyzing skill gaps.'},400);

    const profile=profileResult.data;
    const reported=new Map<string,string>();
    const profileSkills=Array.isArray(profile.technical_skills)?profile.technical_skills as {name?:string;proficiency?:string;level?:string}[]:[];
    for(const entry of profileSkills)if(entry.name)reported.set(entry.name.toLocaleLowerCase(),entry.name);
    for(const entry of (skillsResult.data||[]) as {name:string;proficiency:string}[])if(entry.name&&!reported.has(entry.name.toLocaleLowerCase()))reported.set(entry.name.toLocaleLowerCase(),entry.name);
    const reportedSkills=[...reported.values()];

    const latest=new Map<string,AssessmentEvidence>();
    for(const row of (assessmentsResult.data||[]) as {results:unknown;completed_at:string}[]){
      const result=row.results&&typeof row.results==='object'?row.results as Record<string,unknown>:{};
      const skill=typeof result.skill==='string'?result.skill.trim():'';
      const score=typeof result.score==='number'?result.score:Number.NaN;
      if(!skill||!Number.isFinite(score)||score<0||score>100||latest.has(skill.toLocaleLowerCase()))continue;
      const weakConcepts=Array.isArray(result.weakConcepts)?result.weakConcepts.filter((x):x is string=>typeof x==='string').slice(0,12):[];
      latest.set(skill.toLocaleLowerCase(),{skill,score,classifiedProficiency:String(result.classifiedProficiency||''),weakConcepts,completedAt:row.completed_at||String(result.completedAt||'')});
    }
    const evidence=[...latest.values()];
    if(evidence.length===0)return json({error:'Take at least one skill assessment first. Your gap analysis is grounded in assessed results, not self-reported levels alone.'},400);

    const system=`You are PathPilot AI, a practical technology career skill-gap analyst. For the student's selected target career, identify 6–10 genuinely required skills and prioritize the most important skills first. Consider the role, education, interests, career goals, available learning time, and target timeline. Use the student's completed assessment evidence to map an assessmentSkillMatch only when an assessed skill is a direct fit; this field must be exactly the spelling of one supplied assessed skill, or the exact string "None". Likewise studentReportedSkillMatch must be exactly one supplied self-reported skill, or "None". Never interpret a self-reported skill as proven proficiency. Prioritize foundational skills with high role relevance and any weak concepts surfaced by actual assessments. Give a career-specific reason for each skill, plus a realistic practical first learning step that fits the student's weekly hours and timeline. Priority 1 is the first skill to learn; priorities must be unique consecutive integers. Keep the list realistic for an entry-level technology role. Return only JSON matching the schema.`;
    const response=await geminiJson(geminiKey,system,{
      targetCareer:career,
      education:profile.education||{},
      interests:Array.isArray(profile.interests)?profile.interests:[],
      statedCareerGoal:profile.unsure_about_career?'Student is exploring career directions.':profile.career_goal||'',
      availableHoursPerWeek:profile.weekly_hours||'Not specified',
      targetTimeline:profile.target_timeline||'Not specified',
      selfReportedSkills:reportedSkills,
      assessedSkills:evidence.map(e=>({skill:e.skill,score:e.score,classifiedProficiency:e.classifiedProficiency,weakConcepts:e.weakConcepts,completedAt:e.completedAt})),
    });
    if(!response||typeof response.summary!=='string'||!response.summary.trim()||!Array.isArray(response.requiredSkills)||response.requiredSkills.length<6||response.requiredSkills.length>10)return json({error:'The generated skill gap analysis did not pass validation. Please try again.'},502);
    const rawRequirements:Requirement[]=[];
    const allowedLevels=['critical','high','helpful'];
    const priorities=new Set<number>();const skillNames=new Set<string>();
    for(const rawRequirement of response.requiredSkills){
      if(!rawRequirement||typeof rawRequirement!=='object')return json({error:'The generated skill gap analysis was malformed. Please try again.'},502);
      const item=rawRequirement as Record<string,unknown>;
      if(!exactKeys(item,['skill','importance','priority','whyItMatters','assessmentSkillMatch','studentReportedSkillMatch','nextStep'])
        ||typeof item.skill!=='string'||!item.skill.trim()||!allowedLevels.includes(String(item.importance))
        ||!Number.isInteger(item.priority)||Number(item.priority)<1||Number(item.priority)>response.requiredSkills.length
        ||typeof item.whyItMatters!=='string'||!item.whyItMatters.trim()||typeof item.assessmentSkillMatch!=='string'
        ||typeof item.studentReportedSkillMatch!=='string'||typeof item.nextStep!=='string'||!item.nextStep.trim())return json({error:'The generated skill gap analysis was malformed. Please try again.'},502);
      const skillKey=item.skill.trim().toLocaleLowerCase();if(skillNames.has(skillKey)||priorities.has(Number(item.priority)))return json({error:'The generated analysis repeated a skill or priority. Please try again.'},502);
      skillNames.add(skillKey);priorities.add(Number(item.priority));
      const assessmentMatch=item.assessmentSkillMatch==='None'?(canonicalMatch(item.skill,evidence.map(e=>e.skill))||'None'):canonicalMatch(item.assessmentSkillMatch,evidence.map(e=>e.skill));
      const reportMatch=item.studentReportedSkillMatch==='None'?(canonicalMatch(item.skill,reportedSkills)||'None'):canonicalMatch(item.studentReportedSkillMatch,reportedSkills);
      if(assessmentMatch===null||reportMatch===null)return json({error:'The generated analysis referred to a skill that was not in your profile. Please try again.'},502);
      rawRequirements.push({...item,skill:item.skill.trim(),importance:item.importance as Requirement['importance'],priority:Number(item.priority),whyItMatters:item.whyItMatters.trim(),assessmentSkillMatch:assessmentMatch,studentReportedSkillMatch:reportMatch,nextStep:item.nextStep.trim()});
    }
    if(priorities.size!==rawRequirements.length)return json({error:'The skill priorities did not pass validation.'},502);
    rawRequirements.sort((a,b)=>a.priority-b.priority);
    if(rawRequirements.some((r,index)=>r.priority!==index+1))return json({error:'The generated skill priorities were not sequential. Please try again.'},502);
    const requirements=rawRequirements.map((r)=>{
      const assessed=r.assessmentSkillMatch==='None'?undefined:latest.get(r.assessmentSkillMatch.toLocaleLowerCase());
      const status:'strong'|'partially_developed'|'missing'|'not_assessed'=assessed?(assessed.score>=80?'strong':assessed.score>=50?'partially_developed':'missing'):r.studentReportedSkillMatch!=='None'?'not_assessed':'missing';
      const proficiencyLevel=assessed?(assessed.score>=80?'advanced':assessed.score>=50?'intermediate':'beginner'):'not_assessed';
      return {...r,status,proficiencyLevel,assessmentScore:assessed?assessed.score:null,assessmentSkill:assessed?.skill||null,assessmentCompletedAt:assessed?.completedAt||null,weakConcepts:assessed?.weakConcepts||[],evidence:assessed?`Latest assessment: ${Math.round(assessed.score)}% (${proficiencyLevel}).`:r.studentReportedSkillMatch!=='None'?'Self-reported in your profile; no assessment evidence yet.':'No matching skill or assessment evidence in your profile.'};
    });
    const weights:Record<Requirement['importance'],number>={critical:3,high:2,helpful:1};
    const denominator=requirements.reduce((sum,r)=>sum+weights[r.importance],0);
    const numerator=requirements.reduce((sum,r)=>sum+(r.assessmentScore??0)*weights[r.importance],0);
    const analysis={targetCareer:career,summary:response.summary.trim(),coveragePercent:denominator?Math.round(numerator/denominator):0,assessmentCount:evidence.length,assessmentEvidence:evidence.map(e=>({skill:e.skill,score:e.score,classifiedProficiency:e.classifiedProficiency,completedAt:e.completedAt})),requirements,generatedAt:new Date().toISOString()};
    const {data:saved,error:saveError}=await supabase.from('skill_gap_analysis').insert({user_id:userId,career_goal_id:goalResult.data?.id||null,analysis,assessed_at:analysis.generatedAt}).select('id, assessed_at').single();
    if(saveError||!saved?.id){console.error('Skill gap analysis save failed',saveError?.message);return json({error:'The analysis was generated but could not be saved to your PathPilot account. Check the Supabase schema and permissions.'},500)}
    return json({id:saved.id,assessedAt:saved.assessed_at,analysis});
  }catch(error){console.error('Skill gap analysis function error',error);return json({error:error instanceof DOMException&&error.name==='AbortError'?'Skill gap analysis timed out. Please try again.':error instanceof Error?error.message:'Skill gap analysis is temporarily unavailable.'},500)}
});
