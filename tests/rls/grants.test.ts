// The permanent grants test. Supabase grants EXECUTE on every new public function to anon and
// authenticated, which is how internal helpers became callable from any client three times. Every
// function in the database must be declared here, by exact signature, as one of:
//
//   CLIENT    an RPC the app (or the Edge Functions, as the caller) is meant to call;
//   POLICY    a helper RLS policies or security-invoker views evaluate as the caller (it only ever
//             answers about the caller's own rows), so clients must be able to execute it;
//   INTERNAL  everything else: callable only by the RPCs that run as the owner, or by triggers.
//
// A function added without a declaration here fails. So does an internal one a client can execute,
// or a client RPC it cannot.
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

const TZ = 'timestamp with time zone';

const CLIENT = [
  'fn_ack_celebrations(p_ids uuid[])',
  'fn_add_commitment(p_date date, p_title text, p_start time without time zone, p_end time without time zone, p_place uuid)',
  'fn_apply_rescale(p_date date)',
  'fn_apply_template(p_goal uuid, p_template text)',
  'fn_close_day(p_date date)',
  'fn_complete_block(p_block uuid)',
  'fn_complete_milestone(p_milestone uuid)',
  'fn_complete_stage(p_stage uuid)',
  'fn_complete_task(p_task uuid, p_actual_minutes integer)',
  'fn_defer_tasks(p_tasks uuid[])',
  'fn_delete_account()', // only ever the caller's own account
  'fn_end_round(p_session uuid, p_round integer)',
  'fn_feasibility(p_date date)',
  'fn_function_grants()',
  'fn_generate_day(p_date date, p_force boolean)',
  'fn_log_interruption(p_session uuid, p_kind interruption_kind, p_away_ms bigint, p_source text, p_note text, p_id uuid)',
  'fn_log_receipt(p_session uuid, p_body text, p_skill text, p_source text, p_id uuid)',
  'fn_open_crate(p_id uuid)',
  'fn_pace(p_date date)',
  'fn_park_tangent(p_body text, p_id uuid)',
  'fn_path()',
  `fn_pause_session(p_session uuid, p_at ${TZ})`,
  'fn_pending_celebrations()',
  'fn_player()',
  'fn_remove_commitment(p_block uuid)',
  'fn_replan_travel(p_date date)',
  `fn_resume_round(p_session uuid, p_at ${TZ})`,
  'fn_server_time()',
  'fn_split_task(p_task uuid, p_parts jsonb)',
  'fn_start_plan(p_plan uuid, p_edits jsonb)',
  `fn_start_session(p_block uuid, p_preflight boolean, p_intent text, p_skipped boolean, p_id uuid, p_at ${TZ}, p_minutes integer, p_task uuid)`,
  `fn_stop_session(p_session uuid, p_at ${TZ})`,
  'fn_streak(p_user uuid)', // runs as the caller: RLS limits it to the caller's own ledger
  'fn_suggest_cuts(p_date date)',
  'fn_uncomplete_task(p_task uuid)',
  'fn_urge_surfed(p_key uuid)',
  'fn_weekly_review(p_date date)',
];

const POLICY = [
  '_can_see_line(p uuid)',
  '_owns_block(p uuid)',
  '_owns_day(p uuid)',
  '_owns_goal(p uuid)',
  '_owns_place(p uuid)',
  '_owns_plan(p uuid)',
  '_owns_quest(p uuid)',
  '_owns_session(p uuid)',
  '_owns_task(p uuid)',
  '_owns_track(p uuid)',
  '_work_block(p uuid)', // WP9: tasks only ever go into a study block
  'fn_local_date(p_user uuid)', // the totals views (security_invoker) call it as the caller
];

