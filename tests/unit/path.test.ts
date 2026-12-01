import assert from 'node:assert/strict';
import { test } from 'node:test';

import { currentStage, destinations, openingDestination, paceOffer, parsePath, parseReview, type WeeklyReview } from '../../src/lib/path/model.ts';

const raw = {
  goal: { title: 'Cloud role', why: null },
  plan: { id: 'p', summary: 's', north_star: 'Optionality' },
  skills: [
    { key: 'cloud', label: 'Cloud' },
    { key: 'arch', label: 'Architecture' },
  ],
  tracks: [
    {
      id: 't1',
      key: 'credentials',
      title: 'Credentials',
      goal_line: 'Proof on paper',
      destination: 'role',
      stages: [
        { id: 's1', title: 'Associate', completed_at: '2026-11-01T00:00:00Z', rule: 'milestones', milestones: ['m1'] },
        { id: 's2', title: 'Architect', completed_at: null, rule: 'milestones', milestones: ['m2', 'm3'] },
        { id: 's3', title: 'Portfolio', completed_at: null, rule: 'skill', milestones: [], skill: 'arch', skill_need: 1500, skill_have: 340 },
        { id: 's4', title: 'Offer in hand', completed_at: null, rule: 'manual', milestones: [] },
      ],
    },
  ],
  milestones: [
    { id: 'm1', title: 'Associate cert', keystone: true, completed_at: '2026-11-01T00:00:00Z', xp: 500, tokens: 5, target_label: 'Oct' },
    { id: 'm2', title: 'Pro cert', keystone: true, completed_at: null, xp: 500, tokens: 5, target_label: 'Feb' },
    { id: 'm3', title: 'TOGAF', keystone: false, completed_at: null, xp: 300, tokens: 3, target_label: 'Mar' },
  ],
  week: { cloud: 320 },
};

test('fn_path parses into tracks, stages with their rules, and the milestone timeline', () => {
  const p = parsePath(raw)!;
  assert.equal(p.tracks.length, 1);
  const [s1, s2, s3, s4] = p.tracks[0]!.stages;
  assert.equal(s1!.done, true);
  assert.deepEqual(s2!.milestones.map((m) => m.title), ['Pro cert', 'TOGAF']);
  assert.deepEqual(s3!.skill, { key: 'arch', label: 'Architecture', need: 1500, have: 340 });
  assert.equal(s4!.rule, 'manual');
  assert.equal(p.tracks[0]!.done, 1);
  assert.deepEqual(p.week.map((w) => [w.label, w.xp]), [['Architecture', 0], ['Cloud', 320]], 'every plan skill, quietest first');
  assert.equal(parsePath({ plan: null }), null, 'no active plan');
});

test('both Endgame destinations are always there, even when no track feeds one', () => {
  const p = parsePath(raw)!;
  const [role, build] = destinations(p);
  assert.deepEqual([role.key, role.done, role.total], ['role', 1, 4]);
  assert.deepEqual([build.key, build.tracks.length, build.total, build.progress], ['build', 0, 0, 0]);
  assert.equal(openingDestination(p), 'role');
});

test('"You are here" is the first unfinished stage; a finished track has none', () => {
  const p = parsePath(raw)!;
  assert.equal(currentStage(p.tracks[0]!)?.id, 's2');
  const done = { ...p.tracks[0]!, stages: p.tracks[0]!.stages.map((s) => ({ ...s, done: true })) };
  assert.equal(currentStage(done), null);
});

const review = (pace: Partial<WeeklyReview['pace']>): WeeklyReview => ({
  ...parseReview({ from: '2026-11-25', to: '2026-12-01', pace: { timed: 0, needed: 20, factor: null, applied: false } }),
  pace: { timed: 0, needed: 20, factor: null, applied: false, ...pace },
});

test('the pace offer is honest: no number below 20 timed tasks, whatever the server sent', () => {
  assert.deepEqual(paceOffer(review({ timed: 7 })), { kind: 'notEnough', timed: 7, needed: 20 });
  assert.deepEqual(paceOffer(review({ timed: 19, factor: 1.6 })), { kind: 'notEnough', timed: 19, needed: 20 });
});

test('from 20 timed tasks: the real factor, as a percentage, one tap', () => {
  assert.deepEqual(paceOffer(review({ timed: 24, factor: 1.4 })), { kind: 'offer', factor: 1.4, percent: 40, direction: 'optimistic' });
  assert.deepEqual(paceOffer(review({ timed: 30, factor: 0.75 })), { kind: 'offer', factor: 0.75, percent: 25, direction: 'pessimistic' });
  assert.equal(paceOffer(review({ timed: 22, factor: 1.06 })).kind, 'onTheMoney', 'within 10%: nothing to rescale');
  assert.equal(paceOffer(review({ timed: 0, factor: null, applied: true })).kind, 'applied');
});
