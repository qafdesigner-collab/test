/**
 * Built-in Teacher Academy curriculum: original course material written for this LMS.
 * It is installed as DRAFT and must be reviewed by an academic admin before teachers see it.
 * No regulations, accreditation claims, statistics or outside video links are included on purpose:
 * local rules go in "Local policies" (academy_policies), written and checked by each school or the publisher.
 */
export type QKind = 'MCQ' | 'TF' | 'MULTI' | 'MATCH' | 'SCENARIO' | 'WRITTEN';
export interface SeedQuestion { kind: QKind; prompt: string; options: unknown; answer: unknown; explanation: string; points: number }
export interface SeedTopic { t: string; body: string; ex: string; str: string[] }
export interface SeedModule {
  t: string; intro: string; obj: string[]; topics: SeedTopic[];
  cs: string; act: string; ws: { t: string; items: string[] }; jq: string[]; sum: string; q: SeedQuestion[];
}
export interface SeedCourse {
  code: string; title: string; level: 1 | 2 | 3; difficulty: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  audience: string; roles: string[]; stages: string[]; goals: string[]; hours: number; mandatory: boolean;
  color: string; icon: string; desc: string; outcomes: string[]; prereq: string[];
  assignment: { title: string; brief: string; rubric: string[] };
  final: SeedQuestion[]; modules: SeedModule[];
}

// ---------------------------------------------------------------- question helpers
export const mcq = (prompt: string, options: string[], answer: number, explanation = ''): SeedQuestion => ({ kind: 'MCQ', prompt, options, answer, explanation, points: 1 });
export const tf = (prompt: string, answer: boolean, explanation = ''): SeedQuestion => ({ kind: 'TF', prompt, options: ['True', 'False'], answer: answer ? 0 : 1, explanation, points: 1 });
export const multi = (prompt: string, options: string[], answer: number[], explanation = ''): SeedQuestion => ({ kind: 'MULTI', prompt, options, answer: [...answer].sort(), explanation, points: 2 });
export const scen = (prompt: string, options: string[], answer: number, explanation = ''): SeedQuestion => ({ kind: 'SCENARIO', prompt, options, answer, explanation, points: 2 });
export const written = (prompt: string, points = 5, explanation = ''): SeedQuestion => ({ kind: 'WRITTEN', prompt, options: [], answer: null, explanation, points });
/** Pairs are written in the right order; the right-hand column is shown in a fixed shuffled order. */
export function match(prompt: string, pairs: [string, string][], explanation = ''): SeedQuestion {
  const n = pairs.length;
  const order = pairs.map((_, k) => (k + Math.ceil(n / 2)) % n).reverse();
  const right = order.map((i) => pairs[i][1]);
  return { kind: 'MATCH', prompt, options: { left: pairs.map((p) => p[0]), right }, answer: pairs.map((_, i) => order.indexOf(i)), explanation, points: 2 };
}

// ---------------------------------------------------------------- roles, stages, goals
export const ROLES = [
  ['ASSISTANT_TEACHER', 'Assistant Teacher'], ['SHADOW_TEACHER', 'Shadow Teacher'], ['LSA', 'Learning Support Assistant'],
  ['EY_TEACHER', 'Early Years Teacher'], ['PRIMARY_TEACHER', 'Primary Teacher'], ['SECONDARY_TEACHER', 'Secondary Teacher'],
  ['SENIOR_TEACHER', 'Senior Teacher'], ['SUBJECT_COORDINATOR', 'Subject Coordinator'], ['HOD', 'Head of Department'],
  ['ACADEMIC_SUPERVISOR', 'Academic Supervisor'], ['VICE_PRINCIPAL', 'Vice Principal'], ['PRINCIPAL', 'Principal'], ['SCHOOL_HEAD', 'School Head'],
] as const;
export const STAGES = [['EARLY_YEARS', 'Early years'], ['PRIMARY', 'Primary'], ['SECONDARY', 'Secondary'], ['ALL', 'All stages']] as const;
export const GOALS = [
  ['CLASSROOM', 'Stronger classroom practice'], ['BEHAVIOUR', 'Behaviour and relationships'], ['PLANNING', 'Planning and curriculum'],
  ['ASSESSMENT', 'Assessment and feedback'], ['INCLUSION', 'Inclusion and additional needs'], ['WELLBEING', 'Safeguarding and wellbeing'],
  ['LITERACY', 'Literacy and language'], ['DIGITAL', 'Digital learning'], ['EARLY_YEARS', 'Early years practice'],
  ['COACHING', 'Coaching and mentoring'], ['LEADERSHIP', 'Leading people and teams'], ['IMPROVEMENT', 'School improvement and quality'],
] as const;
export const SUPPORT = ['ASSISTANT_TEACHER', 'SHADOW_TEACHER', 'LSA'];
export const TEACHERS = ['EY_TEACHER', 'PRIMARY_TEACHER', 'SECONDARY_TEACHER'];
export const MIDDLE = ['SENIOR_TEACHER', 'SUBJECT_COORDINATOR', 'HOD', 'ACADEMIC_SUPERVISOR'];
export const SENIOR = ['VICE_PRINCIPAL', 'PRINCIPAL', 'SCHOOL_HEAD'];
export const EVERYONE = [...SUPPORT, ...TEACHERS, ...MIDDLE, ...SENIOR];