const INTERNAL = [
  `_acted_at(p_at ${TZ})`,
  '_at(m integer)',
  '_complete_block_inner(p_block uuid)', // behind fn_complete_block, which refuses a commitment first
  '_day_shape(p_day uuid)',
  '_derive_travel(p_day uuid)',
  '_feasibility(p_user uuid, p_date date)',
  '_floor_min(p_day uuid)',
  '_impact(p_day uuid, p_before jsonb, p_block uuid)',
  '_is_work(k block_kind)',
  '_lowest_task(p_day uuid)',
  '_mins(t time without time zone)',
  '_reflow_day(p_day uuid)',
  `_start_session_inner(p_block uuid, p_preflight boolean, p_intent text, p_skipped boolean, p_id uuid, p_at ${TZ}, p_minutes integer, p_task uuid)`, // behind fn_start_session
  '_window(p_user uuid)',
  '_award_tokens(p_user uuid, p_amount integer, p_reason text, p_key text)',
  '_award_xp(p_user uuid, p_amount integer, p_reason xp_reason, p_skill text, p_key text, p_meta jsonb)',
  '_destination(p_key text)',
  '_ensure_stats(p_user uuid)',
  '_finish_stage(p_user uuid, p_stage uuid, p_how text)',
  '_focus_minutes(p_user uuid)',
  '_land_deferred(p_day uuid)',
  '_max_combo(p_user uuid)',
  '_next_working_day(p_user uuid, p_date date)',
  '_pace_history(p_user uuid)',
  '_xp_for_level(p_level integer)',
  'fn_autocomplete_stages(p_user uuid)',
  'fn_check_badges(p_user uuid)',
  'fn_learn_pace(p_user uuid)',
  'fn_level(p_xp integer)',
  'fn_neglected_skill(p_user uuid, p_plan uuid, p_date date)',
  'handle_new_user()',
  'set_updated_at()',
];

interface Grant {
  name: string;
  args: string;
  anon: boolean;
  authenticated: boolean;
  definer: boolean;
}

describe('function grants: every function declared, no internal helper callable by a client', () => {
  let grants: Grant[] = [];

  before(async () => {
    assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
    const { error } = await client.auth.signInAnonymously();
    assert.ifError(error);
    const r = await client.rpc('fn_function_grants');
    assert.ifError(r.error);
    grants = r.data as Grant[];
    assert.ok(grants.length > 40, `the audit sees the functions (${grants.length})`);
  });

  after(async () => {
    // The test account deletes itself, so a run leaves nothing behind in the project.
    await client.rpc('fn_delete_account');
    await client.auth.signOut();
  });

  const sig = (g: Grant) => `${g.name}(${g.args})`;

  test('the lists do not overlap', () => {
    const all = [...CLIENT, ...POLICY, ...INTERNAL];
    assert.equal(new Set(all).size, all.length, 'a signature is declared twice');
  });

  test('every function in the database is declared (a new one must say which kind it is)', () => {
    const declared = new Set([...CLIENT, ...POLICY, ...INTERNAL]);
    const undeclared = grants.map(sig).filter((s) => !declared.has(s));
    assert.deepEqual(undeclared, [], `declare these in tests/rls/grants.test.ts (CLIENT, POLICY or INTERNAL), with the grants to match:\n  ${undeclared.join('\n  ')}`);
  });

  test('every declared function exists (no stale entries hiding a rename)', () => {
    const present = new Set(grants.map(sig));
    const missing = [...CLIENT, ...POLICY, ...INTERNAL].filter((s) => !present.has(s));
    assert.deepEqual(missing, []);
  });

  test('no internal helper is executable by anon or authenticated', () => {
    const open = grants.filter((g) => INTERNAL.includes(sig(g)) && (g.anon || g.authenticated)).map((g) => `${sig(g)} (${g.anon ? 'anon' : ''}${g.anon && g.authenticated ? ', ' : ''}${g.authenticated ? 'authenticated' : ''})`);
    assert.deepEqual(open, [], `revoke execute … from public, anon, authenticated:\n  ${open.join('\n  ')}`);
  });

  test('every client RPC and policy helper is executable by a signed-in user', () => {
    const closed = grants.filter((g) => [...CLIENT, ...POLICY].includes(sig(g)) && !g.authenticated).map(sig);
    assert.deepEqual(closed, []);
  });

  test('a function that takes a user id is never a client RPC unless it runs as the caller', () => {
    // The pattern behind every finding so far: SECURITY DEFINER + a p_user argument + a client grant.
    const risky = grants.filter((g) => g.definer && /\bp_user\b/.test(g.args) && (g.anon || g.authenticated)).map(sig);
    assert.deepEqual(risky, []);
  });

  test('and the internal helpers really refuse when called', async () => {
    const call = (fn: string, args: Record<string, unknown>) => (client.rpc as unknown as (f: string, x: object) => Promise<{ error: { code?: string } | null }>)(fn, args);
    for (const [fn, args] of [
      ['_finish_stage', { p_user: '00000000-0000-0000-0000-000000000000', p_stage: '00000000-0000-0000-0000-000000000000', p_how: 'x' }],
      ['_pace_history', { p_user: '00000000-0000-0000-0000-000000000000' }],
      ['fn_level', { p_xp: 1 }],
    ] as const) {
      const r = await call(fn, args);
      assert.ok(r.error, `${fn} answered a client`);
    }
  });
});
