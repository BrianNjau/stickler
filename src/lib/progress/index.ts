// WP4 + WP6: the payoff loop, read-only on the client. Every figure here is derived server-side
// from xp_ledger / token_ledger (fn_player, v_token_balance); nothing is totalled or cached as a
// source of truth on the device. The kv copy is only what the last server answer said, for opening
// offline.
import { useQuery } from '@tanstack/react-query';

import type { Json } from '@shared/database.types';
import { RPC } from '@shared/types';

import { kv } from '../kv';
import { requireSupabase } from '../supabase';

export interface SkillXp {
  key: string;
  label: string;
  xp: number;
  xp7d: number;
}

export interface Trophy {
  key: string;
  title: string;
  description: string;
  xp: number;
  /** ISO date, or null when not earned yet. */
  earnedOn: string | null;
}

export interface Player {
  xp: number;
  xpToday: number;
  level: number;
  /** XP at which the current level began, and the next one begins (fn_level's curve). */
  levelFloor: number;
  levelNext: number;
  streak: number;
  tokens: number;
  focusMinutes: number;
  bestCombo: number;
  blocks: number;
  cleanBlocks: number;
  receipts: number;
  skills: SkillXp[];
  badges: Trophy[];
}

type Obj = Record<string, Json | undefined>;
const obj = (j: Json | undefined | null): Obj => (j && typeof j === 'object' && !Array.isArray(j) ? j : {});
const arr = (j: Json | undefined | null): Json[] => (Array.isArray(j) ? j : []);
const num = (j: Json | undefined) => (typeof j === 'number' ? j : 0);
const str = (j: Json | undefined, d = '') => (typeof j === 'string' ? j : d);

export function parsePlayer(j: Json | null): Player {
  const p = obj(j);
  return {
    xp: num(p.xp),
    xpToday: num(p.xp_today),
    level: Math.max(1, num(p.level)),
    levelFloor: num(p.level_floor),
    levelNext: num(p.level_next) || 100,
    streak: num(p.streak),
    tokens: num(p.tokens),
    focusMinutes: num(p.focus_minutes),
    bestCombo: num(p.best_combo),
    blocks: num(p.blocks),
    cleanBlocks: num(p.clean_blocks),
    receipts: num(p.receipts),
    skills: arr(p.skills).map((s) => {
      const o = obj(s);
      return { key: str(o.key), label: str(o.label, str(o.key)), xp: num(o.xp), xp7d: num(o.xp_7d) };
    }),
    badges: arr(p.badges).map((b) => {
      const o = obj(b);
      return { key: str(o.key), title: str(o.title), description: str(o.description), xp: num(o.xp), earnedOn: typeof o.earned_on === 'string' ? o.earned_on : null };
    }),
  };
}

/** 0 → 1 through the current level. */
export const levelProgress = (p: Pick<Player, 'xp' | 'levelFloor' | 'levelNext'>) =>
  Math.max(0, Math.min(1, (p.xp - p.levelFloor) / Math.max(1, p.levelNext - p.levelFloor)));

export async function fetchPlayer(): Promise<Player> {
  const { data, error } = await requireSupabase().rpc(RPC.player);
  if (error) throw error;
  return parsePlayer(data);
}

const cacheKey = (uid: string) => `stickler.cache.player.${uid}`;

/** The player, from fn_player. Refreshed whenever the outbox drains (see day/sync onDrained). */
export function usePlayer(uid: string | null) {
  return useQuery<Player>({
    queryKey: ['player', uid ?? 'none'],
    queryFn: async () => {
      const p = await fetchPlayer();
      if (uid) kv.setJSON(cacheKey(uid), p);
      return p;
    },
    enabled: !!uid,
    initialData: () => (uid ? (kv.getJSON<Player>(cacheKey(uid)) ?? undefined) : undefined),
    initialDataUpdatedAt: 0,
  });
}

// ── celebrations: level-ups and trophies, recorded by the server when they happen ──────────────

export type Celebration =
  | { id: string; kind: 'level'; from: number; to: number }
  | { id: string; kind: 'badge'; key: string; title: string; description: string; xp: number }
  /** An Endgame stage cleared (by its milestones, its skill XP, or by hand): a grade above a level-up. */
  | { id: string; kind: 'stage'; stage: string; track: string; destination: 'role' | 'build'; done: number; of: number; xp: number; tokens: number };

