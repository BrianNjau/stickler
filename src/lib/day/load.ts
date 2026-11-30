import { RPC } from '@shared/types';

import { requireSupabase } from '../supabase';
import type { DayBlock, TaskPriority } from './ops';

/**
 * noPlan: no active plan yet (Today points at goal intake).
 * none:   a day nobody planned (the past before the user started, or further ahead than tomorrow).
 */
export type DayData = { kind: 'noPlan' } | { kind: 'none'; localDate: string } | { kind: 'day'; localDate: string; blocks: DayBlock[] };

const hhmm = (t: string) => t.slice(0, 5);
const BLOCK_COLUMNS =
  'id, title, kind, start_local, end_local, position, completed_at, tasks(id, block_id, title, estimate_minutes, priority, skill, is_review, is_rescue, parent_task_id, position, completed_at)';

async function blocksOf(dayPlanId: string): Promise<DayBlock[]> {
  const { data, error } = await requireSupabase().from('blocks').select(BLOCK_COLUMNS).eq('day_plan_id', dayPlanId).order('position');
  if (error) throw error;
  return data.map((b) => ({
    id: b.id,
    title: b.title,
    kind: b.kind,
    start: hhmm(b.start_local),
    end: hhmm(b.end_local),
    position: b.position,
    completed: !!b.completed_at,
    tasks: [...b.tasks]
      .sort((x, y) => x.position - y.position)
      .map((t) => ({
        id: t.id,
        blockId: t.block_id,
        title: t.title,
        priority: t.priority as TaskPriority,
        estimateMinutes: t.estimate_minutes,
        skill: t.skill,
        isReview: t.is_review,
        isRescue: t.is_rescue,
        parentTaskId: t.parent_task_id,
        position: t.position,
        done: !!t.completed_at,
      })),
  }));
}

async function hasActivePlan(uid: string): Promise<boolean> {
  const { count, error } = await requireSupabase().from('plans').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('is_active', true);
  if (error) throw error;
  return !!count;
}

/**
 * Today, in the user's own timezone (the server's fn_local_date). fn_generate_day without p_force
 * returns an existing day untouched, so this is safe on every open.
 */
export async function fetchToday(uid: string): Promise<DayData> {
  if (!(await hasActivePlan(uid))) return { kind: 'noPlan' };
  const day = await requireSupabase().rpc(RPC.generateDay, {});
  if (day.error || !day.data) throw day.error ?? new Error('no day');
  return { kind: 'day', localDate: day.data.local_date, blocks: await blocksOf(day.data.id) };
}

/**
 * Any other day on the strip. `generate` (tomorrow only) lays the day out if it doesn't exist yet;
 * every other day is read as it is, and a day nobody planned comes back as `none`.
 */
export async function fetchDay(uid: string, localDate: string, generate: boolean): Promise<DayData> {
  const supabase = requireSupabase();
  if (generate && (await hasActivePlan(uid))) {
    const day = await supabase.rpc(RPC.generateDay, { p_date: localDate });
    if (day.error || !day.data) throw day.error ?? new Error('no day');
    return { kind: 'day', localDate, blocks: await blocksOf(day.data.id) };
  }
  const { data, error } = await supabase.from('day_plans').select('id').eq('user_id', uid).eq('local_date', localDate).maybeSingle();
  if (error) throw error;
  return data ? { kind: 'day', localDate, blocks: await blocksOf(data.id) } : { kind: 'none', localDate };
}

export interface PlayerStats {
  xp: number;
  streak: number;
}

/** XP (v_xp_totals) and the streak (fn_streak), read-only. The client never writes either. */
export async function fetchStats(uid: string): Promise<PlayerStats> {
  const supabase = requireSupabase();
  const [xp, streak] = await Promise.all([supabase.from('v_xp_totals').select('xp').eq('user_id', uid).maybeSingle(), supabase.rpc(RPC.streak, {})]);
  if (xp.error) throw xp.error;
  return { xp: xp.data?.xp ?? 0, streak: typeof streak.data === 'number' ? streak.data : 0 };
}

/** The user's running/paused/break session, if any (the session engine itself is WP3b). */
export async function fetchLiveSession(uid: string): Promise<{ id: string; blockId: string } | null> {
  const { data, error } = await requireSupabase()
    .from('focus_sessions')
    .select('id, block_id')
    .eq('user_id', uid)
    .in('state', ['running', 'paused', 'break'])
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, blockId: data.block_id } : null;
}

/** Creates the focus_sessions row (fn_start_session). Online only: the timer it starts is server time. */
export async function startSession(blockId: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc(RPC.startSession, { p_block: blockId, p_preflight: false });
  if (error || !data) throw error ?? new Error('no session');
  return data.id;
}
