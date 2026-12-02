// WP9 on the device: what one more task costs the day, which task "drop it or move it" offers, the
// honest learned numbers, the inputs (times, pasted pins), and the sweep following the real end of
// the day rather than the configured one.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  afterAddingTask,
  learnedLine,
  lowestTask,
  parseCoordinates,
  parseCuts,
  parseFeasibility,
  parseImpact,
  parseTime,
  verdictEvent,
  verdictFor,
  type Feasibility,
} from '../../src/lib/commitments/model.ts';
import { dayEnd, plan, sweepDue, sweepMinute, type DayFacts, type PaceBlock } from '../../src/lib/pace/model.ts';

const f = (o: Partial<Feasibility> = {}): Feasibility => ({
  verdict: 'fits',
  available: 135,
  required: 100,
  overflow: 0,
  spare: 35,
  travel: 45,
  commitments: 0,
  ramp: 10,
  paceFactor: 1,
  studyEnd: '12:00',
  usableEnd: '12:00',
  learned: { timed: 0, needed: 20, factor: null, paceFactor: 1, rampMinutes: 5 },
  ...o,
});

describe('the assistant moment: adding a task', () => {
  test('a task that still fits says so', () => {
    const r = afterAddingTask(f(), 10);
    assert.equal(r.verdict, 'fits');
    assert.equal(r.spare, 25);
  });
  test('one that fills the day is tight; one past it is not possible, by exactly how much', () => {
    assert.equal(afterAddingTask(f(), 30).verdict, 'tight');
    const over = afterAddingTask(f(), 60);
    assert.equal(over.verdict, 'not_possible');
    assert.equal(over.overflow, 25);
  });
  test('at the learned pace, and an unestimated task counts 20 minutes, as the server does', () => {
    assert.equal(afterAddingTask(f({ paceFactor: 1.4 }), 20).required, 128);
    assert.equal(afterAddingTask(f(), null).required, 120);
  });
  test('the verdict rule is fn_feasibility’s: fits under 85%, tight up to 100%', () => {
    assert.deepEqual([verdictFor(85, 100), verdictFor(86, 100), verdictFor(100, 100), verdictFor(101, 100), verdictFor(0, 0)], ['fits', 'tight', 'tight', 'not_possible', 'fits']);
    assert.equal(verdictEvent('not_possible'), 'feasibility_not_possible');
  });
});

describe('what "drop it, or move it to tomorrow" offers', () => {
  const task = (id: string, priority: 'side' | 'main' | 'boss', position: number, extra = {}) => ({ id, title: id, priority, estimateMinutes: 20, isRescue: false, position, done: false, ...extra });
  test('the lowest priority, then the latest in the day; never a commitment, never a finished task', () => {
    const low = lowestTask([
      { kind: 'study', start: '09:00', tasks: [task('boss', 'boss', 0), task('early side', 'side', 1)] },
      { kind: 'commitment', start: '12:00', tasks: [] },
      { kind: 'study', start: '14:00', tasks: [task('main', 'main', 0), task('late side', 'side', 1), task('done side', 'side', 2, { done: true })] },
    ]);
    assert.equal(low?.title, 'late side');
  });
  test('a rescue task goes last among its priority', () => {
    const low = lowestTask([{ kind: 'study', start: '09:00', tasks: [task('rescue', 'side', 5, { isRescue: true }), task('plain', 'side', 0)] }]);
    assert.equal(low?.title, 'plain');
  });
  test('nothing open: nothing offered', () => {
    assert.equal(lowestTask([{ kind: 'commitment', start: '19:00', tasks: [] }]), null);
  });
});

describe('the learned numbers, honestly (the weekly review’s rule)', () => {
  test('below 20 timed tasks: say so, quote no factor', () => {
    assert.deepEqual(learnedLine({ timed: 12, needed: 20, factor: 1.38, paceFactor: 1, rampMinutes: 5 }), { event: 'learned_unknown', vars: { count: 12 } });
  });
  test('from 20: the factor the plan uses, and the minutes to start', () => {
    assert.deepEqual(learnedLine({ timed: 24, needed: 20, factor: 1.4, paceFactor: 1.4, rampMinutes: 9 }), { event: 'learned_known', vars: { factor: '1.4', minutes: 9 } });
  });
});

