import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  applySessionOps,
  type SessionOp,
  formatClock,
  observedMs,
  project,
  readClock,
  roundPlan,
  stepEndRound,
  stepPause,
  stepResume,
  timeline,
  type SessionSnapshot,
} from '../../src/lib/timer/clock.ts';
import { createServerClock } from '../../src/lib/timer/serverClock.ts';

const MIN = 60_000;
const T0 = Date.parse('2026-12-01T09:30:00.000Z');
const BREAK = 3;
const at = (m: number) => T0 + m * MIN;

const session = (over: Partial<SessionSnapshot> = {}): SessionSnapshot => ({
  id: 's1',
  blockId: 'b1',
  state: 'running',
  roundIndex: 1,
  roundsPlanned: 3,
  roundMinutes: 23,
  roundEndsAt: new Date(at(23)).toISOString(),
  pausedAt: null,
  startedAt: new Date(T0).toISOString(),
  endedAt: null,
  pausedMs: 0,
  focusMs: 0,
  awayMs: 0,
  tripMs: 0,
  driftCount: 0,
  suspicion: 0,
  preflightPassed: true,
  sprintTaskId: null,
  ...over,
});

// ── the clock ───────────────────────────────────────────────────────────────────────────────

test('a block plan matches fn_start_session: 75 minutes is 3 rounds of 23', () => {
  assert.deepEqual(roundPlan(75, 25, 3), { rounds: 3, minutes: 23 });
  assert.deepEqual(roundPlan(20, 25, 3), { rounds: 1, minutes: 20 });
});

test('remaining time is round_ends_at minus now, nothing else', () => {
  const v = readClock(session(), at(8) + 22_000, BREAK);
  assert.equal(formatClock(v.remainingMs), '14:38');
  assert.equal(v.due, null);
  assert.equal(readClock(session(), at(23), BREAK).due, 'endRound');
});

test('killed mid-round, reopened 20 minutes later: the right round, the right second', () => {
  // Killed at +20; round 1 ended at +23, the break ran to +26, round 2 ends at +49. Reopened at +40.
  const s = project(session(), at(40), BREAK);
  assert.equal(s.state, 'running');
  assert.equal(s.roundIndex, 2);
  assert.equal(formatClock(readClock(s, at(40), BREAK).remainingMs), '09:00');
});

test('reopened mid-break: the break, anchored to when the round was due', () => {
  const s = project(session(), at(24), BREAK);
  assert.equal(s.state, 'break');
  assert.equal(formatClock(readClock(s, at(24), BREAK).remainingMs), '02:00');
});

test('reopened after the whole block: completed at the moment it was due', () => {
  const s = project(session(), at(300), BREAK);
  assert.equal(s.state, 'completed');
  assert.equal(s.endedAt, new Date(at(23 * 3 + 3 * 2)).toISOString());
});

test('ending a round is replay-safe: early or twice changes nothing', () => {
  assert.equal(stepEndRound(session(), at(10), BREAK).state, 'running');
  const once = stepEndRound(session(), at(23), BREAK, 1);
  assert.deepEqual(stepEndRound(once, at(23), BREAK, 1), once);
});

test('pause keeps exactly the time left; resume gives it back; paused time is not observed', () => {
  const paused = stepPause(session(), at(10));
  assert.equal(formatClock(readClock(paused, at(50), BREAK).remainingMs), '13:00');
  const resumed = stepResume(paused, at(50));
  assert.equal(formatClock(readClock(resumed, at(50), BREAK).remainingMs), '13:00');
  assert.equal(observedMs(resumed, at(50)), 10 * MIN);
});

test('the timeline: every round end and break end to come, for notifications', () => {
  const t = timeline(session(), at(5), BREAK).map((e) => [e.kind, e.round, (e.at - T0) / MIN]);
  assert.deepEqual(t, [
    ['roundEnd', 1, 23],
    ['breakEnd', 2, 26],
    ['roundEnd', 2, 49],
    ['breakEnd', 3, 52],
    ['blockEnd', 3, 75],
  ]);
  assert.deepEqual(timeline(stepPause(session(), at(5)), at(6), BREAK), [], 'a paused session schedules nothing');
});

