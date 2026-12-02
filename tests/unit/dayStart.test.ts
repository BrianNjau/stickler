// WP11.1: a day is never "behind" for time that went by before it was laid out (the app's copy of
// fn_pace), the destination is the user's own words, and a stale generated file is caught.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { differences } from '../../scripts/check-generated.ts';
import { towardDestination, type PathTrack } from '../../src/lib/path/model.ts';
import { crossingMinute, isBehind, paceAt, plan, type DayFacts, type PaceBlock } from '../../src/lib/pace/model.ts';
import { cleanDestination, DESTINATION_MAX } from '../../src/lib/plans/destination.ts';

const t = (id: string, blockId: string, done = false) => ({ id, blockId, title: id, priority: 'main' as const, position: 0, done });
/** The old bug's day: laid out from 08:00 for an account that signed up at 10:27. */
const fromEight: PaceBlock[] = [
  { id: 'b1', title: 'Deep work', kind: 'study', start: '08:00', end: '08:50', position: 0, tasks: [t('a', 'b1'), t('b', 'b1')] },
  { id: 'br', title: 'Break', kind: 'break', start: '08:50', end: '09:05', position: 1, tasks: [] },
  { id: 'b2', title: 'Practice', kind: 'study', start: '09:05', end: '09:50', position: 2, tasks: [t('c', 'b2'), t('d', 'b2')] },
  { id: 'b3', title: 'Lock it in', kind: 'review', start: '10:05', end: '10:30', position: 3, tasks: [t('e', 'b3')] },
];
const at = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

describe('pace never counts time before the day was laid out', () => {
  test('without pace_from, the old 08:00 day is five behind at 10:27 (the bug)', () => {
    const p = paceAt(fromEight, at('10:27'));
    assert.equal(p.behind, 5);
    assert.ok(isBehind(p));
  });

  test('with pace_from 10:27, blocks that were already over do not count, and the rest counts from then', () => {
    const p = paceAt(fromEight, at('10:27'), at('10:27'));
    assert.equal(p.total, 1, 'only the block still running when the day was laid out');
    assert.equal(p.behind, 0);
    assert.equal(isBehind(p), false);
    // The review block 10:05–10:30 counts from 10:27: at 10:30 one task is due.
    assert.equal(paceAt(fromEight, at('10:30'), at('10:27')).expected, 1);
  });

  test('a day laid out from now is not behind at the moment it is made, and no nudge is planned for the past', () => {
    const fromNow: PaceBlock[] = [
      { id: 'b1', title: 'Deep work', kind: 'study', start: '10:30', end: '11:20', position: 0, tasks: [t('a', 'b1'), t('b', 'b1')] },
      { id: 'b2', title: 'Practice', kind: 'study', start: '11:35', end: '12:20', position: 1, tasks: [t('c', 'b2'), t('d', 'b2')] },
    ];
    assert.equal(paceAt(fromNow, at('10:27'), at('10:27')).behind, 0);
    const m = crossingMinute(fromNow, at('10:27'), at('08:00'), at('18:00'), at('10:27'));
    assert.ok(m === null || m > at('10:27'));
    // The notification planner agrees: a nudge, if any, is in the future, after real work was due.
    const facts: DayFacts = { date: '2026-12-02', restDay: false, closed: false, blocks: fromEight, paceFrom: at('10:27') };
    const now = Date.parse('2026-12-02T10:27:00Z');
    const r = plan({ ledger: {}, scheduled: [], days: [facts], settings: { zone: 'UTC', notificationsOn: true, workdayStart: at('08:00'), workdayEnd: at('18:00') }, now });
    assert.deepEqual(r.schedule.filter((x) => x.kind === 'nudge'), [], 'one review task left can never be three behind');
  });
});

describe('the destination', () => {
  test('is the user’s words, tidied, never invented', () => {
    assert.equal(cleanDestination('  A job   I actually want \n'), 'A job I actually want');
    assert.equal(cleanDestination(''), null);
    assert.equal(cleanDestination('  ok '), null, 'not an answer yet');
    assert.equal(cleanDestination('x'.repeat(400))?.length, DESTINATION_MAX);
  });

  test('every track feeds into it, with its own progress and the whole plan’s', () => {
    const track = (id: string, done: number, of: number): PathTrack => ({
      id,
      key: id,
      title: id,
      goalLine: null,
      destination: 'role',
      stages: Array.from({ length: of }, (_, i) => ({ id: `${id}${i}`, title: '', description: null, done: i < done, rule: 'manual' as const, milestones: [], skill: null })),
      done,
    });
    const r = towardDestination([track('Theory', 2, 4), track('Driving', 1, 3)]);
    assert.deepEqual(r.tracks.map((x) => [x.title, x.done, x.of]), [['Theory', 2, 4], ['Driving', 1, 3]]);
    assert.deepEqual([r.done, r.of], [3, 7]);
  });
});

describe('generated files', () => {
  test('a stale file differs by as little as one line, and an empty one is all lines', () => {
    const generated = 'export type Database = {\n  public: {}\n}\n';
    assert.equal(differences(generated, generated).count, 0);
    assert.equal(differences(generated.replace(/\n/g, '\r\n'), generated).count, 0, 'line endings are git’s business');
    assert.equal(differences(generated.replace('public', 'publik'), generated).count, 1);
    assert.equal(differences('', generated).count, 4, 'the WP11 empty file');
  });
});
