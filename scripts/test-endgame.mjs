import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from './lib/register-ts.mjs';
const { importEndgameSgf, comparisonsFor, valueLabel } = await load('src/utils/endgame.ts');
const lesson = importEndgameSgf(`(;SZ[19]C[Endgame test\nTeachers:\nTest Teacher];B[pd]
(;AB[bb]AW[cb]
(;W[dd]C[White D16 is gote 6 points.];B[ed])
(;W[fd]C[White F16 is gote 9 points.];B[gd]))
(;AE[pd]AB[aa]AW[ba]
(;W[cc]C[White C17 is gote 12 points.])
(;W[dc]C[White D17 is sente 12 points.]))
)`, 'test.sgf');
assert.equal(lesson.examples.length, 4);
assert.equal(lesson.examples[0].board[3][15], 'B', 'inherit parent moves');
assert.equal(lesson.examples[2].board[3][15], null, 'respect AE setup removal');
assert.equal(lesson.examples[1].board[3][3], null, 'isolate sibling branches');
assert.equal(lesson.attribution, 'Test Teacher');
const comparisons = comparisonsFor(lesson);
assert.equal(comparisons.length, 1, 'never compare sente against gote');
assert.deepEqual(comparisons[0].bestIds, [lesson.examples[1].id]);
const approximate = structuredClone(lesson);
approximate.examples[1].qualifier = 'over';
assert.equal(comparisonsFor(approximate).length, 0, 'do not sort an approximate lower bound as exact');
assert.equal(valueLabel(approximate.examples[1]), 'Just over 9 points · gote');
const tied = structuredClone(lesson);
tied.examples[1].points = 6;
assert.equal(comparisonsFor(tied)[0].bestIds.length, 2, 'accept either equal-value answer');
assert.throws(() => importEndgameSgf('(;SZ[9])', 'small.sgf'), /19/);
assert.throws(() => importEndgameSgf('(;SZ[19])', 'empty.sgf'), /No annotated/);
assert.throws(() => importEndgameSgf('malformed', 'bad.sgf'));
const typo = structuredClone(lesson);
typo.examples[0].coordinateNote = 'The coordinate in the comment differs.';
assert.equal(comparisonsFor(typo).length, 0, 'exclude source discrepancies from comparison grading');

const personal = 'public/lessons/personal/lecture-379.sgf';
if (fs.existsSync(personal)) {
  const collection = importEndgameSgf(fs.readFileSync(personal, 'utf8'), 'lecture-379.sgf');
  assert.equal(collection.examples.length, 24);
  assert.equal(new Set(collection.examples.map(e => e.diagram)).size, 6);
  assert.equal(collection.examples.filter(e => e.coordinateNote).length, 3);
  const blackN18 = collection.examples.find(e => /normal gote/.test(e.sourceComment));
  assert.equal(blackN18.tempo, 'gote', 'use first tempo, not the later contrasting sente');
  assert.equal(blackN18.points, 9);
  assert.equal(comparisonsFor(collection).length, 3);
  assert.equal(comparisonsFor(collection).filter(q => q.bestIds.length > 1).length, 2);
  assert.equal(collection.examples.filter(e => !e.coordinateNote).length, 21);
  assert.equal(collection.examples.filter(e => e.line.length > 1).length, 21);
  assert.ok(collection.attribution.includes('Zhao YuHong'));
  assert.ok(collection.attribution.includes('Guo Juan'));
  assert.deepEqual(collection.warnings, []);
  const { ENDGAME_KEY } = await load('src/utils/endgame.ts');
  const sgf = fs.readFileSync(personal, 'utf8');
  globalThis.localStorage = { getItem: key => key === ENDGAME_KEY
    ? JSON.stringify({ sgf, filename: 'lecture-379.sgf' }) : null };
  const { EndgameMode } = await load('src/modes/EndgameMode.tsx');
  const html = renderToStaticMarkup(React.createElement(EndgameMode));
  assert.match(html, /Endgame Collection/);
  assert.match(html, /Zhao YuHong/);
  assert.match(html, /Guo Juan/);
  assert.match(html, /How big is O19/);
  assert.match(html, /Which is biggest/);
  assert.match(html, /Play the sequence/);
  assert.match(html, /<svg/);
  assert.match(html, /WHITE TO PLAY/);
  assert.match(html, /Lesson details/);
  assert.match(html, /Study actions/);
  const { studySessionQuestions, studyQuestions, loadStudySession, STUDY_SESSION_KEY } = await load('src/utils/endgameStudy.ts');
  const first = studySessionQuestions(collection, 'mixed', 0);
  assert.equal(first.length, 5);
  assert.equal(new Set(first.map(q => q.kind)).size, 3, 'mixed sessions include all activities');
  assert.equal(new Set(first.map(q => q.id)).size, 5);
  const allSessions = Array.from({length:9},(_,batch)=>studySessionQuestions(collection,'mixed',batch)).flat();
  assert.equal(new Set(allSessions.map(q=>q.id)).size,45,'cover the collection before repeating');
  assert.equal(studySessionQuestions(collection,'compare',0).length,3,'do not duplicate short activities to fill a session');
  assert.equal(studyQuestions(collection,'value').length,21);
  assert.equal(studyQuestions(collection,'sequence').length,21);
  const stored = {lessonId:collection.id,kind:'mixed',batch:0,index:2,results:{[first[0].id]:'clean',[first[1].id]:'revealed'},finished:false,reviewIds:[first[1].id],assistedIds:[first[1].id]};
  globalThis.localStorage = {getItem:key=>key===STUDY_SESSION_KEY ? JSON.stringify(stored) : null};
  assert.deepEqual(loadStudySession(),stored,'resume activity, cursor, results, and review queue');
  globalThis.localStorage = {getItem:()=>JSON.stringify({...stored,index:999})};
  assert.equal(loadStudySession(),null);
  globalThis.localStorage = {getItem:()=>JSON.stringify({...stored,results:{x:'invented'}})};
  assert.equal(loadStudySession(),null);
  console.log('Personal lecture: 6 diagrams, 21 value questions, 3 comparisons, 21 sequence exercises; 3 coordinate notes.');
}
console.log('Endgame setup inheritance, branch isolation, tempo, bounds, ties, attribution, and invalid-source checks passed.');
