// WP11 against a real Supabase (migration 16): a brand-new account holds only what the user makes —
// no seeded rewards, no plan, no day, no XP, no history — and a test account can delete itself, so
// test runs leave nothing behind.
//
//   pnpm test:rls        (reads EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY from .env.local)
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import type { Database } from '../../shared/database.types.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const url = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

describe('the ready state (migration 16)', () => {
  test('a brand-new account starts empty: nothing seeded for a screenshot', async () => {
    assert.ok(url && anonKey, 'Set SUPABASE_URL and SUPABASE_ANON_KEY (or EXPO_PUBLIC_* in .env.local)');
    const c = createClient<Database>(url, anonKey, opts);
    const { data, error } = await c.auth.signInAnonymously();
    assert.ifError(error);
    const uid = data.user!.id;
    try {
      const counts: Record<string, number> = {};
      for (const table of ['rewards', 'reward_claims', 'goals', 'plans', 'tracks', 'milestones', 'quest_items', 'day_plans', 'tasks', 'xp_ledger', 'token_ledger', 'celebrations', 'line_history', 'tangents'] as const) {
        const r = await c.from(table).select('*', { count: 'exact', head: true }).eq('user_id', uid);
        assert.ifError(r.error);
        counts[table] = r.count ?? 0;
      }
      assert.deepEqual(Object.entries(counts).filter(([, n]) => n > 0), [], 'a new account must hold nothing it didn’t make');
      const p = await c.rpc('fn_player');
      const player = p.data as { xp: number; tokens: number; level: number };
      assert.deepEqual({ xp: player.xp, tokens: player.tokens, level: player.level }, { xp: 0, tokens: 0, level: 1 });
      const path = await c.rpc('fn_path');
      assert.deepEqual(path.data, { plan: null }, 'no plan until the user makes one');
      // WP7.1: new accounts hear the house style (Silly), not Plain and not Unhinged.
      const settings = await c.from('user_settings').select('humour_level').eq('user_id', uid).single();
      assert.ifError(settings.error);
      assert.equal(settings.data.humour_level, 2, 'new accounts start at humour level 2');
    } finally {
      assert.ifError((await c.rpc('fn_delete_account')).error);
    }
    // Gone, with everything in it.
    const after = await c.from('profiles').select('id').eq('id', uid);
    assert.deepEqual(after.data ?? [], [], 'the account was deleted');
  });

  test('deleting an account takes only the caller’s', async () => {
    const a = createClient<Database>(url!, anonKey!, opts);
    const b = createClient<Database>(url!, anonKey!, opts);
    const A = (await a.auth.signInAnonymously()).data.user!.id;
    const B = (await b.auth.signInAnonymously()).data.user!.id;
    assert.ifError((await a.rpc('fn_delete_account')).error);
    const stillB = await b.from('profiles').select('id').eq('id', B);
    assert.equal(stillB.data?.length, 1, 'B is untouched by A deleting itself');
    const goneA = await b.from('profiles').select('id').eq('id', A);
    assert.deepEqual(goneA.data ?? [], []);
    assert.ifError((await b.rpc('fn_delete_account')).error);
  });
});
