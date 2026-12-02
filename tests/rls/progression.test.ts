// The payoff loop against a real Supabase (migration 11): level-ups and trophies are recorded by
// the server when they happen and celebrated exactly once; the crate is idempotent per claim and the
// token balance can never go negative — a double-tapped claim spends once. A fresh guest per run.
//
//   pnpm test:rls        (reads EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY from .env.local)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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

type Obj = Record<string, unknown>;
const ok = <T,>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> => {
  assert.ifError(r.error ? new Error(`${what}: ${r.error.message}`) : null);
  assert.ok(r.data != null, `${what}: no data`);
  return r.data as NonNullable<T>;
};

describe('the payoff loop (migration 11)', () => {
  let uid = '';
  let goalId = '';
  let blocks: string[] = [];

  const balance = async () => ok(await client.from('token_ledger').select('amount').eq('user_id', uid), 'ledger').reduce((s, r) => s + r.amount, 0);
  const claims = async () => ok(await client.from('reward_claims').select('id').eq('user_id', uid), 'claims').length;
  /** One clean block: a session with its pre-flight passed and no drift, then completed. */
  const cleanBlock = async (blockId: string) => {
    ok(await client.rpc('fn_start_session', { p_block: blockId, p_preflight: true }), 'start');
    return ok(await client.rpc('fn_complete_block', { p_block: blockId }), 'complete') as Obj;
  };

  before(async () => {
    assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
    const { data, error } = await client.auth.signInAnonymously();
    assert.ifError(error);
    uid = data.user!.id;
    goalId = ok(await client.from('goals').insert({ user_id: uid, raw_input: 'payoff test', title: 'payoff' }).select('id').single(), 'goal').id;
    // New accounts start with no rewards (16_ready.sql): put two in the crate, as a user would.
    ok(await client.from('rewards').insert([{ user_id: uid, label: 'A proper coffee' }, { user_id: uid, label: 'One episode tonight' }]).select('id'), 'rewards');
    const plan = ok(await client.rpc('fn_apply_template', { p_goal: goalId, p_template: 'exam_prep' }), 'template');
    ok(await client.rpc('fn_start_plan', { p_plan: plan!.id }), 'start plan');
    const day = ok(await client.rpc('fn_generate_day', {}), 'day');
    blocks = ok(await client.from('blocks').select('id').eq('day_plan_id', day!.id).neq('kind', 'break').order('position'), 'blocks').map((b) => b.id);
    assert.ok(blocks.length >= 2, 'the day has at least two work blocks');
  });

  after(async () => {
    if (goalId) await client.from('goals').delete().eq('id', goalId);
    // The test account deletes itself, so a run leaves nothing behind in the project.
    await client.rpc('fn_delete_account');
    await client.auth.signOut();
  });

  test('a new account: level 1, nothing earned, nothing to celebrate — every figure from fn_player', async () => {
    const p = ok(await client.rpc('fn_player'), 'player') as Obj;
    assert.equal(p.xp, 0);
    assert.equal(p.level, 1);
    assert.equal(p.level_next, 100);
    assert.equal(p.tokens, 0);
    assert.ok((p.badges as Obj[]).every((b) => b.earned_on === null));
    assert.deepEqual(ok(await client.rpc('fn_pending_celebrations'), 'pending'), []);
  });

  test('one clean block: a level-up and two trophies, each celebrated exactly once', async () => {
    const r = await cleanBlock(blocks[0]!);
    assert.deepEqual(r.badges, ['first_block', 'clean_block'], 'fn_check_badges ran after the block');
    const pending = ok(await client.rpc('fn_pending_celebrations'), 'pending') as Obj[];
    const seen = pending.map((c) => `${c.kind}:${c.kind === 'level' ? (c.payload as Obj).to : (c.payload as Obj).key}`);
    console.log(`    celebrations: ${seen.join(', ')}`);
    assert.ok(seen.includes('level:2'), 'the award that crossed 100 XP recorded level 2');
    assert.ok(seen.includes('badge:first_block') && seen.includes('badge:clean_block'));

    const p = ok(await client.rpc('fn_player'), 'player') as Obj;
    assert.equal(p.level, 2);
    assert.equal(p.tokens, 1, 'a clean block pays one token');

    const n = ok(await client.rpc('fn_ack_celebrations', { p_ids: pending.map((c) => c.id as string) }), 'ack');
    assert.equal(n, pending.length);
    assert.deepEqual(ok(await client.rpc('fn_pending_celebrations'), 'pending'), [], 'reopening shows nothing again');
    assert.equal(ok(await client.rpc('fn_ack_celebrations', { p_ids: pending.map((c) => c.id as string) }), 'ack'), 0, 'acknowledging twice is a no-op');
  });

  test('a double-tapped claim spends one token and makes one claim', async () => {
    assert.equal(await balance(), 1);
    const id = randomUUID();
    const [a, b] = await Promise.all([client.rpc('fn_open_crate', { p_id: id }), client.rpc('fn_open_crate', { p_id: id })]);
    assert.ifError(a.error ?? b.error);
    const answers = [a.data as Obj, b.data as Obj];
    console.log(`    claimed: ${answers[0]!.reward}`);
    assert.equal(answers.filter((x) => x.already === true).length, 1, 'one call claimed, the other returned that claim');
    assert.equal(answers[0]!.id, answers[1]!.id);
    assert.equal(await balance(), 0, 'one token spent');
    assert.equal(await claims(), 1, 'one claim made');
  });

  test('with no tokens a claim is refused and the balance stays at zero', async () => {
    const r = await client.rpc('fn_open_crate', { p_id: randomUUID() });
    assert.ok(r.error && /no tokens/.test(r.error.message));
    assert.equal(await balance(), 0);
    assert.equal(await claims(), 1);
  });

  test('two different claims racing for one token: exactly one wins, the balance never goes negative', async () => {
    await cleanBlock(blocks[1]!);
    assert.equal(await balance(), 1);
    const results = await Promise.all([1, 2, 3, 4].map(() => client.rpc('fn_open_crate', { p_id: randomUUID() })));
    assert.equal(results.filter((r) => !r.error).length, 1, 'one claim got the token');
    assert.ok(results.filter((r) => r.error).every((r) => /no tokens/.test(r.error!.message)), 'the rest were refused');
    assert.equal(await balance(), 0);
    // Never negative at any point: every prefix of the ledger, in order, stays ≥ 0.
    const rows = ok(await client.from('token_ledger').select('amount, id').eq('user_id', uid).order('id'), 'ledger');
    let running = 0;
    for (const r of rows) {
      running += r.amount;
      assert.ok(running >= 0, 'the running balance dipped below zero');
    }
  });
});
