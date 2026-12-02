// WP9: the Snitch has no jurisdiction over a commitment. No comment on cooking, going home, the gym
// or an errand, and none of his machinery — suspicion, the REC bar, infractions — can fire on one.
//
// His machinery only runs inside a focus session (suspicion and infractions are a session's; the REC
// bar is drawn only while one is watched). So the guarantee is: he has no lines for these events and
// the engine never picks him one; no session can start on a commitment or a journey (here, on the
// device; tests/rls/commitments.test.ts, on the server); Today never offers one as the block to
// start; and pace, nudges and the sweep never count one.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { LIBRARY, NIMBUS_STANDS_IN } from '../../src/content/lines.ts';
import { canTime, currentBlock, isFocusBlock, type DayBlock } from '../../src/lib/day/ops.ts';
import { pickLine, SNITCH_HAS_NO_SAY } from '../../src/lib/lines/engine.ts';
import { openTasks, paceAt, plan, sweepDue, type DayFacts, type PaceBlock } from '../../src/lib/pace/model.ts';

const COMMITMENTS = ['Cooking', 'Home', 'Gym', 'Collect Sam', 'Pharmacy run'];

const t = (id: string, blockId: string) => ({ id, blockId, title: id, priority: 'main' as const, position: 0, done: false });
/** A day with study, a journey home and dinner: all past by 20:00. */
const blocks: PaceBlock[] = [
  { id: 's1', title: 'Deep work', kind: 'study', start: '15:00', end: '16:00', position: 0, tasks: [t('a', 's1'), t('b', 's1')] },
  { id: 'tr', title: 'Travel to Home', kind: 'commute', start: '17:20', end: '18:00', position: 1, tasks: [] },
  { id: 'c1', title: 'Cooking', kind: 'commitment', start: '19:00', end: '19:45', position: 2, tasks: [] },
];

describe('the Snitch has no jurisdiction over a commitment', () => {
  test('he has no lines for any commitment or feasibility event', () => {
    const his = LIBRARY.filter((l) => l.persona === 'snitch' && SNITCH_HAS_NO_SAY.includes(l.event));
    assert.deepEqual(his, []);
    // and Nimbus speaks for every one of them
    for (const e of SNITCH_HAS_NO_SAY) assert.ok(LIBRARY.some((l) => l.persona === 'nimbus' && l.event === e), `Nimbus has nothing for ${e}`);
  });

  test('the engine never picks him one, whatever the library holds', () => {
    const planted = [...LIBRARY, { persona: 'snitch' as const, event: 'commitment_added' as const, tier: 1 as const, body: 'Cooking. Noted. Suspicious.' }];
    for (const e of SNITCH_HAS_NO_SAY) {
      for (const level of [0, 1, 2, 3]) {
        const r = pickLine(planted, [], 'snitch', e, { humourLevel: level, now: 0, vars: { time: '18:20', minutes: 40, factor: 1.4, count: 3 } });
        assert.equal(r.pick, null, `snitch.${e} at humour ${level}`);
      }
    }
  });

  test('none of his lines anywhere comments on a commitment', () => {
    const remarks = LIBRARY.filter((l) => l.persona === 'snitch' && /\b(cook\w*|dinner|gym|errand|going home|commute|commitment)\b/i.test(l.body)).map((l) => l.body);
    assert.deepEqual(remarks, []);
  });

  test('when he is switched off, no commitment event is handed to Nimbus as his stand-in either', () => {
    for (const e of SNITCH_HAS_NO_SAY) assert.equal(NIMBUS_STANDS_IN[e], undefined);
  });

  test('no session can start on a commitment or a journey: no suspicion, no REC bar, no infraction', () => {
    assert.equal(canTime('commitment'), false);
    assert.equal(canTime('commute'), false);
    assert.equal(canTime('study'), true);
    assert.equal(isFocusBlock('commitment'), false);
    assert.equal(isFocusBlock('commute'), false);
  });

  test('Today never offers a commitment or a journey as the block to start', () => {
    const day: DayBlock[] = blocks.map((b) => ({ ...b, completed: false, tasks: b.tasks.map((x) => ({ ...x, estimateMinutes: 30, skill: null, isReview: false, isRescue: false, parentTaskId: null })) }));
    for (const m of [17 * 60 + 30, 19 * 60 + 10, 21 * 60]) {
      const b = currentBlock(day, m);
      assert.ok(b && isFocusBlock(b.kind), `at ${m}: ${b?.kind}`);
    }
    assert.equal(currentBlock(day.filter((b) => !isFocusBlock(b.kind)), 19 * 60), null, 'a day of only commitments has nothing to start');
  });

  test('pace, the nudges and the sweep never count one: a commitment is never something to be behind on', () => {
    const withLife = paceAt(blocks, 20 * 60);
    const without = paceAt(blocks.filter((b) => b.kind === 'study'), 20 * 60);
    assert.deepEqual(withLife, without);
    assert.ok(openTasks(blocks).every((x) => x.block.kind === 'study'), 'the sweep’s top three come only from study');
    // a day of nothing but commitments: no nudge, no sweep
    const life: DayFacts = { date: '2026-12-03', restDay: false, closed: false, blocks: blocks.filter((b) => b.kind !== 'study') };
    const now = Date.parse('2026-12-03T06:00:00Z');
    const r = plan({ ledger: {}, scheduled: [], days: [life], settings: { zone: 'UTC', notificationsOn: true, workdayStart: 480, workdayEnd: 1080 }, now });
    assert.deepEqual(r.schedule, []);
    assert.equal(sweepDue(life, { zone: 'UTC', notificationsOn: true, workdayStart: 480, workdayEnd: 1080 }, Date.parse('2026-12-03T20:00:00Z')), false);
    void COMMITMENTS;
  });
});
