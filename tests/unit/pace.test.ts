// The pace keeper, and the notification discipline proved over whole simulated days: a fake OS
// delivers whatever is scheduled when its time comes (app open or not), and the app re-plans each
// time it would wake (open, foreground, a tick, a block start or end).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  addDays,
  crossingMinute,
  epochAt,
  isBehind,
  localClock,
  openTasks,
  paceAt,
  plan,
  sweepDue,
  sweepMinute,
  type DayFacts,
  type Ledger,
  type PaceBlock,
  type Planned,
  type PlanSettings,
} from '../../src/lib/pace/model.ts';

const MIN = 60_000;
const DATE = '2026-12-02'; // a Wednesday

/** The default day for a new account: 120 minutes from 08:00, two study blocks and a review. */
function day(date = DATE, doneIds: readonly string[] = []): DayFacts {
  const t = (id: string, blockId: string, priority: 'side' | 'main' | 'boss', position: number) => ({ id, blockId, title: `Task ${id}`, priority, position, done: doneIds.includes(id) });
  const blocks: PaceBlock[] = [
    { id: 'b1', title: 'Deep work', kind: 'study', start: '08:00', end: '08:40', position: 0, tasks: [t('t1', 'b1', 'boss', 0), t('t2', 'b1', 'main', 1), t('t3', 'b1', 'side', 2)] },
    { id: 'br', title: 'Break', kind: 'break', start: '08:40', end: '08:55', position: 1, tasks: [] },
    { id: 'b2', title: 'Practice', kind: 'study', start: '08:55', end: '09:35', position: 2, tasks: [t('t4', 'b2', 'main', 0), t('t5', 'b2', 'boss', 1)] },
    { id: 'b3', title: 'Lock it in', kind: 'review', start: '09:50', end: '10:30', position: 3, tasks: [t('t6', 'b3', 'main', 0)] },
  ];
  return { date, restDay: false, closed: false, blocks };
}

/**
 * A simulated phone. `wakes` are the moments the app runs and re-plans; `facts(t)` is what the day
 * looks like at that moment. The OS fires anything whose time has come, between wakes too.
 */
function simulate(o: { zone?: string; wakes: number[]; facts: (t: number) => DayFacts[]; until: number; settings?: Partial<PlanSettings> }) {
  const settings: PlanSettings = { zone: o.zone ?? 'UTC', notificationsOn: true, workdayStart: 8 * 60, workdayEnd: 18 * 60, ...o.settings };
  let ledger: Ledger = {};
  let pending: Planned[] = [];
  const fired: Planned[] = [];
  const deliver = (t: number) => {
    for (const p of pending.filter((x) => x.at <= t)) fired.push(p);
  };
  for (const t of [...o.wakes].sort((a, b) => a - b)) {
    deliver(t);
    const next = plan({ ledger, scheduled: pending, days: o.facts(t), settings, now: t });
    ledger = next.ledger;
    pending = next.schedule; // replace everything: cancel the rest
  }
  deliver(o.until);
  return { fired, count: (kind: 'nudge' | 'sweep', date = DATE) => fired.filter((p) => p.kind === kind && p.date === date).length, settings };
}

const at = (date: string, hhmm: string, zone = 'UTC') => epochAt(zone, date, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));
const endOf = (date: string, zone = 'UTC') => epochAt(zone, addDays(date, 1), 0) - 1;

