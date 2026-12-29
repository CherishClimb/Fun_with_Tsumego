import { useEffect, useMemo, useRef, useState } from 'react';
import { GobanBoard } from '../components/GobanBoard';
import { TurnBanner } from '../components/TurnBanner';
import { cloneBoard, formatCoord, playStone } from '../utils/goEngine';
import { ENDGAME_KEY, ENDGAME_PROGRESS_KEY, importEndgameSgf, loadEndgame, valueLabel } from '../utils/endgame';
import { loadStudySession, studyQuestions, studySessionQuestions, STUDY_SESSION_KEY, type StudyKind, type StudyQuestion, type StudyResult, type StudySession } from '../utils/endgameStudy';
import type { Point } from '../utils/types';

const button = 'min-h-[44px] min-w-[44px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-stone-100';
const primary = 'min-h-[44px] min-w-[44px] rounded-xl bg-stone-900 px-4 py-2 text-sm font-bold text-white hover:bg-stone-700';
function loadProgress(): Record<string, string[]> {
  try {
    const data = JSON.parse(localStorage.getItem(ENDGAME_PROGRESS_KEY) ?? '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter((entry): entry is [string, string[]] =>
      Array.isArray(entry[1]) && entry[1].every(id => typeof id === 'string')));
  } catch { return {}; }
}
function Exercise({ question, previousResult, assisted, onAssisted, onResult, onNext }: {
  question: StudyQuestion; previousResult?: StudyResult; assisted: boolean; onAssisted: () => void;
  onResult: (result: StudyResult | undefined) => void; onNext: () => void;
}) {
  const example = question.examples[0];
  const [step, setStep] = useState(previousResult && previousResult !== 'revealed' && question.kind === 'sequence' ? example.line.length : 0);
  const [result, setResult] = useState(previousResult);
  const [feedback, setFeedback] = useState(previousResult === 'revealed' ? 'Answer revealed' : previousResult ? 'Completed' : '');
  const [explanation, setExplanation] = useState(false);
  const [fullBoard, setFullBoard] = useState(false);
  const dirty = useRef(assisted);
  const locked = Boolean(result);
  const replay = useMemo(() => {
    let board = cloneBoard(example.board);
    let ko: Point | null = null;
    for (const move of example.line.slice(0, question.kind === 'sequence' ? step : 0)) {
      if (!move.point) { ko = null; continue; }
      const next = playStone(board, move.color, ...move.point, ko);
      board = next.board; ko = next.nextKo;
    }
    return { board, ko };
  }, [example, question.kind, step]);
  const expected = example.line[step];
  const points = question.kind === 'sequence' ? example.line.flatMap(m => m.point ? [m.point] : []) : question.examples.map(e => e.point);
  const viewport = fullBoard ? { minX: 0, minY: 0, maxX: 18, maxY: 18 } : {
    minX: Math.max(0, Math.min(...points.map(p => p[0])) - 4), maxX: Math.min(18, Math.max(...points.map(p => p[0])) + 4),
    minY: Math.max(0, Math.min(...points.map(p => p[1])) - 4), maxY: Math.min(18, Math.max(...points.map(p => p[1])) + 4),
  };
  const choices = useMemo(() => {
    const options = [...new Set([valueLabel(example), valueLabel({ ...example, points: example.points + 3 }),
      valueLabel({ ...example, points: Math.max(1, example.points - 3) }),
      valueLabel({ ...example, tempo: example.tempo === 'sente' ? 'gote' : 'sente' })])];
    const shift = Number(example.id.split('-').pop()) % options.length;
    return [...options.slice(shift), ...options.slice(0, shift)];
  }, [example]);
  const color = (question.kind === 'sequence' ? expected?.color : example.color) ?? example.color;
  function record(outcome: StudyResult) { setResult(outcome); onResult(outcome); }
  function answer(correct: boolean) {
    if (correct) {
      record(dirty.current ? 'retry' : 'clean');
      setFeedback(question.kind === 'compare' ? 'Correct — compare the values below.' : `Correct · ${valueLabel(example)}`);
    } else { dirty.current = true; onAssisted(); setFeedback('Not quite. Try another answer.'); }
  }
  function advance() {
    const next = step + 1; setStep(next);
    if (next === example.line.length) {
      if (!result) record(dirty.current ? 'retry' : 'clean');
      setFeedback(result === 'revealed' ? 'Demonstration complete' : 'Sequence complete!');
    } else setFeedback('');
  }
  function reveal() { dirty.current = true; record('revealed'); setFeedback(question.kind === 'sequence' ? 'Watch the recorded line' : valueLabel(example)); }
  function hint() {
    dirty.current = true;
    onAssisted();
    setFeedback(question.kind === 'sequence' ? `Try ${expected?.point ? formatCoord(...expected.point, 19) : 'a pass'}.`
      : question.kind === 'compare' ? 'Both moves are gote. Compare the local point swing.'
        : example.tempo === 'unspecified' ? 'The lecture gives a value but does not state the tempo.'
        : example.tempo === 'gote' ? 'After this move, the opponent gets the next free choice.' : 'This move keeps the initiative.');
  }
  function retry() { setResult(undefined); setStep(0); setFeedback('Try again'); setExplanation(false); dirty.current = true; onResult(undefined); }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(target?.tagName ?? '')) return;
      if (event.key.toLowerCase() === 'c') { event.preventDefault(); setFullBoard(v => !v); }
      if (event.key.toLowerCase() === 'r') { event.preventDefault(); retry(); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <TurnBanner color={color} label={locked && (question.kind !== 'sequence' || !expected) ? result === 'revealed' ? 'ANSWER REVEALED' : 'WELL PLAYED' : undefined} />
      <button type="button" className={`${button} shrink-0 text-xs`} aria-pressed={fullBoard} onClick={() => setFullBoard(v => !v)}>{fullBoard ? 'Focus' : 'Full board'}</button>
    </div>
    <h2 className="text-base font-bold sm:text-lg">{question.kind === 'value' ? `How big is ${formatCoord(...example.point,19)}?`
      : question.kind === 'compare' ? 'Which move is biggest?' : `Continue from ${formatCoord(...example.point,19)}`}
      {question.kind === 'sequence' && <span className="ml-2 text-xs font-normal text-stone-500">{Math.min(step + 1, example.line.length)} / {example.line.length}</span>}
    </h2>
    <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-6">
      <div className="study-board rounded-2xl bg-white p-1 shadow-sm">
        <GobanBoard board={replay.board} boardSize={19} viewport={viewport} nextColor={color} showCoords
          koPoint={replay.ko} disabled={question.kind !== 'sequence' || locked || !expected || !expected.point}
          lastMove={step ? example.line[step-1].point : null}
          highlightPoints={question.kind === 'sequence' ? [] : points.map(([x,y]) => ({x,y,kind:'hint' as const}))}
          onPlay={(x,y) => {
            if (!expected?.point || locked) return;
            if (expected.point[0] === x && expected.point[1] === y) advance();
            else { dirty.current = true; onAssisted(); setFeedback('Not on this line. Try again.'); }
          }} />
      </div>
      <div className="min-w-0 space-y-3">
        {question.kind === 'value' && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Move value answers">
          {choices.map(choice => <button key={choice} type="button" disabled={locked} className={`${button} min-h-[52px] px-2 text-left ${locked && choice === valueLabel(example) ? 'border-emerald-500 bg-emerald-50' : ''}`}
            onClick={() => answer(choice === valueLabel(example))}>
            <span className="block font-bold">{choice.split(' · ')[0]}</span><span className="block text-xs font-normal capitalize text-stone-600">{choice.split(' · ')[1]}</span>
          </button>)}
        </div>}
        {question.kind === 'compare' && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Compare moves">
          {question.examples.map((e,i) => <button key={e.id} type="button" disabled={locked} className={`${button} min-h-[52px] ${locked && question.bestIds.includes(e.id) ? 'border-emerald-500 bg-emerald-50' : ''}`}
            onClick={() => answer(question.bestIds.includes(e.id))}>
            {String.fromCharCode(65+i)} · {formatCoord(...e.point,19)}
            {locked && <span className="block text-xs font-normal">{valueLabel(e)}</span>}
          </button>)}
        </div>}
        {question.kind === 'sequence' && <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-stone-600">Play both sides. Tap twice to place.</p>
          {!locked && expected && <button type="button" className={button} onClick={() => expected.point ? (dirty.current = true, onAssisted(), setFeedback('Play a stone here.')) : advance()}>Pass</button>}
        </div>}
        <p className={`min-h-5 text-sm font-semibold ${result && result !== 'revealed' ? 'text-emerald-800' : 'text-stone-600'}`} role="status" aria-live="polite">{feedback}</p>
        {explanation && <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm">
          {question.examples.map(e => <div key={e.id}><p className="font-bold">{formatCoord(...e.point,19)} · {valueLabel(e)}</p><p>{e.sourceComment}</p>
            {e.coordinateNote && <p className="mt-1 text-xs text-amber-900">Source note: {e.coordinateNote}</p>}</div>)}
          <p className="text-xs text-stone-600">Sente keeps the initiative; gote passes it to your opponent. These are the lecture’s values.</p>
          {question.kind === 'sequence' && <p className="break-words text-xs">{example.line.map((m,i) => `${i+1}. ${m.color} ${m.point ? formatCoord(...m.point,19) : 'pass'}`).join(' · ')}</p>}
        </div>}
        <div className="study-actions" aria-label="Study actions">
          <button type="button" className={`${button} flex-1 px-2`} onClick={result === 'revealed' && question.kind === 'sequence' && expected ? advance : locked ? () => setExplanation(v => !v) : hint}>
            {result === 'revealed' && question.kind === 'sequence' && expected ? 'Next move' : locked ? 'Why?' : 'Hint'}</button>
          <button type="button" className={`${button} flex-1 px-2`} onClick={locked ? retry : reveal}>{locked ? 'Retry' : 'Reveal'}</button>
          <button type="button" className={`${locked ? primary : button} flex-1 px-2`} onClick={() => { if (!locked) record('revealed'); onNext(); }}>{locked ? 'Next →' : 'Skip'}</button>
        </div>
      </div>
    </div>
  </div>;
}

