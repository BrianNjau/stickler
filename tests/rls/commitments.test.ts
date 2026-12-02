// WP9 against a real Supabase (migrations 19–22): commitments, derived travel, the refit, the verdict
// and the cuts, and the Snitch's lack of jurisdiction, enforced by the server. One account for the
// whole file (anonymous sign-ins are rate-limited); each scenario uses its own future day, so the
// clock never matters.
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

let uid = '';
let home = '';
let office = '';
let today = '';
const plus = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

interface Impact {
  study_end_before: string | null;
  study_end_after: string | null;
  minutes_lost: number;
  legs: { to: string; depart: string; arrive: string; minutes: number; source: string }[];
  feasibility: { verdict: string; required_minutes: number; available_minutes: number; overflow_minutes: number; learned: { timed: number; factor: number | null } };
  lowest: { task_id: string; title: string } | null;
  block_id: string;
}

async function settings(s: Database['public']['Tables']['user_settings']['Update']) {
  assert.ifError((await c.from('user_settings').update(s).eq('user_id', uid)).error);
}
async function dayId(date: string) {
  const d = await c.from('day_plans').select('id').eq('user_id', uid).eq('local_date', date).single();
  assert.ifError(d.error);
  return d.data.id;
}
async function shape(date: string) {
  const b = await c.from('blocks').select('kind, start_local, end_local').eq('day_plan_id', await dayId(date)).order('position');
  assert.ifError(b.error);
  return b.data.map((x) => `${x.kind} ${x.start_local.slice(0, 5)}–${x.end_local.slice(0, 5)}`).join(', ');
}

before(async () => {
  assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
  const { data, error } = await c.auth.signInAnonymously();
  assert.ifError(error);
  uid = data.user!.id;
  await settings({ rest_days: [] });
  const h = await c.from('places').insert({ user_id: uid, label: 'Home', lat: -1.292066, lng: 36.821946, is_default_origin: true }).select('id').single();
  const o = await c.from('places').insert({ user_id: uid, label: 'Office', lat: -1.263, lng: 36.803 }).select('id').single();
  assert.ifError(h.error ?? o.error);
  home = h.data!.id;
  office = o.data!.id;
  assert.ifError((await c.from('travel_times').insert({ user_id: uid, from_place_id: office, to_place_id: home, minutes: 40 })).error);
  const g = await c.from('goals').insert({ user_id: uid, raw_input: 'Pass my theory test', title: 'Pass my theory test' }).select('id').single();
  assert.ifError(g.error);
  const p = await c.rpc('fn_apply_template', { p_goal: g.data.id, p_template: 'general_goal' });
  assert.ifError(p.error);
  const s = await c.rpc('fn_start_plan', { p_plan: p.data!.id });
  assert.ifError(s.error);
  today = (s.data as { today: string }).today;
});

after(async () => {
  if (uid) await c.rpc('fn_delete_account');
  await c.auth.signOut();
});

describe('a commitment added to a full day (migration 20)', () => {
  let impact: Impact;
  let date = '';

  test('dinner at 19:00: the drive home is derived, study makes room, and the cost is stated', async () => {
    date = plus(2);
    await settings({ workday_start: '08:00', workday_end: '19:30', daily_capacity_minutes: 600, default_travel_minutes: 30 });
    assert.ifError((await c.rpc('fn_add_commitment', { p_date: date, p_title: 'At the office', p_start: '08:30', p_place: office })).error);
    const r = await c.rpc('fn_add_commitment', { p_date: date, p_title: 'Cooking', p_start: '19:00', p_end: '19:45', p_place: home });
    assert.ifError(r.error);
    impact = r.data as unknown as Impact;
    console.log(`    ${await shape(date)}`);
    console.log(`    study ${impact.study_end_before} → ${impact.study_end_after}, ${impact.minutes_lost} min gone; offer: ${impact.lowest?.title}`);
    assert.ok(impact.study_end_after! <= '18:20', `study ends by 18:20, when the drive home leaves (${impact.study_end_after})`);
    assert.ok(impact.minutes_lost > 0, 'the minutes gone are stated');
    const leg = impact.legs.find((l) => l.to === 'Home')!;
    assert.deepEqual([leg.depart, leg.arrive, leg.minutes, leg.source], ['18:20', '19:00', 40, 'route'], 'derived from the user’s own route time');
    assert.ok(impact.lowest?.task_id, 'the lowest-priority task is offered, to drop or to move');
  });

  test('nothing overlaps, and no task sits in a commitment or a journey', async () => {
    const b = await c.from('blocks').select('id, kind, start_local, end_local, tasks(id)').eq('day_plan_id', await dayId(date)).order('start_local');
    assert.ifError(b.error);
    const spans = b.data.filter((x) => x.end_local > x.start_local);
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i]!.start_local >= spans[i - 1]!.end_local, `${spans[i - 1]!.kind} and ${spans[i]!.kind} overlap`);
    assert.ok(b.data.filter((x) => x.kind === 'commitment' || x.kind === 'commute').every((x) => x.tasks.length === 0));
  });

  test('the Snitch has no jurisdiction: no session, no XP, no task on a commitment or a journey', async () => {
    const blocks = await c.from('blocks').select('id, kind').eq('day_plan_id', await dayId(date)).in('kind', ['commitment', 'commute']);
    assert.ifError(blocks.error);
    assert.ok(blocks.data.length >= 3);
    for (const b of blocks.data) {
      const s = await c.rpc('fn_start_session', { p_block: b.id });
      assert.ok(s.error, `a session started on a ${b.kind}`);
      const x = await c.rpc('fn_complete_block', { p_block: b.id });
      assert.ok(x.error, `completing a ${b.kind} was accepted`);
      const t = await c.from('tasks').insert({ user_id: uid, block_id: b.id, title: 'x' });
      assert.ok(t.error, `a task went into a ${b.kind}`);
    }
    const ledger = await c.from('xp_ledger').select('id', { count: 'exact', head: true }).eq('user_id', uid);
    assert.equal(ledger.count, 0, 'not one XP for any of it');
  });

  test('the one-tap options work: move it to tomorrow', async () => {
    const r = await c.rpc('fn_defer_tasks', { p_tasks: [impact.lowest!.task_id] });
    assert.ifError(r.error);
    assert.equal((r.data as { moved: number }).moved, 1);
  });

  test('laying the day out again keeps the commitments; taking dinner off takes the drive with it', async () => {
    assert.ifError((await c.rpc('fn_generate_day', { p_date: date, p_force: true })).error);
    const kinds = await c.from('blocks').select('kind').eq('day_plan_id', await dayId(date)).in('kind', ['commitment', 'commute']);
    assert.equal(kinds.data?.length, 4);
    const r = await c.rpc('fn_remove_commitment', { p_block: impact.block_id });
    assert.ifError(r.error);
    assert.equal((r.data as unknown as Impact).legs.length, 1, 'only the morning leg is left');
  });
});

