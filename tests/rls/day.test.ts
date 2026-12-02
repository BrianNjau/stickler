// The day generator against a real Supabase (migration 09): capacity drives the day, the review
// block is never empty, and a new account is not drowned in "rescue" tasks. A fresh anonymous user
// per run, like rls.test.ts.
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

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

async function today(uid: string) {
  const day = await client.rpc('fn_generate_day', {});
  assert.ifError(day.error);
  const r = await client
    .from('blocks')
    .select('kind, start_local, end_local, position, tasks(id, is_rescue)')
    .eq('day_plan_id', day.data!.id)
    .eq('user_id', uid)
    .order('position');
  assert.ifError(r.error);
  return r.data.map((b) => ({ kind: b.kind, start: b.start_local, end: b.end_local, mins: minutes(b.end_local) - minutes(b.start_local), tasks: b.tasks.length, rescue: b.tasks.filter((t) => t.is_rescue).length }));
}
const work = (bs: { kind: string; mins: number }[]) => bs.filter((b) => b.kind !== 'break').reduce((s, b) => s + b.mins, 0);
const show = (bs: Awaited<ReturnType<typeof today>>) => bs.map((b) => `${b.start.slice(0, 5)}–${b.end.slice(0, 5)} ${b.kind}(${b.tasks})`).join(' | ');

describe('the day generator (migration 09)', () => {
  let uid = '';
  let goalId = '';

  before(async () => {
    assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
    const { data, error } = await client.auth.signInAnonymously();
    assert.ifError(error);
    uid = data.user!.id;
    // These tests are about how a day fills its window, so the account lives where it is 05:00 now:
    // before every window below. (A day made once its window has begun starts from now instead:
    // migration 18, tests/rls/dayStart.test.ts.)
    const utc = new Date().getUTCHours();
    let h = (((5 - utc) % 24) + 24) % 24;
    if (h > 14) h -= 24;
    const zone = h === 0 ? 'Etc/GMT' : h > 0 ? `Etc/GMT-${h}` : `Etc/GMT+${-h}`;
    assert.ifError((await client.from('profiles').update({ timezone: zone }).eq('id', uid)).error);
    // A brand-new account: defaults are a 120-minute capacity, 08:00–18:00.
    const goal = await client.from('goals').insert({ user_id: uid, raw_input: 'day generator test', title: 'day-test' }).select('id').single();
    assert.ifError(goal.error);
    goalId = goal.data.id;
    const plan = await client.rpc('fn_apply_template', { p_goal: goalId, p_template: 'exam_prep' });
    assert.ifError(plan.error);
    const started = await client.rpc('fn_start_plan', { p_plan: plan.data!.id });
    assert.ifError(started.error);
  });

  after(async () => {
    if (goalId) await client.from('goals').delete().eq('id', goalId);
    // The test account deletes itself, so a run leaves nothing behind in the project.
    await client.rpc('fn_delete_account');
    await client.auth.signOut();
  });

  test('a 120-minute capacity produces a 120-minute day, inside the workday', async () => {
    const bs = await today(uid);
    console.log(`    120 min → ${show(bs)}`);
    assert.equal(work(bs), 120);
    assert.ok(bs[0]!.start.startsWith('08:00') && bs.at(-1)!.end <= '18:00');
  });

  test('other capacities and windows fit exactly too', async () => {
    for (const [cap, start, end, expected] of [
      [45, '09:00', '17:00', 45],
      [240, '08:00', '18:00', 240],
      [180, '19:00', '21:00', 120], // the window wins: two hours is two hours
    ] as const) {
      const s = await client.from('user_settings').update({ daily_capacity_minutes: cap, workday_start: start, workday_end: end }).eq('user_id', uid);
      assert.ifError(s.error);
      const r = await client.rpc('fn_generate_day', { p_force: true });
      assert.ifError(r.error);
      const bs = await today(uid);
      console.log(`    ${cap} min in ${start}–${end} → ${show(bs)}`);
      assert.equal(work(bs), expected, `${cap} in ${start}–${end}`);
      assert.ok(bs[0]!.start.startsWith(start) && bs.at(-1)!.end.slice(0, 5) <= end);
    }
    await client.from('user_settings').update({ daily_capacity_minutes: 120, workday_start: '08:00', workday_end: '18:00' }).eq('user_id', uid);
    await client.rpc('fn_generate_day', { p_force: true });
  });

  test('the review block is never empty, even with nothing to review', async () => {
    let bs = await today(uid);
    assert.ok(bs.every((b) => b.kind === 'break' || b.tasks > 0), `an empty block: ${show(bs)}`);

    // Take every review and practice quest out of the library, and lay the day out again.
    const retired = await client.from('quest_items').update({ retired_at: new Date().toISOString() }).eq('user_id', uid).in('kind', ['review', 'practice']).select('id');
    assert.ifError(retired.error);
    await client.rpc('fn_generate_day', { p_force: true });
    bs = await today(uid);
    console.log(`    no review/practice quests → ${show(bs)}`);
    assert.ok((bs.find((b) => b.kind === 'review')?.tasks ?? 0) > 0, 'the review block borrowed something');

    await client.from('quest_items').update({ retired_at: null }).in('id', retired.data!.map((q) => q.id));
    await client.rpc('fn_generate_day', { p_force: true });
  });

  test('a new account has no rescue tasks (it has no history to be behind on)', async () => {
    const bs = await today(uid);
    const n = bs.reduce((s, b) => s + b.rescue, 0);
    console.log(`    rescue tasks on a new account: ${n}`);
    assert.equal(n, 0);
  });
});
