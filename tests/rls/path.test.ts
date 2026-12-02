// WP10 against a real Supabase (migration 14): a keystone ticks its stage with one celebration, the
// hand-judged stages tick by hand only, the weekly review offers no number without the history for
// it and the real factor with it, and the rescale applies once. A fresh anonymous user per run.
//
//   pnpm test:rls        (reads EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY from .env.local)
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import type { Database } from '../../shared/database.types.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const a = createClient<Database>(url ?? 'http://missing', anonKey ?? 'missing', opts);
const b = createClient<Database>(url ?? 'http://missing', anonKey ?? 'missing', opts);

interface Stage {
  id: string;
  title: string;
  completed_at: string | null;
  rule: 'milestones' | 'skill' | 'manual';
  milestones: string[];
}
interface Path {
  tracks: { id: string; destination: string; stages: Stage[] }[];
  milestones: { id: string; title: string; keystone: boolean; completed_at: string | null }[];
}
interface Pace {
  timed: number;
  needed: number;
  factor: number | null;
  applied: boolean;
}

async function setUp(c: typeof a, name: string) {
  const { data, error } = await c.auth.signInAnonymously();
  assert.ifError(error);
  const uid = data.user!.id;
  const goal = await c.from('goals').insert({ user_id: uid, raw_input: 'path test', title: `path-${name}` }).select('id').single();
  assert.ifError(goal.error);
  const plan = await c.rpc('fn_apply_template', { p_goal: goal.data.id, p_template: 'cloud_cert' });
  assert.ifError(plan.error);
  assert.ifError((await c.rpc('fn_start_plan', { p_plan: plan.data!.id })).error);
  return { uid, goalId: goal.data.id };
}
const path = async (c: typeof a) => (await c.rpc('fn_path')).data as unknown as Path;

describe('the Path and the weekly review (migration 14)', () => {
  let A = { uid: '', goalId: '' };
  let B = { uid: '', goalId: '' };

  before(async () => {
    assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
    A = await setUp(a, 'a');
    B = await setUp(b, 'b');
  });

  after(async () => {
    if (A.goalId) await a.from('goals').delete().eq('id', A.goalId);
    if (B.goalId) await b.from('goals').delete().eq('id', B.goalId);
    // The test account deletes itself, so a run leaves nothing behind in the project.
    await a.rpc('fn_delete_account');
    await a.auth.signOut();
    // The test account deletes itself, so a run leaves nothing behind in the project.
    await b.rpc('fn_delete_account');
    await b.auth.signOut();
  });

  test('a keystone milestone ticks its stage, pays once, and is celebrated once', async () => {
    const p = await path(a);
    const stage = p.tracks.flatMap((t) => t.stages).find((s) => s.rule === 'milestones' && s.milestones.length === 1)!;
    const r = await a.rpc('fn_complete_milestone', { p_milestone: stage.milestones[0]! });
    assert.ifError(r.error);
    assert.deepEqual((r.data as { stages: string[] }).stages, [stage.title]);
    const again = await a.rpc('fn_complete_milestone', { p_milestone: stage.milestones[0]! });
    assert.equal((again.data as { already?: boolean }).already, true);
    const cel = ((await a.rpc('fn_pending_celebrations')).data as { kind: string; payload: { stage: string } }[]).filter((c) => c.kind === 'stage');
    assert.deepEqual(cel.map((c) => c.payload.stage), [stage.title]);
    assert.ok((await path(a)).tracks.flatMap((t) => t.stages).find((s) => s.id === stage.id)?.completed_at, 'the path shows it done');
  });

  test('a hand-judged stage ticks by hand; a stage with a rule refuses', async () => {
    const stages = (await path(a)).tracks.flatMap((t) => t.stages);
    const manual = stages.find((s) => s.rule === 'manual' && !s.completed_at)!;
    const ok = await a.rpc('fn_complete_stage', { p_stage: manual.id });
    assert.ifError(ok.error);
    const ruled = stages.find((s) => s.rule === 'milestones' && !s.completed_at)!;
    assert.ok((await a.rpc('fn_complete_stage', { p_stage: ruled.id })).error, 'a stage with a rule ticks itself');
  });

  test('B cannot tick A’s milestones or stages, or see A’s path', async () => {
    const p = await path(a);
    const m = p.milestones.find((x) => !x.completed_at)!;
    const s = p.tracks.flatMap((t) => t.stages).find((x) => !x.completed_at)!;
    assert.ok((await b.rpc('fn_complete_milestone', { p_milestone: m.id })).error);
    assert.ok((await b.rpc('fn_complete_stage', { p_stage: s.id })).error);
    const theirs = await path(b);
    assert.ok(theirs.milestones.every((x) => x.id !== m.id), 'B’s path is B’s own');
    const adj = await b.from('pace_adjustments').select('id').eq('user_id', A.uid);
    assert.deepEqual(adj.data ?? [], []);
  });

  test('the weekly review: no factor without 20 timed tasks, the real one with them, a rescale once', async () => {
    const first = (await a.rpc('fn_weekly_review', {})).data as unknown as { pace: Pace; tasks_planned: number };
    assert.deepEqual(first.pace, { timed: 0, needed: 20, factor: null, applied: false });
    assert.ok((await a.rpc('fn_apply_rescale', {})).error, 'nothing to rescale without history');

    const day = await a.rpc('fn_generate_day', {});
    const block = await a.from('blocks').select('id').eq('day_plan_id', day.data!.id).neq('kind', 'break').order('position').limit(1).single();
    for (let i = 0; i < 22; i++) {
      const t = await a.from('tasks').insert({ user_id: A.uid, block_id: block.data!.id, title: `timed ${i}`, estimate_minutes: 20, position: 60 + i }).select('id').single();
      assert.ifError(t.error);
      assert.ifError((await a.rpc('fn_complete_task', { p_task: t.data.id, p_actual_minutes: 28 })).error);
      if (i === 15) {
        const mid = (await a.rpc('fn_weekly_review', {})).data as unknown as { pace: Pace };
        assert.equal(mid.pace.factor, null, 'at 16 timed tasks: still no number');
      }
    }
    const ready = (await a.rpc('fn_weekly_review', {})).data as unknown as { pace: Pace };
    assert.equal(ready.pace.timed, 22);
    assert.equal(Number(ready.pace.factor), 1.4, 'estimates run 40% optimistic');

    const r1 = await a.rpc('fn_apply_rescale', {});
    assert.ifError(r1.error);
    assert.equal(Number((r1.data as { factor: number }).factor), 1.4);
    const r2 = await a.rpc('fn_apply_rescale', {});
    assert.equal((r2.data as { already?: boolean }).already, true, 'a second tap the same week changes nothing');
    const after = (await a.rpc('fn_weekly_review', {})).data as unknown as { pace: Pace };
    assert.deepEqual([after.pace.applied, after.pace.timed, after.pace.factor], [true, 0, null], 'the count starts again');
    const forged = await a.from('pace_adjustments').insert({ user_id: A.uid, week_start: '2026-01-05', factor: 2 }).select();
    assert.ok(forged.error, 'a client cannot write an adjustment');
  });
});