export function EndgameMode() {
  const [collection, setCollection] = useState(loadEndgame);
  const [loading, setLoading] = useState(!collection);
  const [session, setSession] = useState<StudySession | null>(loadStudySession);
  const [progress, setProgress] = useState(loadProgress);
  const [notice, setNotice] = useState('');
  const imported = useRef(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (collection) return;
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}lessons/personal/lecture-379.sgf`).then(async response => {
      if (!response.ok) return;
      const sgf = await response.text();
      const lesson = importEndgameSgf(sgf, 'lecture-379.sgf');
      if (!cancelled && !imported.current) {
        setCollection(lesson);
        try { localStorage.setItem(ENDGAME_KEY,JSON.stringify({sgf,filename:'lecture-379.sgf'})); } catch { /* Session-only lesson. */ }
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [collection]);
  const current: StudySession | null = collection ? session?.lessonId === collection.id ? session : { lessonId:collection.id,kind:'mixed',batch:0,index:0,results:{},finished:false } : null;
  const reviewIds = current?.reviewIds;
  const baseQuestions = useMemo(() => collection && current ? studySessionQuestions(collection,current.kind,current.batch) : [], [collection,current?.kind,current?.batch]);
  const questions = reviewIds ? baseQuestions.filter(q => reviewIds.includes(q.id)) : baseQuestions;
  const index = Math.min(current?.index ?? 0, Math.max(0, questions.length-1));
  const question = questions[index];
  useEffect(() => {
    window.scrollTo({top:0,behavior:'auto'});
  }, [question?.id, current?.finished]);
  function update(next: StudySession) {
    setSession(next);
    try { localStorage.setItem(STUDY_SESSION_KEY,JSON.stringify(next)); }
    catch { setNotice('Progress is available for this visit. Browser storage is unavailable.'); }
  }
  function nextQuestion() {
    if (!current) return;
    update({...current,results:{...current.results,[questions[index].id]:current.results[questions[index].id] ?? 'revealed'},index:Math.min(index+1,questions.length-1),finished:index+1>=questions.length});
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!current || !questions.length || current.finished || event.ctrlKey || event.metaKey || event.altKey || target?.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(target?.tagName ?? '')) return;
      if (event.key.toLowerCase() === 'n') { event.preventDefault();
        update({...current,results:{...current.results,[questions[index].id]:current.results[questions[index].id] ?? 'revealed'},index:Math.min(index+1,questions.length-1),finished:index+1>=questions.length});
      }
    };
    window.addEventListener('keydown',key); return () => window.removeEventListener('keydown',key);
  }, [current,questions,index]);
  const review = baseQuestions.filter(q => current?.results[q.id] && current.results[q.id] !== 'clean');
  return <section className="mx-auto w-full max-w-5xl min-w-0 space-y-2 pb-20 lg:pb-0" aria-labelledby="endgame-title">
    <div className="flex items-center justify-between gap-2">
      <h1 id="endgame-title" className="text-lg font-bold">Endgame <span className="text-stone-500">· 官子</span></h1>
      {current && <span className="text-xs font-semibold tabular-nums text-stone-500">{current.finished ? 'Session complete' : `${index+1} / ${questions.length}`}</span>}
      <details ref={detailsRef} className="relative"><summary className={`${button} flex cursor-pointer list-none items-center text-xs`}>Lesson details</summary>
        <div className="absolute right-0 top-full z-40 mt-1 max-h-[65vh] w-[min(320px,calc(100vw-24px))] space-y-3 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-xl">
          <h2 className="font-bold">Endgame Collection</h2>
          {collection && <><p className="text-sm">{collection.title}</p><p className="text-xs">{collection.source} · Answers follow the lecturer’s comments. Approximate values stay approximate. Recorded lines are examples, not proof that other moves fail.</p>
            <label className="block text-xs font-semibold">Practice
              <select aria-label="Endgame activities" value={current?.kind ?? 'mixed'} className="mt-1 min-h-[44px] w-full rounded-lg border px-2 text-sm" onChange={event => {
                update({lessonId:collection.id,kind:event.target.value as StudyKind,batch:0,index:0,results:{},finished:false});
                detailsRef.current?.removeAttribute('open');
              }}><option value="mixed">Mixed · 5 questions</option><option value="value">Move values ({studyQuestions(collection,'value').length})</option>
                <option value="compare">Which is biggest? ({studyQuestions(collection,'compare').length})</option><option value="sequence">Play the sequence ({studyQuestions(collection,'sequence').length})</option></select>
            </label><p className="whitespace-pre-line text-xs">Lecture: {collection.attribution}</p>
            {collection.warnings.length>0 && <p className="text-xs text-amber-800">{collection.warnings.join(' ')}</p>}</>}
          <label className="block text-xs font-semibold">Import lecture SGF
            <input type="file" accept=".sgf" className="mt-1 min-h-[44px] w-full min-w-0 text-xs" aria-label="Choose an endgame lecture SGF" onChange={async event => {
              const file = event.target.files?.[0]; event.target.value=''; if (!file) return;
              try {
                if (file.size>1_000_000) throw new Error('Please use an SGF smaller than 1 MB.');
                const sgf = await file.text(); const lesson = importEndgameSgf(sgf,file.name);
                imported.current=true; setCollection(lesson); setLoading(false);
                detailsRef.current?.removeAttribute('open');
                update({lessonId:lesson.id,kind:'mixed',batch:0,index:0,results:{},finished:false});
                try { localStorage.setItem(ENDGAME_KEY,JSON.stringify({sgf,filename:file.name})); setNotice('Lesson ready'); }
                catch { setNotice('Lesson loaded for this visit. Browser storage is unavailable.'); }
              } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not import lesson.'); }
            }} />
          </label>
          <p className="text-xs text-stone-500">R retry · N next · C focus/full board. Touch: tap twice to place.</p>
        </div>
      </details>
    </div>
    {notice && <p className="text-xs text-stone-600" role="status">{notice}</p>}
    {collection && current && <>
      <div role="progressbar" aria-label="Session progress" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={current.finished ? questions.length : index} className="h-1 overflow-hidden rounded-full bg-stone-200">
        <div className="h-full rounded-full bg-amber-600 transition-all" style={{width:`${questions.length ? 100*(current.finished ? questions.length : index)/questions.length : 0}%`}} />
      </div>
      {current.finished ? <div className="mx-auto max-w-lg space-y-4 rounded-2xl bg-white p-6 text-center shadow-sm">
        <span className="text-3xl" aria-hidden="true">✦</span><h2 className="text-2xl font-bold">Nice session.</h2>
        <p className="text-sm text-stone-600">{baseQuestions.filter(q => current.results[q.id]==='clean').length} first try · {review.length} to revisit</p>
        <div className="flex flex-wrap justify-center gap-2">
          {review.length>0 && <button type="button" className={button} onClick={() => {
            update({...current,assistedIds:undefined,reviewIds:review.map(q=>q.id),index:0,results:{},finished:false});
          }}>Review these {review.length}</button>}
          <button type="button" className={primary} onClick={() => { update({...current,assistedIds:undefined,reviewIds:undefined,batch:current.batch+1,index:0,results:{},finished:false}); }}>{baseQuestions.length < 5 ? 'Another session' : 'Try five more'}</button>
        </div>
        <p className="text-xs text-stone-500">A good place to pause. Your place is saved.</p>
      </div> : question ? <Exercise key={`${collection.id}-${current.kind}-${current.batch}-${question.id}-${reviewIds ? 'review' : 'study'}`} question={question} previousResult={current.results[question.id]}
        assisted={current.assistedIds?.includes(question.id) ?? false}
        onAssisted={() => update({...current,assistedIds:[...new Set([...(current.assistedIds??[]),question.id])]})}
        onResult={result => {
          const results={...current.results};
          if (result) results[question.id]=result; else delete results[question.id];
          update({...current,results,assistedIds:result ? current.assistedIds : [...new Set([...(current.assistedIds??[]),question.id])]});
          if (result && result!=='revealed') {
            const next={...progress,[collection.id]:[...new Set([...(progress[collection.id]??[]),question.id])]}; setProgress(next);
            try {localStorage.setItem(ENDGAME_PROGRESS_KEY,JSON.stringify(next));} catch {setNotice('Completion is saved for this visit only.');}
          }
        }} onNext={nextQuestion} /> : <p className="rounded-xl bg-white p-4 text-sm">No exercises for this activity. Choose another in Lesson details.</p>}
      <p className="pt-2 text-center text-[11px] text-stone-500">Lecture: {collection.attribution.replace(/\s*\n\s*/g,' · ')}</p>
    </>}
    {!collection && <p className="rounded-xl bg-white p-4 text-sm" role="status">{loading ? 'Preparing your lesson…' : 'Choose your lecture SGF in Lesson details to begin.'}</p>}
  </section>;
}