describe('pace (the same sum as fn_pace)', () => {
  test('expected grows through each block; behind is expected minus done', () => {
    const d = day();
    assert.deepEqual(
      [paceAt(d.blocks, 7 * 60).expected, paceAt(d.blocks, 8 * 60 + 20).expected, paceAt(d.blocks, 8 * 60 + 40).expected, paceAt(d.blocks, 9 * 60 + 15).expected, paceAt(d.blocks, 11 * 60).expected],
      [0, 2, 3, 4, 6],
    );
    const p = paceAt(day(DATE, ['t1']).blocks, 9 * 60 + 15);
    assert.equal(p.total, 6);
    assert.equal(p.done, 1);
    assert.equal(p.behind, 3);
    assert.ok(isBehind(p));
    assert.equal(p.started, true);
    assert.equal(paceAt(d.blocks, 7 * 60).started, false);
  });

  test('the recovery sprint takes the most important unfinished task', () => {
    const open = openTasks(day(DATE, ['t1']).blocks);
    assert.equal(open[0]?.id, 't5', 'the boss left, ahead of earlier mains');
    assert.deepEqual(open.map((t) => t.id), ['t5', 't2', 't4', 't6', 't3']);
    assert.equal(open[0]?.block.id, 'b2', 'with the block it belongs to');
  });

  test('the crossing is the first minute the day is three behind, inside the workday only', () => {
    const d = day();
    const m = crossingMinute(d.blocks, -1, 8 * 60, 18 * 60);
    assert.equal(m, 8 * 60 + 34, '08:34: three of block one’s tasks are due');
    assert.equal(paceAt(d.blocks, m! - 1).behind, 2);
    assert.equal(crossingMinute(d.blocks, -1, 9 * 60, 18 * 60), 9 * 60, 'never before the window opens');
    assert.equal(crossingMinute(d.blocks, -1, 8 * 60, 8 * 60 + 30), null, 'never after it closes');
  });

  test('the sweep is 30 minutes after the workday, capped at 21:00', () => {
    assert.equal(sweepMinute(18 * 60), 18 * 60 + 30);
    assert.equal(sweepMinute(17 * 60 + 15), 17 * 60 + 45);
    assert.equal(sweepMinute(20 * 60 + 45), 21 * 60);
    assert.equal(sweepMinute(23 * 60), 21 * 60);
  });

  test('local time and back, in a zone that is not UTC', () => {
    const t = at(DATE, '18:30', 'Africa/Nairobi');
    assert.equal(new Date(t).toISOString(), '2026-12-02T15:30:00.000Z');
    assert.deepEqual(localClock('Africa/Nairobi', t), { date: DATE, minutes: 18 * 60 + 30 });
    const ny = at('2026-03-08', '09:00', 'America/New_York'); // the morning DST starts
    assert.equal(new Date(ny).toISOString(), '2026-03-08T13:00:00.000Z');
  });
});

