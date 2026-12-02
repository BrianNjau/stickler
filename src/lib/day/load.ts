import { RPC } from '@shared/types';

import { requireSupabase } from '../supabase';
import type { DayBlock, TaskPriority } from './ops';

/**
 * noPlan: no active plan yet (Today points at goal intake).
 * none:   a day nobody planned (the past before the user started, or further ahead than tomorrow).
 */
export type DayData =
  | { kind: 'noPlan' }
  | { kind: 'none'; localDate: string }
  /** `closed`: the user called it a day (the sweep); the app goes quiet for the rest of it. */
  | {
      kind: 'day';
      localDate: string;
      blocks: DayBlock[];
      closed?: boolean;
      /** day_plans.pace_from, minutes past midnight: pace ignores what was past when the day was laid out. */
      paceFrom?: number | null;
    };

const hhmm = (t: string) => t.slice(0, 5);
const minutesOf = (t: string | null | undefined): number | null => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const BLOCK_COLUMNS =
  'id, title, kind, start_local, end_local, position, completed_at, tasks(id, block_id, title, estimate_minutes, priority, skill, is_review, is_rescue, parent_task_id, position, completed_at, deferred_to)';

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
    // A task moved to another day (the sweep) has left this one; its copy lives in the next.
    tasks: b.tasks
      .filter((t) => !t.deferred_to)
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
  return { kind: 'day', localDate: day.data.local_date, blocks: await blocksOf(day.data.id), closed: !!day.data.closed_at, paceFrom: minutesOf(day.data.pace_from) };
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
    return { kind: 'day', localDate, blocks: await blocksOf(day.data.id), closed: !!day.data.closed_at, paceFrom: minutesOf(day.data.pace_from) };
  }
  const { data, error } = await supabase.from('day_plans').select('id, closed_at').eq('user_id', uid).eq('local_date', localDate).maybeSingle();
  if (error) throw error;
  return data ? { kind: 'day', localDate, blocks: await blocksOf(data.id), closed: !!data.closed_at } : { kind: 'none', localDate };
}


export interface Tangent {
  id: string;
  body: string;
  parkedAt: string;
}

/** The parking lot: unresolved tangents parked in the last day, newest first. */
export async function fetchTangents(uid: string): Promise<Tangent[]> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data, error } = await requireSupabase()
    .from('tangents')
    .select('id, body, parked_at')
    .eq('user_id', uid)
    .is('resolved_at', null)
    .gte('parked_at', since)
    .order('parked_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return data.map((t) => ({ id: t.id, body: t.body, parkedAt: t.parked_at }));
}