export function parseCelebrations(j: Json | null): Celebration[] {
  return arr(j).flatMap((c): Celebration[] => {
    const o = obj(c);
    const p = obj(o.payload);
    const id = str(o.id);
    if (!id) return [];
    if (o.kind === 'level') return [{ id, kind: 'level', from: num(p.from), to: num(p.to) }];
    if (o.kind === 'badge') return [{ id, kind: 'badge', key: str(p.key), title: str(p.title), description: str(p.description), xp: num(p.xp) }];
    if (o.kind === 'stage')
      return [
        {
          id,
          kind: 'stage',
          stage: str(p.stage),
          track: str(p.track),
          destination: p.destination === 'build' ? 'build' : 'role',
          done: num(p.done),
          of: num(p.of),
          xp: num(p.xp),
          tokens: num(p.tokens),
        },
      ];
    return [];
  });
}

export async function fetchCelebrations(): Promise<Celebration[]> {
  const { data, error } = await requireSupabase().rpc(RPC.pendingCelebrations);
  if (error) throw error;
  return parseCelebrations(data);
}

export async function ackCelebrations(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await requireSupabase().rpc(RPC.ackCelebrations, { p_ids: ids });
  if (error) throw error;
}

// ── the vault ──────────────────────────────────────────────────────────────────────────────────

export interface Reward {
  id: string;
  label: string;
  weight: number;
  active: boolean;
}

export interface Claim {
  id: string;
  label: string;
  claimedAt: string;
}

export interface Vault {
  tokens: number;
  rewards: Reward[];
  claims: Claim[];
}

export async function fetchVault(uid: string): Promise<Vault> {
  const supabase = requireSupabase();
  const [bal, rewards, claims] = await Promise.all([
    supabase.from('v_token_balance').select('tokens').eq('user_id', uid).maybeSingle(),
    supabase.from('rewards').select('id, label, weight, is_active').eq('user_id', uid).order('created_at'),
    supabase.from('reward_claims').select('id, label, claimed_at').eq('user_id', uid).order('claimed_at', { ascending: false }).limit(5),
  ]);
  if (bal.error) throw bal.error;
  if (rewards.error) throw rewards.error;
  if (claims.error) throw claims.error;
  return {
    tokens: bal.data?.tokens ?? 0,
    rewards: rewards.data.map((r) => ({ id: r.id, label: r.label, weight: r.weight, active: r.is_active })),
    claims: claims.data.map((c) => ({ id: c.id, label: c.label, claimedAt: c.claimed_at })),
  };
}

const vaultKey = (uid: string) => `stickler.cache.vault.${uid}`;

export function useVault(uid: string | null) {
  return useQuery<Vault>({
    queryKey: ['vault', uid ?? 'none'],
    queryFn: async () => {
      const v = await fetchVault(uid!);
      kv.setJSON(vaultKey(uid!), v);
      return v;
    },
    enabled: !!uid,
    initialData: () => (uid ? (kv.getJSON<Vault>(vaultKey(uid)) ?? undefined) : undefined),
    initialDataUpdatedAt: 0,
  });
}

export type CrateResult = { ok: true; id: string; reward: string; tokensLeft: number } | { ok: false; reason: 'no_tokens' | 'no_rewards' | 'offline' };

/**
 * Open a crate. `claimId` is minted once per opening and reused for any retry, so a double tap or
 * a dropped response spends one token (fn_open_crate is idempotent on it, and never goes below 0).
 */
export async function openCrate(claimId: string): Promise<CrateResult> {
  const { data, error } = await requireSupabase().rpc(RPC.openCrate, { p_id: claimId });
  if (error) {
    const m = error.message ?? '';
    return { ok: false, reason: /no tokens/i.test(m) ? 'no_tokens' : /no rewards/i.test(m) ? 'no_rewards' : 'offline' };
  }
  const o = obj(data);
  return { ok: true, id: str(o.id, claimId), reward: str(o.reward), tokensLeft: num(o.tokens_left) };
}

export async function saveReward(uid: string, r: { id?: string; label: string; weight?: number; active?: boolean }): Promise<void> {
  const supabase = requireSupabase();
  const row = { label: r.label.trim(), ...(r.weight != null ? { weight: r.weight } : {}), ...(r.active != null ? { is_active: r.active } : {}) };
  const res = r.id ? await supabase.from('rewards').update(row).eq('id', r.id) : await supabase.from('rewards').insert({ ...row, user_id: uid });
  if (res.error) throw res.error;
}

export async function deleteReward(id: string): Promise<void> {
  const { error } = await requireSupabase().from('rewards').delete().eq('id', id);
  if (error) throw error;
}
