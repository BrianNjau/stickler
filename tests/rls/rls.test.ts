// RLS smoke test: two real users against a real Supabase. User A must never read, change or create
// user B's profiles, user_settings or goals rows — nor B's plan: plans, tracks, stages, milestones
// and quest_items (each user's plan is made by fn_apply_template, as the app does) — nor B's day:
// day_plans, blocks and tasks (laid out by fn_start_plan, as "Start this plan" does), including
// through the RPCs that act on them.
//
// It fails if a policy is removed, in either direction:
//  - RLS disabled on a table → A can see B's rows → the "cannot read" tests fail.
//  - The "own …" policy dropped (RLS still on) → A can't see their OWN row → the "own rows" test fails.
//
// Users are anonymous sign-ins: two genuine auth.users rows with their own JWTs, no inbox and no
// service-role key needed. Requires "Allow anonymous sign-ins" (dashboard) / enable_anonymous_sign_ins
// (supabase/config.toml).
//
//   pnpm test:rls                    reads EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY from .env.local
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… pnpm test:rls       (CI: the local stack)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import type { Database } from '../../shared/database.types.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

const makeClient = (u: string, k: string) =>
  createClient<Database>(u, k, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
type Client = ReturnType<typeof makeClient>;
interface Actor {
  name: string;
  client: Client;
  id: string;
  goalId: string;
  planId: string;
  blockId: string;
  taskId: string;
}

const PLAN_TABLES = ['plans', 'tracks', 'stages', 'milestones', 'quest_items'] as const;
type PlanTable = (typeof PLAN_TABLES)[number];

async function signUp(name: string): Promise<Actor> {
  assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
  const client = makeClient(url, anonKey);
  const { data, error } = await client.auth.signInAnonymously();
  assert.ifError(error ? new Error(`${name}: anonymous sign-in failed — ${error.message}`) : null);
  const id = data.user!.id;
  const goal = await client
    .from('goals')
    .insert({ user_id: id, raw_input: `RLS smoke test (${name})`, title: `rls-${name}` })
    .select('id')
    .single();
  assert.ifError(goal.error);
  const plan = await client.rpc('fn_apply_template', { p_goal: goal.data.id, p_template: 'exam_prep' });
  assert.ifError(plan.error);
  const started = await client.rpc('fn_start_plan', { p_plan: plan.data!.id });
  assert.ifError(started.error);
  const task = await client.from('tasks').select('id, block_id').eq('user_id', id).limit(1).single();
  assert.ifError(task.error);
  return { name, client, id, goalId: goal.data.id, planId: plan.data!.id, blockId: task.data.block_id, taskId: task.data.id };
}

describe('RLS: users only ever touch their own rows', () => {
  let a: Actor;
  let b: Actor;

  before(async () => {
    a = await signUp('A');
    b = await signUp('B');
    assert.notEqual(a.id, b.id);
  });

  after(async () => {
    for (const actor of [a, b]) {
      if (!actor) continue;
      // Cascades to the plan, tracks, stages, milestones and quest_items.
      await actor.client.from('goals').delete().eq('id', actor.goalId);
      // The test account deletes itself, so a run leaves nothing behind in the project.
      await actor.client.rpc('fn_delete_account');
      await actor.client.auth.signOut();
    }
  });

  test('each user can read their own profile, settings and goal', async () => {
    for (const me of [a, b]) {
      const p = await me.client.from('profiles').select('id').eq('id', me.id);
      const s = await me.client.from('user_settings').select('user_id').eq('user_id', me.id);
      const g = await me.client.from('goals').select('id').eq('id', me.goalId);
      assert.ifError(p.error ?? s.error ?? g.error);
      assert.equal(p.data?.length, 1, `${me.name} should see own profile (policy "own profile")`);
      assert.equal(s.data?.length, 1, `${me.name} should see own settings (policy "own settings")`);
      assert.equal(g.data?.length, 1, `${me.name} should see own goal (policy "own goals")`);
    }
  });

  test("A cannot read B's profile", async () => {
    const r = await a.client.from('profiles').select('*').eq('id', b.id);
    assert.ifError(r.error);
    assert.deepEqual(r.data, []);
    const all = await a.client.from('profiles').select('id');
    assert.ok(all.data?.every((row) => row.id === a.id), 'an unfiltered read returns only A');
  });

  test("A cannot read B's user_settings", async () => {
    const r = await a.client.from('user_settings').select('*').eq('user_id', b.id);
    assert.ifError(r.error);
    assert.deepEqual(r.data, []);
    const all = await a.client.from('user_settings').select('user_id');
    assert.ok(all.data?.every((row) => row.user_id === a.id), 'an unfiltered read returns only A');
  });

  test("A cannot read B's goals", async () => {
    const r = await a.client.from('goals').select('*').eq('user_id', b.id);
    assert.ifError(r.error);
    assert.deepEqual(r.data, []);
    const all = await a.client.from('goals').select('user_id');
    assert.ok(all.data?.every((row) => row.user_id === a.id), 'an unfiltered read returns only A');
  });

  test("A cannot change B's settings or profile", async () => {
    const s = await a.client.from('user_settings').update({ snitch_intensity: 0 }).eq('user_id', b.id).select();
    const p = await a.client.from('profiles').update({ display_name: 'pwned' }).eq('id', b.id).select();
    assert.deepEqual(s.data ?? [], [], 'update reached B’s settings');
    assert.deepEqual(p.data ?? [], [], 'update reached B’s profile');
    const check = await b.client.from('user_settings').select('snitch_intensity').eq('user_id', b.id).single();
    assert.equal(check.data?.snitch_intensity, 2, 'B’s settings are untouched');
  });

  test("A cannot create or delete B's goals", async () => {
    const ins = await a.client.from('goals').insert({ user_id: b.id, raw_input: 'forged', title: 'forged' }).select();
    assert.ok(ins.error, 'insert with someone else’s user_id must be rejected');
    const del = await a.client.from('goals').delete().eq('id', b.goalId).select();
    assert.deepEqual(del.data ?? [], []);
    const still = await b.client.from('goals').select('id').eq('id', b.goalId);
    assert.equal(still.data?.length, 1, 'B’s goal survived');
  });

  // ── WP2: the plan tables ───────────────────────────────────────────────────────────────────

  /** All of one user's rows in a plan table, read as `viewer`. */
  const rowsOf = async (viewer: Actor, table: PlanTable, owner: Actor) =>
    table === 'plans'
      ? viewer.client.from('plans').select('id, user_id').eq('id', owner.planId)
      : table === 'stages'
        ? viewer.client.from('stages').select('id, user_id').eq('user_id', owner.id)
        : viewer.client.from(table).select('id, user_id').eq('plan_id', owner.planId);

  test('each user can read their own plan, tracks, stages, milestones and quests', async () => {
    for (const me of [a, b]) {
      for (const table of PLAN_TABLES) {
        const r = await rowsOf(me, table, me);
        assert.ifError(r.error);
        assert.ok((r.data?.length ?? 0) > 0, `${me.name} should see own ${table} (policy "own …")`);
      }
    }
  });

  for (const table of PLAN_TABLES) {
    test(`A cannot read B's ${table}`, async () => {
      const r = await rowsOf(a, table, b);
      assert.ifError(r.error);
      assert.deepEqual(r.data, [], `A could read B's ${table}`);
      const all = await a.client.from(table).select('user_id');
      assert.ok(all.data?.every((row) => row.user_id === a.id), `an unfiltered ${table} read returns only A`);
    });
  }

  test("A cannot change or delete B's plan rows", async () => {
    const stage = await b.client.from('stages').select('id, title').eq('user_id', b.id).limit(1).single();
    const quest = await b.client.from('quest_items').select('id, estimate_minutes').eq('plan_id', b.planId).limit(1).single();
    assert.ifError(stage.error ?? quest.error);

    const s = await a.client.from('stages').update({ title: 'pwned' }).eq('id', stage.data!.id).select();
    const q = await a.client.from('quest_items').update({ estimate_minutes: 240 }).eq('id', quest.data!.id).select();
    const p = await a.client.from('plans').update({ is_active: false }).eq('id', b.planId).select();
    const d = await a.client.from('milestones').delete().eq('plan_id', b.planId).select();
    for (const [what, r] of [['stage', s], ['quest', q], ['plan', p], ['milestones', d]] as const) {
      assert.deepEqual(r.data ?? [], [], `A's write reached B's ${what}`);
    }

    const still = await b.client.from('stages').select('title').eq('id', stage.data!.id).single();
    assert.equal(still.data?.title, stage.data!.title, 'B’s stage is untouched');
    const ms = await b.client.from('milestones').select('id').eq('plan_id', b.planId);
    assert.ok((ms.data?.length ?? 0) > 0, 'B’s milestones survived');
  });

  test("A cannot add rows to B's account or apply a template to B's goal", async () => {
    const ins = await a.client.from('quest_items').insert({ user_id: b.id, plan_id: b.planId, title: 'forged', kind: 'learn' }).select();
    assert.ok(ins.error, 'a quest owned by someone else must be rejected');
    const tpl = await a.client.rpc('fn_apply_template', { p_goal: b.goalId, p_template: 'exam_prep' });
    assert.ok(tpl.error, 'fn_apply_template must refuse a goal that is not yours');
    const plans = await b.client.from('plans').select('id').eq('goal_id', b.goalId);
    assert.equal(plans.data?.length, 1, 'no plan was created on B’s goal');
  });

  // ── WP3a: the day — day_plans, blocks, tasks ───────────────────────────────────────────────

  const DAY_TABLES = ['day_plans', 'blocks', 'tasks'] as const;

  test('each user can read their own day, blocks and tasks', async () => {
    for (const me of [a, b]) {
      for (const table of DAY_TABLES) {
        const r = await me.client.from(table).select('user_id').eq('user_id', me.id);
        assert.ifError(r.error);
        assert.ok((r.data?.length ?? 0) > 0, `${me.name} should see own ${table}`);
      }
    }
  });

  for (const table of DAY_TABLES) {
    test(`A cannot read B's ${table}`, async () => {
      const r = await a.client.from(table).select('user_id').eq('user_id', b.id);
      assert.ifError(r.error);
      assert.deepEqual(r.data, [], `A could read B's ${table}`);
      const all = await a.client.from(table).select('user_id');
      assert.ok(all.data?.every((row) => row.user_id === a.id), `an unfiltered ${table} read returns only A`);
    });
  }

  test("A cannot change, tick or delete B's tasks and blocks", async () => {
    const before = await b.client.from('tasks').select('title, priority, completed_at').eq('id', b.taskId).single();
    assert.ifError(before.error);

    const upd = await a.client.from('tasks').update({ title: 'pwned', priority: 'boss' }).eq('id', b.taskId).select();
    const blk = await a.client.from('blocks').update({ title: 'pwned' }).eq('id', b.blockId).select();
    const delT = await a.client.from('tasks').delete().eq('id', b.taskId).select();
    const delB = await a.client.from('blocks').delete().eq('id', b.blockId).select();
    for (const [what, r] of [['task update', upd], ['block update', blk], ['task delete', delT], ['block delete', delB]] as const) {
      assert.deepEqual(r.data ?? [], [], `A's ${what} reached B`);
    }

    const tick = await a.client.rpc('fn_complete_task', { p_task: b.taskId });
    assert.ok(tick.error, 'fn_complete_task must refuse a task that is not yours');
    const split = await a.client.rpc('fn_split_task', {
      p_task: b.taskId,
      p_parts: [
        { id: '00000000-0000-4000-8000-00000000a001', title: 'x', minutes: 5, priority: 'side' },
        { id: b.taskId, title: 'x', minutes: 5, priority: 'side' },
        { id: '00000000-0000-4000-8000-00000000a003', title: 'x', minutes: 5, priority: 'side' },
      ],
    });
    assert.ok(split.error, 'fn_split_task must refuse a task that is not yours');

    const after = await b.client.from('tasks').select('title, priority, completed_at').eq('id', b.taskId).single();
    assert.deepEqual(after.data, before.data, 'B’s task is untouched');
    const blockStill = await b.client.from('blocks').select('id').eq('id', b.blockId);
    assert.equal(blockStill.data?.length, 1, 'B’s block survived');
  });

  test("A cannot file a task under B's block, or a block under B's day (even as A)", async () => {
    const task = await a.client.from('tasks').insert({ user_id: a.id, block_id: b.blockId, title: 'smuggled' }).select();
    assert.ok(task.error, 'a task in someone else’s block must be rejected');
    const day = await b.client.from('blocks').select('day_plan_id').eq('id', b.blockId).single();
    const block = await a.client
      .from('blocks')
      .insert({ user_id: a.id, day_plan_id: day.data!.day_plan_id, title: 'smuggled', start_local: '06:00', end_local: '06:30' })
      .select();
    assert.ok(block.error, 'a block in someone else’s day must be rejected');
    const moved = await a.client.from('tasks').update({ block_id: b.blockId }).eq('id', a.taskId).select();
    assert.ok(moved.error || (moved.data ?? []).length === 0, 'moving your own task into someone else’s block must be rejected');
  });

  test("A cannot start B's plan or park a thought under B's tangent id", async () => {
    const start = await a.client.rpc('fn_start_plan', { p_plan: b.planId });
    assert.ok(start.error, 'fn_start_plan must refuse a plan that is not yours');
    const mine = await b.client.rpc('fn_park_tangent', { p_body: 'B’s thought', p_id: '00000000-0000-4000-8000-00000000b0b0' });
    assert.ifError(mine.error);
    const theirs = await a.client.rpc('fn_park_tangent', { p_body: 'A’s thought', p_id: '00000000-0000-4000-8000-00000000b0b0' });
    assert.ok(theirs.error, 'parking under another user’s tangent id must fail (and pay nothing)');
    const t = await b.client.from('tangents').select('body').eq('id', '00000000-0000-4000-8000-00000000b0b0').single();
    assert.equal(t.data?.body, 'B’s thought');
    await b.client.from('tangents').delete().eq('id', '00000000-0000-4000-8000-00000000b0b0');
  });

  // ── WP3b: every parent foreign key belongs to you (migration 10) ──────────────────────────
  // A row filed as A but hung off B's parent is the hole WP3a found in tasks/blocks. Each table
  // below must refuse it, and the session RPCs must refuse B's session.

  describe('parent rows must be your own', () => {
    let bSession = '';
    let bQuest = '';
    let bTrack = '';
    let bDay = '';
    let bPlace = '';
    let bLine = '';
    let aDay = '';
    let aSession = '';

    before(async () => {
      const s = await b.client.rpc('fn_start_session', { p_block: b.blockId });
      assert.ifError(s.error);
      bSession = s.data!.id;
      const mine = await a.client.rpc('fn_start_session', { p_block: a.blockId });
      assert.ifError(mine.error);
      aSession = mine.data!.id;
      const q = await b.client.from('quest_items').select('id').eq('user_id', b.id).limit(1).single();
      const t = await b.client.from('tracks').select('id').eq('user_id', b.id).limit(1).single();
      const d = await b.client.from('day_plans').select('id').eq('user_id', b.id).limit(1).single();
      const ad = await a.client.from('day_plans').select('id').eq('user_id', a.id).limit(1).single();
      const p = await b.client.from('places').insert({ user_id: b.id, label: 'Home', lat: 1, lng: 1 }).select('id').single();
      const l = await b.client.from('character_lines').insert({ persona: 'nimbus', event: 'joke', body: 'B only', source: 'user', user_id: b.id }).select('id').single();
      for (const r of [q, t, d, ad, p, l]) assert.ifError(r.error);
      [bQuest, bTrack, bDay, aDay, bPlace, bLine] = [q.data!.id, t.data!.id, d.data!.id, ad.data!.id, p.data!.id, l.data!.id];
    });

    after(async () => {
      await b.client.rpc('fn_stop_session', { p_session: bSession });
      await a.client.rpc('fn_stop_session', { p_session: aSession });
      await b.client.from('places').delete().eq('id', bPlace);
      await b.client.from('character_lines').delete().eq('id', bLine);
    });

    const forged = (): [string, () => PromiseLike<{ error: unknown }>][] => [
      ['plans → B’s goal', () => a.client.from('plans').insert({ user_id: a.id, goal_id: b.goalId, version: 9 })],
      ['tracks → B’s plan', () => a.client.from('tracks').insert({ user_id: a.id, plan_id: b.planId, key: 'x', title: 'x' })],
      ['stages → B’s track', () => a.client.from('stages').insert({ user_id: a.id, track_id: bTrack, title: 'x' })],
      ['milestones → B’s plan', () => a.client.from('milestones').insert({ user_id: a.id, plan_id: b.planId, title: 'x' })],
      ['quest_items → B’s plan', () => a.client.from('quest_items').insert({ user_id: a.id, plan_id: b.planId, title: 'x' })],
      ['quest_coverage → B’s quest', () => a.client.from('quest_coverage').insert({ user_id: a.id, quest_item_id: bQuest })],
      ['day_plans → B’s plan', () => a.client.from('day_plans').insert({ user_id: a.id, plan_id: b.planId, local_date: '2031-01-01', timezone: 'UTC' })],
      ['tasks → B’s quest', () => a.client.from('tasks').insert({ user_id: a.id, block_id: a.blockId, title: 'x', quest_item_id: bQuest })],
      ['tasks → B’s parent task', () => a.client.from('tasks').insert({ user_id: a.id, block_id: a.blockId, title: 'x', parent_task_id: b.taskId })],
      ['focus_sessions → B’s block', () => a.client.from('focus_sessions').insert({ user_id: a.id, block_id: b.blockId })],
      ['interruptions → B’s session', () => a.client.from('interruptions').insert({ user_id: a.id, session_id: bSession, kind: 'drift' })],
      ['receipts → B’s session', () => a.client.from('receipts').insert({ user_id: a.id, session_id: bSession, body: 'x' })],
      ['tangents → B’s task', () => a.client.from('tangents').insert({ user_id: a.id, body: 'x', promoted_task_id: b.taskId })],
      ['line_history → B’s private line', () => a.client.from('line_history').insert({ user_id: a.id, line_id: bLine })],
      ['commute_legs → B’s day', () => a.client.from('commute_legs').insert({ user_id: a.id, day_plan_id: bDay, depart_local: '08:00' })],
      ['commute_legs → B’s place', () => a.client.from('commute_legs').insert({ user_id: a.id, day_plan_id: aDay, from_place_id: bPlace, depart_local: '08:00' })],
    ];

    test('A cannot hang a row off any of B’s parents, in any table', async () => {
      for (const [what, attempt] of forged()) {
        const r = await attempt();
        assert.ok(r.error, `accepted: ${what}`);
      }
    });

    test('A can still write rows under A’s own parents', async () => {
      const i = await a.client.from('interruptions').insert({ user_id: a.id, session_id: aSession, kind: 'pause' }).select('id').single();
      assert.ifError(i.error);
      const t = await a.client.from('tangents').insert({ user_id: a.id, body: 'mine', promoted_task_id: a.taskId }).select('id').single();
      assert.ifError(t.error);
      await a.client.from('tangents').delete().eq('id', t.data!.id);
    });

    test('A cannot read B’s session, interruptions or receipts', async () => {
      await b.client.rpc('fn_log_interruption', { p_session: bSession, p_kind: 'drift', p_away_ms: 1000 });
      for (const table of ['focus_sessions', 'interruptions', 'receipts'] as const) {
        const r = await a.client.from(table).select('user_id').eq('user_id', b.id);
        assert.ifError(r.error);
        assert.deepEqual(r.data, [], `A could read B's ${table}`);
      }
    });

    test('the session RPCs refuse B’s session', async () => {
      const calls = [
        ['fn_end_round', a.client.rpc('fn_end_round', { p_session: bSession })],
        ['fn_pause_session', a.client.rpc('fn_pause_session', { p_session: bSession })],
        ['fn_resume_round', a.client.rpc('fn_resume_round', { p_session: bSession })],
        ['fn_stop_session', a.client.rpc('fn_stop_session', { p_session: bSession })],
        ['fn_log_interruption', a.client.rpc('fn_log_interruption', { p_session: bSession, p_kind: 'drift' })],
        ['fn_log_receipt', a.client.rpc('fn_log_receipt', { p_session: bSession, p_body: 'learned a thing' })],
        ['fn_start_session on B’s block', a.client.rpc('fn_start_session', { p_block: b.blockId })],
        ['fn_complete_block on B’s block', a.client.rpc('fn_complete_block', { p_block: b.blockId })],
      ] as const;
      for (const [name, call] of calls) assert.ok((await call).error, `${name} accepted B’s session`);
      const still = await b.client.from('focus_sessions').select('state, drift_count').eq('id', bSession).single();
      assert.equal(still.data?.state, 'running', 'B’s session is untouched');
      assert.equal(still.data?.drift_count, 1, 'only B’s own drift is on it');
    });
  });

  // ── WP4 + WP6: the derived totals, celebrations, the crate (migration 11) ──────────────────

  test('the totals views (XP, skills, tokens) show only your own rows', async () => {
    // B earns something, so there is a row of B's to leak.
    await b.client.rpc('fn_start_session', { p_block: b.blockId, p_preflight: true });
    await b.client.rpc('fn_complete_block', { p_block: b.blockId });
    for (const view of ['v_xp_totals', 'v_skill_xp', 'v_token_balance'] as const) {
      const theirs = await a.client.from(view).select('user_id').eq('user_id', b.id);
      assert.ifError(theirs.error);
      assert.deepEqual(theirs.data, [], `A could read B's ${view}`);
      const all = await a.client.from(view).select('user_id');
      assert.ok(all.data?.every((row) => row.user_id === a.id), `an unfiltered ${view} read returns only A`);
    }
  });

  test('celebrations: only your own, never forged, never acknowledged for someone else', async () => {
    const bPending = await b.client.rpc('fn_pending_celebrations');
    assert.ifError(bPending.error);
    const bIds = (bPending.data as { id: string }[]).map((c) => c.id);
    assert.ok(bIds.length > 0, 'B has something to celebrate');
    const read = await a.client.from('celebrations').select('id').in('id', bIds);
    assert.deepEqual(read.data ?? [], [], 'A could read B’s celebrations');
    const forged = await a.client.from('celebrations').insert({ user_id: a.id, kind: 'level', key: 'level:99' }).select();
    assert.ok(forged.error, 'a client must not be able to write a celebration');
    const acked = await a.client.rpc('fn_ack_celebrations', { p_ids: bIds });
    assert.equal(acked.data, 0, 'A acknowledged none of B’s');
    const still = await b.client.rpc('fn_pending_celebrations');
    assert.equal((still.data as unknown[]).length, bIds.length, 'B’s celebrations are still waiting for B');
  });

  test('A cannot claim with B’s claim id, read B’s claims, or write B’s rewards', async () => {
    // New accounts start with no rewards (16_ready.sql): B adds one, as a user would.
    assert.ifError((await b.client.from('rewards').insert({ user_id: b.id, label: 'B’s reward' }).select('id')).error);
    const claimId = randomUUID(); // fresh per run: claim ids are global, and a used one stays its owner's
    const claim = await b.client.rpc('fn_open_crate', { p_id: claimId });
    assert.ifError(claim.error);
    const theirs = await a.client.rpc('fn_open_crate', { p_id: claimId });
    assert.ok(theirs.error, 'replaying someone else’s claim id must fail');
    const read = await a.client.from('reward_claims').select('id').eq('user_id', b.id);
    assert.deepEqual(read.data ?? [], []);
    const reward = await b.client.from('rewards').select('id').eq('user_id', b.id).limit(1).single();
    const upd = await a.client.from('rewards').update({ label: 'pwned' }).eq('id', reward.data!.id).select();
    assert.deepEqual(upd.data ?? [], [], 'A’s write reached B’s reward');
    const ins = await a.client.from('rewards').insert({ user_id: b.id, label: 'forged' }).select();
    assert.ok(ins.error, 'a reward owned by someone else must be rejected');
  });

  // ── migration 12: the internal helpers are not an API ───────────────────────────────────────

  test('no client can call the XP, token, badge or pace helpers directly', async () => {
    const before = await a.client.rpc('fn_player');
    assert.ifError(before.error);
    const key = `forged:${randomUUID()}`;
    // Untyped on purpose: these are not in the client's RPC surface, which is the point.
    const call = (fn: string, args: Record<string, unknown>) => (a.client.rpc as unknown as (f: string, x: object) => Promise<{ error: unknown }>)(fn, args);
    for (const [fn, args] of [
      ['_award_xp', { p_user: a.id, p_amount: 5000, p_reason: 'park', p_skill: null, p_key: key }],
      ['_award_xp', { p_user: b.id, p_amount: 5000, p_reason: 'park', p_skill: null, p_key: key }],
      ['_award_tokens', { p_user: a.id, p_amount: 50, p_reason: 'forged', p_key: key }],
      ['_ensure_stats', { p_user: b.id }],
      ['fn_check_badges', { p_user: b.id }],
      ['fn_learn_pace', { p_user: b.id }],
      ['fn_autocomplete_stages', { p_user: b.id }],
      ['fn_neglected_skill', { p_user: b.id, p_plan: b.goalId }],
      ['_focus_minutes', { p_user: b.id }],
      ['_max_combo', { p_user: b.id }],
    ] as const) {
      const r = await call(fn, args);
      assert.ok(r.error, `${fn} must refuse a client (it answered for ${String(args.p_user === a.id ? 'A' : 'B')})`);
    }
    const after = await a.client.rpc('fn_player');
    const p0 = before.data as { xp: number; tokens: number };
    const p1 = after.data as { xp: number; tokens: number };
    assert.deepEqual({ xp: p1.xp, tokens: p1.tokens }, { xp: p0.xp, tokens: p0.tokens }, 'A’s XP and tokens are unchanged');
  });

  // ── WP8: sprints, move to tomorrow, call it a day (migration 13) ───────────────────────────

  test('A cannot move B’s task, sprint on it, or forge a link to it', async () => {
    const moved = await a.client.rpc('fn_defer_tasks', { p_tasks: [b.taskId] });
    assert.ifError(moved.error);
    assert.equal((moved.data as { moved: number }).moved, 0, 'B’s task was moved by A');
    const still = await b.client.from('tasks').select('deferred_to').eq('id', b.taskId).single();
    assert.equal(still.data?.deferred_to, null, 'B’s task is untouched');

    const sprint = await a.client.rpc('fn_start_session', { p_block: a.blockId, p_minutes: 20, p_task: b.taskId });
    assert.ok(sprint.error, 'a sprint on someone else’s task must be refused');

    const carried = await a.client.from('tasks').insert({ user_id: a.id, block_id: a.blockId, title: 'forged', carried_from: b.taskId }).select();
    assert.ok(carried.error, 'a task claiming to be carried from B’s must be rejected');
    const session = await a.client.from('focus_sessions').insert({ user_id: a.id, block_id: a.blockId, sprint_task: b.taskId }).select();
    assert.ok(session.error, 'a session claiming B’s task as its sprint must be rejected');
  });

  test('closing a day only ever closes your own', async () => {
    const closed = await a.client.rpc('fn_close_day', {});
    assert.ifError(closed.error);
    const theirs = await a.client.from('day_plans').select('closed_at').eq('user_id', b.id);
    assert.deepEqual(theirs.data ?? [], [], 'A can read none of B’s days');
    const bDays = await b.client.from('day_plans').select('closed_at').eq('user_id', b.id);
    assert.ok(bDays.data?.every((d) => d.closed_at === null), 'none of B’s days were closed');
  });

  // ── WP7: the mascot library and line history (migration 15) ─────────────────────────────────

  test('the line library is readable, history is per user, and nobody can write the library', async () => {
    const lib = await a.client.from('character_lines').select('id, key').not('key', 'is', null).limit(5);
    assert.ifError(lib.error);
    assert.ok((lib.data?.length ?? 0) > 0, 'the library is readable');
    const lineId = lib.data![0]!.id;
    const mine = await a.client.from('line_history').insert({ user_id: a.id, line_id: lineId }).select();
    assert.ifError(mine.error);
    const forged = await a.client.from('line_history').insert({ user_id: b.id, line_id: lineId }).select();
    assert.ok(forged.error, 'A cannot record a pick as B');
    const theirs = await b.client.from('line_history').select('line_id').eq('user_id', a.id);
    assert.deepEqual(theirs.data ?? [], [], 'B cannot read A’s history');
    const lib2 = await a.client.from('character_lines').insert({ persona: 'snitch', event: 'watch', body: 'forged' }).select();
    assert.ok(lib2.error, 'a client cannot add a line to the global library');
    const edit = await a.client.from('character_lines').update({ body: 'forged' }).eq('id', lineId).select();
    assert.deepEqual(edit.data ?? [], [], 'a client cannot rewrite a library line');
  });

  // ── WP2.5: the AI ledger and the plan drafter ──────────────────────────────────────────────

  test('nobody can write the AI ledger (it holds the weekly and daily caps), or read anyone else’s', async () => {
    const forged = { user_id: a.id, kind: 'plan', status: 'error' };
    const ins = await a.client.from('ai_generations').insert(forged).select();
    assert.ok(ins.error, 'a client must not be able to add ledger rows');
    const upd = await a.client.from('ai_generations').update({ status: 'error' }).eq('user_id', a.id).select();
    const del = await a.client.from('ai_generations').delete().eq('user_id', a.id).select();
    assert.deepEqual(upd.data ?? [], [], 'a client must not be able to rewrite ledger rows');
    assert.deepEqual(del.data ?? [], [], 'a client must not be able to delete ledger rows');
    const theirs = await a.client.from('ai_generations').select('id').eq('user_id', b.id);
    assert.deepEqual(theirs.data ?? [], []);
  });

  test("A cannot draft a plan on B's goal", async () => {
    const r = await a.client.functions.invoke('generate-plan', { body: { goal_id: b.goalId } });
    const status = (r.error as { context?: Response } | null)?.context?.status;
    assert.equal(status, 404, 'the drafter reads goals as the caller, so B’s goal is not found');
    const plans = await b.client.from('plans').select('id').eq('goal_id', b.goalId);
    assert.equal(plans.data?.length, 1, 'no plan was created on B’s goal');
  });
});
