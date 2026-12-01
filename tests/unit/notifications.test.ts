// Stale notifications: changing the workday window, rest days or any notification toggle must cancel
// and reschedule everything already queued. Run end to end on a fake OS: the pace planner decides
// what should be queued, the queue reconciler decides what to cancel and schedule, and the fake OS
// holds exactly what was scheduled and not cancelled — with the settings each was scheduled under.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { notificationCopy } from '../../src/lib/notifications/copy.ts';
import { fingerprint, reconcileQueue, type NoticeSettings, type Queued } from '../../src/lib/notifications/queue.ts';
import { epochAt, localClock, plan, type DayFacts, type Ledger, type PaceBlock, type Planned } from '../../src/lib/pace/model.ts';

const DATE = '2026-12-02'; // a Wednesday (dow 3)
const at = (hhmm: string) => epochAt('UTC', DATE, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));

function day(restDays: readonly number[]): DayFacts {
  const t = (id: string, blockId: string, position: number) => ({ id, blockId, title: id, priority: 'main' as const, position, done: false });
  const blocks: PaceBlock[] = [
    { id: 'b1', title: 'Deep work', kind: 'study', start: '08:00', end: '08:40', position: 0, tasks: [t('t1', 'b1', 0), t('t2', 'b1', 1), t('t3', 'b1', 2)] },
    { id: 'b2', title: 'Practice', kind: 'study', start: '08:55', end: '09:35', position: 1, tasks: [t('t4', 'b2', 0), t('t5', 'b2', 1)] },
  ];
  return { date: DATE, restDay: restDays.includes(3), closed: false, blocks };
}

const base: NoticeSettings = { notificationsOn: true, snitch: true, sounds: true, zone: 'UTC', workdayStart: 8 * 60, workdayEnd: 18 * 60, restDays: [0] };

/** The phone: what the OS holds, and every cancel and schedule it was asked for. */
function phone() {
  let held: Queued[] = [];
  let ledger: Ledger = {};
  let planned: Planned[] = [];
  const log: { cancelled: string[]; scheduled: string[] }[] = [];
  return {
    held: () => held,
    log,
    /** The app re-plans with `s` at `now` (a settings save, a foreground, a tick). */
    replan(s: NoticeSettings, now: number) {
      const next = plan({ ledger, scheduled: planned, days: [day(s.restDays)], settings: { zone: s.zone, notificationsOn: s.notificationsOn, workdayStart: s.workdayStart, workdayEnd: s.workdayEnd }, now });
      ledger = next.ledger;
      planned = next.schedule;
      const fp = fingerprint(s);
      const change = reconcileQueue(held, s.notificationsOn ? next.schedule : [], fp, now);
      held = held.filter((q) => !change.cancel.includes(q.id));
      for (const id of change.schedule) {
        const p = next.schedule.find((x) => x.id === id)!;
        held = [...held.filter((q) => q.id !== id), { id, at: p.at, fp }];
      }
      log.push({ cancelled: change.cancel, scheduled: change.schedule });
      return change;
    },
  };
}

const minutesOf = (q: Queued) => localClock('UTC', q.at).minutes;
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const show = (qs: readonly Queued[]) => qs.map((q) => `${q.id}@${hhmm(minutesOf(q))}`).sort();