describe('the 45-minute drive (the WP9 acceptance test)', () => {
  test('a 45-minute drive plus three hours of tasks in a three-hour window: not possible, with cuts that make it fit', async () => {
    const date = plus(3);
    await settings({ workday_start: '09:00', workday_end: '12:00', daily_capacity_minutes: 180, default_travel_minutes: 45 });
    // the drive is the default 45 minutes: no route time of the user's own applies
    assert.ifError((await c.from('travel_times').delete().eq('user_id', uid)).error);
    const d = await c.rpc('fn_generate_day', { p_date: date });
    assert.ifError(d.error);
    const blocks = await c.from('blocks').select('id, kind').eq('day_plan_id', d.data!.id).order('position');
    // exactly three hours of tasks, whatever the template dealt
    assert.ifError((await c.from('tasks').delete().in('block_id', blocks.data!.map((b) => b.id))).error);
    const first = blocks.data!.find((b) => b.kind === 'study')!.id;
    for (const [title, minutes, priority] of [
      ['Read chapter 4', 60, 'boss'],
      ['Past paper, section B', 45, 'main'],
      ['Flashcards', 30, 'side'],
      ['Tidy the notes', 25, 'side'],
      ['Summary sheet', 20, 'main'],
    ] as const) {
      assert.ifError((await c.from('tasks').insert({ user_id: uid, block_id: first, title, estimate_minutes: minutes, priority })).error);
    }
    const r = await c.rpc('fn_add_commitment', { p_date: date, p_title: 'At the office', p_start: '09:45', p_place: office });
    assert.ifError(r.error);
    const f = (r.data as unknown as Impact).feasibility;
    console.log(`    ${await shape(date)} → ${f.verdict}: ${f.required_minutes} needed, ${f.available_minutes} available`);
    const leg = (r.data as unknown as Impact).legs[0]!;
    assert.deepEqual([leg.depart, leg.arrive, leg.minutes], ['09:00', '09:45', 45], 'a 45-minute drive');
    assert.equal(f.verdict, 'not_possible');
    const cuts = await c.rpc('fn_suggest_cuts', { p_date: date });
    assert.ifError(cuts.error);
    console.log(`    cuts: ${cuts.data!.map((x) => `${x.title} (${x.minutes})`).join(', ')}`);
    assert.ok(cuts.data!.length > 0 && !cuts.data!.some((x) => x.title === 'Read chapter 4'), 'lowest priority first; the boss task stays');
    assert.ifError((await c.rpc('fn_defer_tasks', { p_tasks: cuts.data!.map((x) => x.task_id) })).error);
    const again = await c.rpc('fn_feasibility', { p_date: date });
    assert.ifError(again.error);
    const v = again.data as { verdict: string; required_minutes: number; available_minutes: number };
    console.log(`    after the cuts: ${v.verdict}: ${v.required_minutes} of ${v.available_minutes}`);
    assert.notEqual(v.verdict, 'not_possible', 'the cuts make it fit');
  });

  test('the learned numbers are honest: no factor below 20 timed tasks', async () => {
    const f = await c.rpc('fn_feasibility', { p_date: plus(3) });
    const l = (f.data as { learned: { timed: number; needed: number; factor: number | null } }).learned;
    assert.equal(l.needed, 20);
    assert.equal(l.factor, null);
  });
});

describe('the real end of the day', () => {
  test('home by 18:15 with a 30-minute drive: the usable day ends at 17:45, and no study runs past it', async () => {
    const date = plus(4);
    await settings({ workday_start: '08:00', workday_end: '18:00', daily_capacity_minutes: 240, default_travel_minutes: 30 });
    assert.ifError((await c.rpc('fn_add_commitment', { p_date: date, p_title: 'At the office', p_start: '09:00', p_place: office })).error);
    assert.ifError((await c.rpc('fn_add_commitment', { p_date: date, p_title: 'Home', p_start: '18:15', p_place: home })).error);
    const d = await c.from('day_plans').select('usable_end').eq('id', await dayId(date)).single();
    assert.equal(d.data?.usable_end?.slice(0, 5), '17:45');
    const late = await c.from('blocks').select('id').eq('day_plan_id', await dayId(date)).in('kind', ['study', 'review', 'break']).gt('end_local', '17:45');
    assert.equal(late.data?.length, 0);
  });
});
