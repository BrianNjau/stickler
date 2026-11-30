// The live day: server cache (TanStack Query), the outbox, and the writes the Today screen makes.
//
// Every write is queued first and sent second, so a tick made in a tunnel is not lost: it shows at
// once, survives a restart, and lands when the connection is back. A write the server refuses leaves
// the queue and the screen rolls back to the server's copy. Nothing here writes XP: ticks go through
// fn_complete_task, splits through fn_split_task, parks through fn_park_tangent.
import { QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { RPC, XP } from '@shared/types';

import { kv } from '../kv';
import { createOutbox } from '../outbox/core';
import { requireSupabase } from '../supabase';
import { fetchDay, fetchLiveSession, fetchStats, fetchToday, type DayData, type PlayerStats } from './load';
import { applyOp, applyOps, nextPosition, splitParts, type DayBlock, type DayOp, type DayTask, type TaskPriority } from './ops';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: false } },
});

export const keys = {
  days: (uid: string) => ['day', uid] as const,
  day: (uid: string, date: string) => ['day', uid, date] as const,
  stats: (uid: string) => ['stats', uid] as const,
  live: (uid: string) => ['liveSession', uid] as const,
};
const TODAY = 'today';
const cacheKey = (key: readonly unknown[]) => `stickler.cache.${key.join('.')}`;

// The last copy of every day and the stats, kept on the device so Today opens offline.
queryClient.getQueryCache().subscribe((e) => {
  const k = e.query.queryKey;
  if (e.type === 'updated' && (k[0] === 'day' || k[0] === 'stats') && e.query.state.data !== undefined) {
    kv.setJSON(cacheKey(k), e.query.state.data);
  }
});

// ── the executor: one queued write → one server call ───────────────────────────────────────────