describe('stale notifications: a settings change rebuilds the whole queue', () => {
  test('the morning plan queues one nudge and one sweep, under today’s settings', () => {
    const p = phone();
    p.replan(base, at('07:30'));
    assert.deepEqual(show(p.held()), ['nudge:2026-12-02:1@08:34', 'sweep:2026-12-02@18:30']);
  });

  test('re-planning with nothing changed touches nothing (no churn)', () => {
    const p = phone();
    p.replan(base, at('07:30'));
    const c = p.replan(base, at('07:45'));
    assert.deepEqual([c.cancel, c.schedule], [[], []]);
  });

  test('changing the workday window cancels everything queued and reschedules it at the new times', () => {
    const p = phone();
    p.replan(base, at('07:30'));
    const before = p.held().map((q) => q.id);
    const c = p.replan({ ...base, workdayStart: 9 * 60, workdayEnd: 17 * 60 }, at('07:40'));
    assert.equal(c.replacedAll, true);
    assert.deepEqual(c.cancel.sort(), before.sort(), 'every queued notice was cancelled');
    assert.deepEqual(show(p.held()), ['nudge:2026-12-02:1@09:00', 'sweep:2026-12-02@17:30'], 'and rescheduled inside the new window');
    assert.ok(p.held().every((q) => q.fp === fingerprint({ ...base, workdayStart: 9 * 60, workdayEnd: 17 * 60 })), 'under the new settings');
  });

  test('making today a rest day cancels everything queued for it', () => {
    const p = phone();
    p.replan(base, at('07:30'));
    const c = p.replan({ ...base, restDays: [0, 3] }, at('07:40'));
    assert.equal(c.cancel.length, 2);
    assert.deepEqual(p.held(), []);
  });

  test('turning notifications off cancels everything; turning them back on queues it all again', () => {
    const p = phone();
    p.replan(base, at('07:30'));
    p.replan({ ...base, notificationsOn: false }, at('07:35'));
    assert.deepEqual(p.held(), [], 'nothing left queued');
    p.replan(base, at('07:40'));
    assert.deepEqual(show(p.held()), ['nudge:2026-12-02:1@08:34', 'sweep:2026-12-02@18:30'], 'all back');
  });

  test('turning the Snitch off reschedules every queued notice, so none still speaks in its voice', () => {
    const p = phone();
    p.replan(base, at('07:30'));
    const quiet = { ...base, snitch: false };
    const c = p.replan(quiet, at('07:40'));
    assert.equal(c.replacedAll, true);
    assert.equal(c.schedule.length, 2, 'same times, new voice: both rescheduled');
    assert.ok(p.held().every((q) => q.fp === fingerprint(quiet)), 'nothing queued under the old voice');
  });

  test('the Sounds toggle and a timezone change rebuild the queue too', () => {
    for (const change of [{ sounds: false }, { zone: 'Africa/Nairobi' }] as const) {
      const p = phone();
      p.replan(base, at('07:30'));
      const c = p.replan({ ...base, ...change }, at('07:40'));
      assert.equal(c.replacedAll, true, JSON.stringify(change));
      assert.ok(p.held().every((q) => q.fp === fingerprint({ ...base, ...change })));
    }
  });

  test('a queue written before this fix (no fingerprint) is treated as stale and replaced', () => {
    const legacy: Queued[] = [{ id: 'sweep:2026-12-02', at: at('18:30'), fp: '' }];
    const c = reconcileQueue(legacy, [{ id: 'sweep:2026-12-02', at: at('18:30') }], fingerprint(base), at('07:30'));
    assert.deepEqual([c.cancel, c.schedule, c.replacedAll], [['sweep:2026-12-02'], ['sweep:2026-12-02'], true]);
  });
});

describe('snitch_intensity = 0: no notification speaks in the Snitch’s voice', () => {
  const SNITCH_VOICE = /snitch|paperwork|attendance|filed|infraction|surveillance|ledger|on record/i;

  test('round, break and block alerts are Nimbus’s with the Snitch off', () => {
    for (const kind of ['roundEnd', 'breakEnd', 'blockEnd'] as const) {
      const off = notificationCopy.alert({ kind, round: 2, rounds: 3, block: 'Deep work' }, false);
      assert.doesNotMatch(`${off.title} ${off.body}`, SNITCH_VOICE, kind);
      const on = notificationCopy.alert({ kind, round: 2, rounds: 3, block: 'Deep work' }, true);
      assert.notEqual(on.body, off.body, `${kind}: the two voices differ`);
    }
  });

  test('the behind-pace nudge is Nimbus’s with the Snitch off; the sweep is always Nimbus’s', () => {
    const off = notificationCopy.nudge(false);
    assert.doesNotMatch(`${off.title} ${off.body}`, SNITCH_VOICE);
    const sweep = notificationCopy.sweep();
    assert.doesNotMatch(`${sweep.title} ${sweep.body}`, SNITCH_VOICE);
  });
});