// ── the server clock ────────────────────────────────────────────────────────────────────────

test('the server clock ignores a device clock changed mid-round', () => {
  let wall = T0;
  let mono = 1200; // the answer has just arrived
  const c = createServerClock({ wall: () => wall, mono: () => mono });
  c.sync(T0 + 90_000, 1000, 1200); // the server is 90 s ahead; 200 ms round trip, midpoint 1100
  assert.equal(c.now(), T0 + 90_000 + 100);
  wall += 3_600_000; // the user sets the phone an hour ahead
  mono += 5_000; // five real seconds pass
  assert.equal(c.now(), T0 + 90_000 + 100 + 5_000);
});

test('after a kill, the last measured skew corrects the wall clock until the next sync', () => {
  const first = createServerClock({ wall: () => T0, mono: () => 1000 });
  first.sync(T0 + 90_000, 1000, 1000);
  const skew = first.skew();
  const reopened = createServerClock({ wall: () => T0 + 60_000, mono: () => 5 });
  reopened.restore(skew);
  assert.equal(reopened.now(), T0 + 60_000 + 90_000);
});

// ── airplane mode: a round completed offline, then synced ──────────────────────────────────

test('a round completed offline shows as done before the server has heard, and pays once it lands', () => {
  const ops: SessionOp[] = [
    { op: 'sessionStart', id: 's1', blockId: 'b1', at: T0, rounds: 3, minutes: 23, preflight: true, skipped: false, intent: 'notes' },
    { op: 'sessionEndRound', sessionId: 's1', round: 1, at: at(23) },
    { op: 'sessionResume', sessionId: 's1', at: at(26) },
  ];
  const offline = applySessionOps(null, ops, BREAK)!;
  assert.equal(offline.state, 'running');
  assert.equal(offline.roundIndex, 2);
  assert.equal(offline.roundEndsAt, new Date(at(49)).toISOString());
  // Reconnected: the server's copy (after the same calls) plus nothing pending is the same session.
  const server = stepResume(stepEndRound(session(), at(23), BREAK, 1), at(26));
  assert.deepEqual(applySessionOps(server, [], BREAK), { ...offline, suspicion: server.suspicion });
  // A replayed start does not reset a session the server already has.
  assert.equal(applySessionOps(server, [ops[0]!], BREAK)!.roundIndex, 2);
});

test('a recovery sprint is a real session: one 20-minute round, tied to its task, ending once', () => {
  const start: SessionOp = { op: 'sessionStart', id: 's9', blockId: 'b1', at: T0, rounds: 1, minutes: 20, preflight: false, skipped: false, intent: 'Task t5', sprintTask: 't5' };
  const s = applySessionOps(null, [start], BREAK)!;
  assert.equal(s.sprintTaskId, 't5');
  assert.equal(s.roundsPlanned, 1);
  assert.equal(readClock(s, at(5), BREAK).remainingMs, 15 * MIN);
  assert.deepEqual(timeline(s, at(5), BREAK).map((e) => [e.kind, (e.at - T0) / MIN]), [['blockEnd', 20]], 'one alert, when the sprint ends');
  assert.equal(project(s, at(21), BREAK).state, 'completed', 'no break, no second round');
});

test('drifts and receipts move suspicion; the Snitch is driven by what happened, not a timer', () => {
  const s = applySessionOps(
    session(),
    [
      { op: 'interruption', id: 'i1', sessionId: 's1', kind: 'drift', awayMs: 42_000, source: null, note: null },
      { op: 'receipt', id: 'r1', sessionId: 's1', body: 'Aurora fails over in 30 s', source: 'docs' },
      { op: 'interruption', id: 'i2', sessionId: 's1', kind: 'attention_check', awayMs: 0, source: 'no', note: null },
    ],
    BREAK,
  )!;
  assert.equal(s.suspicion, 25 - 10 + 3);
  assert.equal(s.driftCount, 1);
  assert.equal(s.awayMs, 42_000);
});