async function execute(o: DayOp): Promise<void> {
  const supabase = requireSupabase();
  const check = (r: { error: unknown }) => {
    if (r.error) throw r.error;
  };
  switch (o.op) {
    case 'complete':
      return check(await supabase.rpc(RPC.completeTask, { p_task: o.taskId }));
    case 'uncomplete':
      return check(await supabase.rpc(RPC.uncompleteTask, { p_task: o.taskId }));
    case 'add':
      return check(
        await supabase.from('tasks').upsert(
          {
            id: o.task.id,
            user_id: o.task.userId,
            block_id: o.task.blockId,
            title: o.task.title,
            priority: o.task.priority,
            estimate_minutes: o.task.estimateMinutes,
            position: o.task.position,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        ),
      );
    case 'edit':
      return check(await supabase.from('tasks').update({ title: o.title }).eq('id', o.taskId));
    case 'priority':
      return check(await supabase.from('tasks').update({ priority: o.priority }).eq('id', o.taskId));
    case 'delete':
      // A ticked task takes its XP with it (fn_uncomplete_task), then goes; its parts cascade.
      if (o.wasDone) check(await supabase.rpc(RPC.uncompleteTask, { p_task: o.taskId }));
      return check(await supabase.from('tasks').delete().eq('id', o.taskId));
    case 'split':
      return check(await supabase.rpc(RPC.splitTask, { p_task: o.taskId, p_parts: o.parts }));
    case 'park':
      return check(await supabase.rpc(RPC.parkTangent, { p_id: o.id, p_body: o.body }));
  }
}

// ── notices: what the screen says about the queue ──────────────────────────────────────────────

let rejected: { at: number; op: DayOp['op'] } | null = null;
const noticeListeners = new Set<() => void>();
const setRejected = (v: typeof rejected) => {
  rejected = v;
  noticeListeners.forEach((l) => l());
};

export const outbox = createOutbox<DayOp>({
  storage: kv,
  execute,
  // Fold the landed write into every cached day before it leaves the queue: no flicker.
  onSynced: (o) => {
    queryClient.setQueriesData<DayData>({ queryKey: ['day'] }, (d) => (d?.kind === 'day' ? { ...d, blocks: applyOp(d.blocks, o) } : d));
  },
  onRejected: (o) => {
    setRejected({ at: Date.now(), op: o.op });
    void queryClient.invalidateQueries({ queryKey: ['day'] });
  },
  onDrained: () => {
    void queryClient.invalidateQueries({ queryKey: ['day'] });
    void queryClient.invalidateQueries({ queryKey: ['stats'] });
  },
});

// Retry whenever the app comes back to the foreground, or the browser says it is online again.
AppState.addEventListener('change', (s) => {
  if (s === 'active') void outbox.flush();
});
if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', () => void outbox.flush());

/** Point the queue at the signed-in user (null on sign-out). Called once from the root layout. */
export function useOutboxUser(uid: string | null) {
  useEffect(() => {
    outbox.use(uid ? `stickler.outbox.${uid}` : null);
    if (uid) void outbox.flush();
  }, [uid]);
}

export interface SyncState {
  pending: readonly DayOp[];
  /** True when a write has failed to send at least once (we are probably offline). */
  waiting: boolean;
  rejected: { at: number; op: DayOp['op'] } | null;
}

const items = () => outbox.items();
export function useSync(): SyncState {
  const queue = useSyncExternalStore(outbox.subscribe, items, items);
  const r = useSyncExternalStore(
    (l) => {
      noticeListeners.add(l);
      return () => noticeListeners.delete(l);
    },
    () => rejected,
    () => rejected,
  );
  return useMemo(
    () => ({ pending: queue.map((i) => i.payload as DayOp), waiting: queue.some((i) => i.attempts > 0), rejected: r }),
    [queue, r],
  );
}
export const clearRejected = () => setRejected(null);

// ── reads ──────────────────────────────────────────────────────────────────────────────────────

function cached<T>(key: readonly unknown[]): T | undefined {
  return kv.getJSON<T>(cacheKey(key)) ?? undefined;
}

/** Today, or another day (`date`), with every pending write laid on top. */
export function useDay(uid: string | null, date: string | null, opts: { generate?: boolean } = {}) {
  const key = uid ? keys.day(uid, date ?? TODAY) : ['day', 'none'];
  const q = useQuery<DayData>({
    queryKey: key,
    queryFn: () => (date ? fetchDay(uid!, date, !!opts.generate) : fetchToday(uid!)),
    enabled: !!uid,
    initialData: () => (uid ? cached<DayData>(key) : undefined),
    initialDataUpdatedAt: 0, // the device copy is shown at once and refreshed straight away
  });
  const { pending } = useSync();
  const data = useMemo<DayData | undefined>(
    () => (q.data?.kind === 'day' ? { ...q.data, blocks: applyOps(q.data.blocks, pending) } : q.data),
    [q.data, pending],
  );
  return { data, failed: q.isError && !q.data, refetch: q.refetch };
}

export function useStats(uid: string | null) {
  const key = uid ? keys.stats(uid) : ['stats', 'none'];
  return useQuery<PlayerStats>({
    queryKey: key,
    queryFn: () => fetchStats(uid!),
    enabled: !!uid,
    initialData: () => (uid ? cached<PlayerStats>(key) : undefined),
    initialDataUpdatedAt: 0,
  });
}

export function useLiveSession(uid: string | null) {
  return useQuery({ queryKey: uid ? keys.live(uid) : ['liveSession', 'none'], queryFn: () => fetchLiveSession(uid!), enabled: !!uid });
}

/** XP a task pays when ticked: the same sum fn_complete_task does. */
export const xpOf = (t: Pick<DayTask, 'priority' | 'isRescue'>) => Math.round(XP.task[t.priority] * (t.isRescue ? XP.rescueMultiplier : 1));

/**
 * XP that pending ticks will add once they land, so the header moves the moment a box is ticked
 * (and keeps moving offline). The server's total replaces it as soon as the queue drains.
 */
export function pendingXp(serverBlocks: readonly DayBlock[], pending: readonly DayOp[]): number {
  const tasks = new Map(serverBlocks.flatMap((b) => b.tasks).map((t) => [t.id, t]));
  let delta = 0;
  for (const o of pending) {
    const t = tasks.get(o.op === 'complete' || o.op === 'uncomplete' ? o.taskId : '');
    if (!t) continue;
    delta += o.op === 'complete' ? (t.done ? 0 : xpOf(t)) : t.done ? -xpOf(t) : 0;
  }
  return delta;
}

// ── writes ─────────────────────────────────────────────────────────────────────────────────────

export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export const dayActions = {
  toggle(t: DayTask) {
    outbox.enqueue('rpc', t.done ? { op: 'uncomplete', taskId: t.id } : { op: 'complete', taskId: t.id }, {
      fn: t.done ? RPC.uncompleteTask : RPC.completeTask,
    });
  },
  add(uid: string, block: DayBlock, title: string, priority: TaskPriority, estimateMinutes: number | null = null) {
    outbox.enqueue(
      'insert',
      { op: 'add', task: { id: newId(), userId: uid, blockId: block.id, title, priority, estimateMinutes, position: nextPosition(block) } },
      { table: 'tasks' },
    );
  },
  edit(t: DayTask, title: string) {
    if (title.trim() && title.trim() !== t.title) outbox.enqueue('update', { op: 'edit', taskId: t.id, title: title.trim() }, { table: 'tasks' });
  },
  setPriority(t: DayTask, priority: TaskPriority) {
    if (priority !== t.priority) outbox.enqueue('update', { op: 'priority', taskId: t.id, priority }, { table: 'tasks' });
  },
  remove(t: DayTask) {
    outbox.enqueue('delete', { op: 'delete', taskId: t.id, wasDone: t.done }, { table: 'tasks' });
  },
  split(t: DayTask, labels: readonly [string, string, string]) {
    outbox.enqueue('rpc', { op: 'split', taskId: t.id, parts: splitParts(t, labels, newId) }, { fn: RPC.splitTask });
  },
  park(body: string) {
    outbox.enqueue('rpc', { op: 'park', id: newId(), body: body.trim() }, { fn: RPC.parkTangent });
  },
};