describe('notification discipline', () => {
  test('an abandoned day: opened once in the morning, then nothing — exactly one nudge and one sweep', () => {
    const sim = simulate({ wakes: [at(DATE, '07:30')], facts: () => [day()], until: endOf(DATE) });
    assert.equal(sim.count('nudge'), 1, 'one behind-pace nudge');
    assert.equal(sim.count('sweep'), 1, 'one sweep');
    assert.equal(sim.fired.length, 2, 'and nothing else');
    const nudge = sim.fired.find((p) => p.kind === 'nudge')!;
    const sweep = sim.fired.find((p) => p.kind === 'sweep')!;
    assert.equal(localClock('UTC', nudge.at).minutes, 8 * 60 + 34, 'the nudge comes when the day crosses three behind');
    assert.equal(localClock('UTC', sweep.at).minutes, 18 * 60 + 30, 'the sweep 30 minutes after the workday');
  });

  test('an abandoned day the app keeps waking through (every 5 minutes, all day) — still one and one', () => {
    const wakes: number[] = [];
    for (let t = at(DATE, '06:00'); t < endOf(DATE); t += 5 * MIN) wakes.push(t);
    const sim = simulate({ wakes, facts: () => [day()], until: endOf(DATE) });
    assert.equal(sim.count('nudge'), 1);
    assert.equal(sim.count('sweep'), 1);
    assert.equal(sim.fired.length, 2);
  });

  test('an abandoned day the app never opens: planned the evening before, still one and one', () => {
    const tomorrow = addDays(DATE, 1);
    const sim = simulate({ wakes: [at(DATE, '20:00')], facts: () => [day(DATE, ['t1', 't2', 't3', 't4', 't5', 't6']), day(tomorrow)], until: endOf(tomorrow) });
    assert.equal(sim.count('nudge', tomorrow), 1);
    assert.equal(sim.count('sweep', tomorrow), 1);
    assert.equal(sim.fired.length, 2, 'today was finished, so today is silent');
  });

  test('a rest day is silent, however often the app wakes', () => {
    const wakes: number[] = [];
    for (let t = at(DATE, '00:05'); t < endOf(DATE); t += 10 * MIN) wakes.push(t);
    const sim = simulate({ wakes, facts: () => [{ ...day(), restDay: true }], until: endOf(DATE) });
    assert.equal(sim.fired.length, 0);
  });

  test('a finished day is silent from the moment it is finished', () => {
    // Each tick re-plans with the new done count (as a task completion does in the app).
    const progress: [string, string[]][] = [
      ['07:30', []],
      ['08:30', ['t1', 't2']],
      ['08:40', ['t1', 't2', 't3']],
      ['09:30', ['t1', 't2', 't3', 't4', 't5']],
      ['10:20', ['t1', 't2', 't3', 't4', 't5', 't6']],
    ];
    const doneBy = (t: number) => progress.filter(([hhmm]) => at(DATE, hhmm) <= t).at(-1)![1];
    const sim = simulate({ wakes: progress.map(([hhmm]) => at(DATE, hhmm)), facts: (t) => [day(DATE, doneBy(t))], until: endOf(DATE) });
    assert.equal(sim.count('sweep'), 0, 'no sweep for a day with nothing left');
    assert.equal(sim.count('nudge'), 0, 'kept pace until done: no nudge either');
  });

  test('"call it a day" silences the rest of it', () => {
    const closedAt = at(DATE, '12:00');
    const sim = simulate({ wakes: [at(DATE, '07:30'), closedAt], facts: (t) => [{ ...day(), closed: t >= closedAt }], until: endOf(DATE) });
    assert.equal(sim.count('nudge'), 1, 'the morning nudge had already fired');
    assert.equal(sim.count('sweep'), 0, 'but no sweep after the day was called');
  });

  test('nothing outside the workday window: a late-starting window moves the nudge into it', () => {
    const sim = simulate({ wakes: [at(DATE, '07:30')], facts: () => [day()], until: endOf(DATE), settings: { workdayStart: 10 * 60, workdayEnd: 16 * 60 } });
    const nudge = sim.fired.find((p) => p.kind === 'nudge')!;
    assert.equal(localClock('UTC', nudge.at).minutes, 10 * 60);
    assert.equal(localClock('UTC', sim.fired.find((p) => p.kind === 'sweep')!.at).minutes, 16 * 60 + 30);
  });

  test('falling behind, catching up and falling behind again, over and over — never more than two nudges', () => {
    // Every wake alternates between "nothing done" and "everything due done", across the day.
    const wakes: number[] = [];
    for (let t = at(DATE, '07:30'); t < at(DATE, '17:00'); t += 7 * MIN) wakes.push(t);
    let flip = false;
    const sim = simulate({
      wakes,
      facts: () => {
        flip = !flip;
        return [day(DATE, flip ? [] : ['t1', 't2', 't3', 't4'])];
      },
      until: endOf(DATE),
    });
    assert.ok(sim.count('nudge') <= 2, `got ${sim.count('nudge')}`);
    assert.equal(sim.count('sweep'), 1);
  });

  test('notifications off: silent', () => {
    const sim = simulate({ wakes: [at(DATE, '07:30')], facts: () => [day()], until: endOf(DATE), settings: { notificationsOn: false } });
    assert.equal(sim.fired.length, 0);
  });

  test('the sweep sheet is due in the app once its time comes, not before, never on a finished day', () => {
    const s: PlanSettings = { zone: 'UTC', notificationsOn: true, workdayStart: 8 * 60, workdayEnd: 18 * 60 };
    assert.equal(sweepDue(day(), s, at(DATE, '18:29')), false);
    assert.equal(sweepDue(day(), s, at(DATE, '18:30')), true);
    assert.equal(sweepDue(day(DATE, ['t1', 't2', 't3', 't4', 't5', 't6']), s, at(DATE, '19:00')), false);
    assert.equal(sweepDue({ ...day(), closed: true }, s, at(DATE, '19:00')), false);
  });
});
