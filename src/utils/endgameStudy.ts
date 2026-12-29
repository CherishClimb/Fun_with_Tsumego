import { comparisonsFor, type EndgameCollection, type EndgameExample } from './endgame';

export type StudyKind = 'mixed' | 'value' | 'compare' | 'sequence';
export type StudyResult = 'clean' | 'retry' | 'revealed';
export interface StudyQuestion { id: string; kind: Exclude<StudyKind, 'mixed'>; examples: EndgameExample[]; bestIds: string[] }
export interface StudySession { lessonId: string; kind: StudyKind; batch: number; index: number; results: Record<string, StudyResult>; finished: boolean; reviewIds?: string[]; assistedIds?: string[] }
export const STUDY_SESSION_KEY = 'fun_with_tsumego_endgame_session_v2';
export function studyQuestions(collection: EndgameCollection, kind: Exclude<StudyKind, 'mixed'>): StudyQuestion[] {
  if (kind === 'compare') return comparisonsFor(collection).map(q => ({ ...q, kind }));
  return collection.examples.filter(e => kind === 'sequence' ? e.line.length > 1 : !e.coordinateNote)
    .map(e => ({ id: `${kind}-${e.id}`, kind, examples: [e], bestIds: [] }));
}
export function studySessionQuestions(collection: EndgameCollection, kind: StudyKind, batch: number): StudyQuestion[] {
  let pool: StudyQuestion[];
  if (kind === 'mixed') {
    const groups = (['value', 'compare', 'sequence'] as const).map(k => studyQuestions(collection, k));
    pool = [];
    for (let i = 0; i < Math.max(...groups.map(g => g.length)); i++) {
      for (const group of groups) if (group[i]) pool.push(group[i]);
    }
  } else pool = studyQuestions(collection, kind);
  if (!pool.length) return [];
  const start = (batch * 5) % pool.length;
  return Array.from({ length: Math.min(5, pool.length) }, (_, i) => pool[(start + i) % pool.length]);
}
export function loadStudySession(): StudySession | null {
  try {
    const s = JSON.parse(localStorage.getItem(STUDY_SESSION_KEY) ?? 'null');
    if (!s || typeof s.lessonId !== 'string' || !['mixed', 'value', 'compare', 'sequence'].includes(s.kind) ||
      !Number.isSafeInteger(s.batch) || s.batch < 0 || !Number.isSafeInteger(s.index) || s.index < 0 || s.index > 4 ||
      typeof s.finished !== 'boolean' || !s.results || typeof s.results !== 'object' || Array.isArray(s.results) ||
      !Object.values(s.results).every(v => ['clean', 'retry', 'revealed'].includes(String(v))) ||
      (s.reviewIds !== undefined && (!Array.isArray(s.reviewIds) || !s.reviewIds.length || s.reviewIds.length > 5 || !s.reviewIds.every((id: unknown) => typeof id === 'string'))) ||
      (s.assistedIds !== undefined && (!Array.isArray(s.assistedIds) || s.assistedIds.length > 5 || !s.assistedIds.every((id: unknown) => typeof id === 'string')))) return null;
    return s as StudySession;
  } catch { return null; }
}
