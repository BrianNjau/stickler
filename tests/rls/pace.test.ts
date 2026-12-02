// WP8 against a real Supabase (migration 13): sprints are real sessions, "move to tomorrow" lands
// in tomorrow's day ahead of the rotation, fn_pace ignores moved tasks, and calling it a day costs
// nothing. A fresh anonymous user per run, like day.test.ts.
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

const client = createClient<Database>(url ?? 'http://missing', anonKey ?? 'missing', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

interface Pace {
  total: number;
  done: number;
  behind: number;
  closed: boolean;
  rest_day: boolean;
}

async function dayTasks(uid: string, date: string) {
  const r = await client
    .from('tasks')
    .select('id, title, quest_item_id, deferred_to, carried_from, completed_at, block_id, blocks!inner(kind, day_plans!inner(local_date))')
    .eq('user_id', uid)
    .eq('blocks.day_plans.local_date', date);
  assert.ifError(r.error);
  return r.data;
}
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

describe('pace keeper, sprints and the sweep (migration 13)', () => {
  let uid = '';
  let goalId = '';
  let today = '';

  before(async () => {
    assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
    const { data, error } = await client.auth.signInAnonymously();
    assert.ifError(error);
    uid = data.user!.id;
    // Every day a working day, so "tomorrow" is tomorrow whatever weekday the suite runs on.
    assert.ifError((await client.from('user_settings').update({ rest_days: [] }).eq('user_id', uid)).error);
    const goal = await client.from('goals').insert({ user_id: uid, raw_input: 'pace test', title: 'pace-test' }).select('id').single();
    assert.ifError(goal.error);
    goalId = goal.data.id;
    const plan = await client.rpc('fn_apply_template', { p_goal: goalId, p_template: 'exam_prep' });
    assert.ifError(plan.error);
    const started = await client.rpc('fn_start_plan', { p_plan: plan.data!.id });
    assert.ifError(started.error);
    today = (started.data as { today: string }).today;
  });

  after(async () => {
    if (goalId) await client.from('goals').delete().eq('id', goalId);
    // The test account deletes itself, so a run leaves nothing behind in the project.
    await client.rpc('fn_delete_account');
    await client.auth.signOut();
  });

  test('a recovery sprint is one 20-minute round on its task, through fn_start_session', async () => {
    const t = (await dayTasks(uid, today)).find((x) => x.blocks.kind !== 'review')!;
    const s = await client.rpc('fn_start_session', { p_block: t.block_id, p_minutes: 20, p_task: t.id, p_intent: t.title });
    assert.ifError(s.error);
    assert.equal(s.data!.rounds_planned, 1);
    assert.equal(s.data!.round_minutes, 20);
    assert.equal(s.data!.sprint_task, t.id);
    assert.equal((Date.parse(s.data!.round_ends_at!) - Date.parse(s.data!.started_at)) / 60000, 20);
    const stop = await client.rpc('fn_stop_session', { p_session: s.data!.id });
    assert.ifError(stop.error);
  });

  test('moved to tomorrow: it leaves today’s pace and lands in tomorrow, once, ahead of the rotation', async () => {
    const before = (await client.rpc('fn_pace', {})).data as unknown as Pace;
    const open = (await dayTasks(uid, today)).filter((x) => !x.completed_at && x.blocks.kind !== 'review');
    const moving = open.slice(0, 2);
    const r = await client.rpc('fn_defer_tasks', { p_tasks: moving.map((m) => m.id) });
    assert.ifError(r.error);
    assert.deepEqual(r.data, { moved: 2, to: addDays(today, 1) });

    const after = (await client.rpc('fn_pace', {})).data as unknown as Pace;
    assert.equal(after.total, before.total - 2, 'moved tasks leave today’s pace');

    const replay = await client.rpc('fn_defer_tasks', { p_tasks: moving.map((m) => m.id) });
    assert.equal((replay.data as { moved: number }).moved, 0, 'a replayed move changes nothing');

    const tomorrow = await dayTasks(uid, addDays(today, 1));
    const landed = tomorrow.filter((x) => moving.some((m) => m.id === x.carried_from));
    assert.equal(landed.length, 2, 'both landed in tomorrow, exactly once');
    for (const m of moving.filter((x) => x.quest_item_id)) {
      assert.equal(tomorrow.filter((x) => x.quest_item_id === m.quest_item_id).length, 1, 'the rotation’s copy of the same quest was not left alongside it');
    }
  });

  test('call it a day: the day is closed and nothing is taken', async () => {
    const p0 = (await client.rpc('fn_player')).data as { xp: number; tokens: number; streak: number };
    const r = await client.rpc('fn_close_day', {});
    assert.ifError(r.error);
    const pace = (await client.rpc('fn_pace', {})).data as unknown as Pace;
    assert.equal(pace.closed, true);
    const p1 = (await client.rpc('fn_player')).data as { xp: number; tokens: number; streak: number };
    assert.deepEqual({ xp: p1.xp, tokens: p1.tokens, streak: p1.streak }, { xp: p0.xp, tokens: p0.tokens, streak: p0.streak });
  });
});
