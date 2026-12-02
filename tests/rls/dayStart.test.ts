// WP11.1 against a real Supabase (migration 18): a plan started early morning, mid-morning, late
// afternoon and after the workday window has closed gets a sane day and zero behind-pace every time;
// and the destination is stored on the goal and returned on the Path.
//
// The clock can't be moved on a hosted database, so each case moves the account instead: its profile
// timezone is set to an Etc/GMT zone where the local time *now* is the hour under test. One account
// for the whole file (anonymous sign-ins are rate-limited per hour); each case clears its days and
// starts a fresh plan.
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
const c = createClient<Database>(url ?? 'http://missing', anonKey ?? 'missing', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

/** An Etc/GMT zone where the local hour is `hour` right now (POSIX signs: Etc/GMT-3 is UTC+3). */
function zoneFor(hour: number): { zone: string; offset: number } {
  const utc = new Date().getUTCHours();
  let h = (((hour - utc) % 24) + 24) % 24;
  if (h > 14) h -= 24;
  return { zone: h === 0 ? 'Etc/GMT' : h > 0 ? `Etc/GMT-${h}` : `Etc/GMT+${-h}`, offset: h };
}
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** The local time in a whole-hour offset zone, in minutes past midnight. */
const localNow = (offset: number) => {
  const d = new Date(Date.now() + offset * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

const WINDOW_START = 8 * 60;
const WINDOW_END = 18 * 60;
const CAPACITY = 120;

let uid = '';
let goalId = '';

before(async () => {
  assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
  const { data, error } = await c.auth.signInAnonymously();
  assert.ifError(error);
  uid = data.user!.id;
  // The defaults, stated: an 08:00–18:00 window, two hours a day, every day a working day.
  assert.ifError(
    (await c.from('user_settings').update({ workday_start: '08:00', workday_end: '18:00', daily_capacity_minutes: CAPACITY, rest_days: [] }).eq('user_id', uid)).error,
  );
  const goal = await c.from('goals').insert({ user_id: uid, raw_input: 'Pass my theory test', title: 'Pass my theory test' }).select('id').single();
  assert.ifError(goal.error);
  goalId = goal.data.id;
});

after(async () => {
  // The test account deletes itself, so a run leaves nothing behind in the project.
  if (uid) await c.rpc('fn_delete_account');
  await c.auth.signOut();
});

describe('a day generated after its window has started begins now (migration 18)', () => {
  for (const [name, hour] of [
    ['early morning', 6],
    ['mid-morning', 10],
    ['late afternoon', 16],
    ['after the window closes', 21],
  ] as const) {
    test(`${name}: a sane day, and zero behind-pace`, async () => {
      const { zone, offset } = zoneFor(hour);
      // A brand-new start: no days yet, the account where it is `hour` o'clock now, a fresh plan.
      assert.ifError((await c.from('day_plans').delete().eq('user_id', uid)).error);
      assert.ifError((await c.from('profiles').update({ timezone: zone }).eq('id', uid)).error);
      const plan = await c.rpc('fn_apply_template', { p_goal: goalId, p_template: 'general_goal' });
      assert.ifError(plan.error);
      const before = localNow(offset);
      const started = await c.rpc('fn_start_plan', { p_plan: plan.data!.id });
      assert.ifError(started.error);
      const { today, tomorrow } = started.data as { today: string; tomorrow: string };

      const day = await c.from('day_plans').select('id, pace_from').eq('user_id', uid).eq('local_date', today).single();
      assert.ifError(day.error);
      const blocks = await c.from('blocks').select('kind, start_local, end_local').eq('day_plan_id', day.data.id).order('position');
      assert.ifError(blocks.error);
      const work = blocks.data.filter((b) => b.kind !== 'break');
      const minutes = work.reduce((m, b) => m + mins(b.end_local) - mins(b.start_local), 0);
      const shape = blocks.data.map((b) => `${b.kind} ${b.start_local.slice(0, 5)}–${b.end_local.slice(0, 5)}`).join(', ') || 'no blocks';
      console.log(`    ${name} (${zone}, local ${String(Math.floor(before / 60)).padStart(2, '0')}:${String(before % 60).padStart(2, '0')}): ${shape}`);

      // Sane in every case: inside the window, in order, never more than the capacity.
      assert.ok(blocks.data.every((b) => mins(b.start_local) >= WINDOW_START && mins(b.end_local) <= WINDOW_END), `inside the window: ${shape}`);
      assert.ok(blocks.data.every((b, i) => i === 0 || mins(b.start_local) >= mins(blocks.data[i - 1]!.end_local)), `in order: ${shape}`);
      assert.ok(minutes <= CAPACITY, `${minutes} focus minutes`);

      if (hour < 8) {
        assert.equal(work[0]?.start_local.slice(0, 5), '08:00', `the window hasn't begun: the day starts at 08:00 (${shape})`);
        assert.equal(minutes, CAPACITY, 'the whole capacity');
        assert.equal(day.data.pace_from, null);
      } else if (hour < 18) {
        const first = mins(work[0]!.start_local);
        assert.ok(first >= before && first - before <= 6, `the day starts now, not at 08:00 (${shape}, now ${before})`);
        assert.equal(minutes, Math.min(CAPACITY, WINDOW_END - first), `the capacity, fitted into the time left (${shape})`);
        assert.ok(day.data.pace_from, 'pace counts from when the day was laid out');
      } else {
        assert.equal(blocks.data.length, 0, `the window has closed: no blocks today (${shape})`);
      }

      const pace = await c.rpc('fn_pace', {});
      assert.ifError(pace.error);
      const p = pace.data as { behind: number; expected: number };
      assert.equal(p.behind, 0, `zero behind-pace (${JSON.stringify(p)})`);

      // Tomorrow is laid out normally, from the start of the window.
      const next = await c.from('day_plans').select('id').eq('user_id', uid).eq('local_date', tomorrow).single();
      assert.ifError(next.error);
      const t = await c.from('blocks').select('start_local').eq('day_plan_id', next.data.id).neq('kind', 'break').order('position').limit(1).single();
      assert.ifError(t.error);
      assert.equal(t.data.start_local.slice(0, 5), '08:00', 'tomorrow starts at 08:00');
    });
  }
});

describe('the destination (migration 18)', () => {
  test('stored on the goal, returned on the Path; a goal without one comes back without one, never invented', async () => {
    // This goal was made without a destination, like every goal before the question existed.
    const before = await c.rpc('fn_path');
    assert.ifError(before.error);
    const g0 = (before.data as { goal: { id: string; destination: string | null } }).goal;
    assert.equal(g0.id, goalId);
    assert.equal(g0.destination, null, 'nothing is made up');

    // Answered in place: it is the goal's, and the Path shows it.
    assert.ifError((await c.from('goals').update({ destination: 'A licence and my evenings back' }).eq('id', goalId)).error);
    const after = await c.rpc('fn_path');
    assert.equal((after.data as { goal: { destination: string } }).goal.destination, 'A licence and my evenings back');

    // Blank is not an answer.
    const blank = await c.from('goals').update({ destination: '   ' }).eq('id', goalId);
    assert.ok(blank.error, 'a blank destination is refused');
  });
});
