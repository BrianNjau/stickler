// WP10: the Path and the weekly review. Reads are fn_path / fn_weekly_review; the only writes are
// the RPCs that tick a milestone, a hand-judged stage, or apply a rescale. XP, tokens, stages and
// celebrations are all decided server-side (14_path_review.sql).
import { useQuery } from '@tanstack/react-query';

import { RPC } from '@shared/types';

import { queryClient } from '../day';
import { track } from '../events';
import { kv } from '../kv';
import { requireSupabase } from '../supabase';
import { parsePath, parseReview, type PathData, type WeeklyReview } from './model';

export * from './model';

const pathKey = (uid: string) => `stickler.cache.path.${uid}`;

export async function fetchPath(): Promise<PathData | null> {
  const { data, error } = await requireSupabase().rpc(RPC.path);
  if (error) throw error;
  return parsePath(data);
}

export function usePath(uid: string | null) {
  return useQuery<PathData | null>({
    queryKey: ['path', uid ?? 'none'],
    queryFn: async () => {
      const p = await fetchPath();
      if (uid) kv.setJSON(pathKey(uid), p);
      return p;
    },
    enabled: !!uid,
    initialData: () => (uid ? (kv.getJSON<PathData | null>(pathKey(uid)) ?? undefined) : undefined),
    initialDataUpdatedAt: 0,
  });
}

export function useWeeklyReview(uid: string | null) {
  return useQuery<WeeklyReview>({
    queryKey: ['review', uid ?? 'none'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc(RPC.weeklyReview, {});
      if (error) throw error;
      return parseReview(data);
    },
    enabled: !!uid,
  });
}

/** After any write here: the path, the player, the vault and the celebration it may have earned. */
function refresh() {
  for (const key of ['path', 'review', 'player', 'vault', 'celebrations']) void queryClient.invalidateQueries({ queryKey: [key] });
}

export type PathWrite = { ok: true; stages: string[] } | { ok: false; reason: 'offline' | 'refused' };

const failed = (e: { message?: string }): PathWrite => ({ ok: false, reason: /fetch|network/i.test(e.message ?? '') ? 'offline' : 'refused' });

/** "I did this": a milestone. Its stage ticks itself if this was the last thing it waited for. */
export async function completeMilestone(id: string): Promise<PathWrite> {
  const { data, error } = await requireSupabase().rpc(RPC.completeMilestone, { p_milestone: id });
  if (error) return failed(error);
  const stages = Array.isArray((data as { stages?: unknown })?.stages) ? ((data as { stages: unknown[] }).stages.filter((x) => typeof x === 'string') as string[]) : [];
  track('milestone_completed', { stages: stages.length });
  refresh();
  return { ok: true, stages };
}

/** A stage no rule can judge ("Offer in hand"): the user says it is done. */
export async function completeStage(id: string): Promise<PathWrite> {
  const { error } = await requireSupabase().rpc(RPC.completeStage, { p_stage: id });
  if (error) return failed(error);
  track('stage_completed', { how: 'manual' });
  refresh();
  return { ok: true, stages: [] };
}

/** The review's one tap: scale the library's estimates by the learned factor (once a week). */
export async function applyRescale(): Promise<{ ok: true; factor: number; quests: number } | { ok: false }> {
  const { data, error } = await requireSupabase().rpc(RPC.applyRescale, {});
  if (error) return { ok: false };
  const d = (data ?? {}) as { factor?: number | string; quests?: number };
  track('plan_rescaled', { factor: Number(d.factor ?? 0) });
  refresh();
  return { ok: true, factor: Number(d.factor ?? 0), quests: d.quests ?? 0 };
}