describe('reading the server', () => {
  test('fn_add_commitment’s answer', () => {
    const i = parseImpact({
      block_id: 'c1',
      study_end_before: '19:30',
      study_end_after: '18:10',
      minutes_lost: 65,
      legs: [{ to: 'Home', depart: '18:20', arrive: '19:00', minutes: 40, source: 'route' }],
      feasibility: { verdict: 'tight', available_minutes: 300, required_minutes: 290, overflow_minutes: 0, spare_minutes: 10, learned: { timed: 3, needed: 20, factor: null, pace_factor: 1, ramp_up_minutes: 5 } },
      lowest: { task_id: 't9', title: 'Flashcards', minutes: 15, priority: 'side' },
    });
    assert.equal(i.studyEndAfter, '18:10');
    assert.equal(i.minutesLost, 65);
    assert.equal(i.legs[0]?.source, 'route');
    assert.equal(i.feasibility.verdict, 'tight');
    assert.equal(i.lowest?.title, 'Flashcards');
    assert.equal(parseFeasibility({}).verdict, 'fits', 'nothing known is not a crisis');
    assert.deepEqual(parseCuts([{ task_id: 'a', title: 'A', minutes: 30 }, { title: 'no id' }]), [{ taskId: 'a', title: 'A', minutes: 30 }]);
  });
});

describe('inputs', () => {
  test('times, as people type them', () => {
    assert.deepEqual(['19:00', '7:05', '0705', '1905', '7', '19.30', '24:00', '7pm', '19:60'].map(parseTime), ['19:00', '07:05', '07:05', '19:05', '07:00', '19:30', null, null, null]);
  });
  test('a pin: coordinates, or a Google Maps link', () => {
    assert.deepEqual(parseCoordinates('-1.2921, 36.8219'), { lat: -1.2921, lng: 36.8219 });
    assert.deepEqual(parseCoordinates('https://www.google.com/maps/place/Westlands/@-1.2630,36.8030,15z'), { lat: -1.263, lng: 36.803 });
    assert.deepEqual(parseCoordinates('https://maps.google.com/?q=-1.29207,36.82195'), { lat: -1.29207, lng: 36.82195 });
    assert.equal(parseCoordinates('Westlands'), null);
    assert.equal(parseCoordinates('95, 36'), null);
  });
});

describe('the end of the day is the real one', () => {
  const S = { zone: 'Africa/Nairobi', notificationsOn: true, workdayStart: 8 * 60, workdayEnd: 18 * 60 };
  const t = (id: string) => ({ id, blockId: 'b', title: id, priority: 'main' as const, position: 0, done: false });
  const blocks: PaceBlock[] = [{ id: 'b', title: 'Deep work', kind: 'study', start: '09:00', end: '12:00', position: 0, tasks: [t('a'), t('b'), t('c')] }];
  const day = (realEnd: number | null): DayFacts => ({ date: '2026-12-03', restDay: false, closed: false, blocks, realEnd });

  test('the last leg home leaving at 17:15 ends the day then: the sweep follows it', () => {
    assert.equal(dayEnd(day(17 * 60 + 15), S), 17 * 60 + 15);
    assert.equal(dayEnd(day(null), S), 18 * 60, 'no leg home: the configured window');
    assert.equal(dayEnd(day(19 * 60), S), 18 * 60, 'never later than the window');
    const now = Date.parse('2026-12-03T05:00:00Z'); // 08:00 in Nairobi
    const sweep = plan({ ledger: {}, scheduled: [], days: [day(17 * 60 + 15)], settings: S, now }).schedule.find((x) => x.kind === 'sweep')!;
    assert.equal(sweep.at, Date.parse('2026-12-03T14:45:00Z'), 'the sweep comes at 17:45 local (30 minutes after leaving), not 18:30');
    assert.equal(sweepMinute(dayEnd(day(17 * 60 + 15), S)), 17 * 60 + 45);
  });

  test('and the sweep is due in the app from then', () => {
    assert.equal(sweepDue(day(17 * 60 + 15), S, Date.parse('2026-12-03T14:50:00Z')), true, '17:50 local: due');
    assert.equal(sweepDue(day(null), S, Date.parse('2026-12-03T14:50:00Z')), false, 'with the window’s end, not yet');
  });
});
