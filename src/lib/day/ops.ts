// The day, and the writes the user makes to it. Pure: no React, no network, so it runs under Node.
//
// What the screen shows is always `applyOps(serverDay, pendingWrites)`: the last day the server sent,
// with every write still waiting in the outbox laid on top. That one rule gives three things:
//   optimistic — a tick shows the instant it is tapped;
//   offline    — a queued tick keeps showing after a restart, until the server has it;
//   rollback   — a write the server rejects leaves the queue, and the screen simply stops showing it.

export type TaskPriority = 'side' | 'main' | 'boss';

export interface DayTask {
  id: string;
  blockId: string;
  title: string;
  priority: TaskPriority;
  estimateMinutes: number | null;
  skill: string | null;
  isReview: boolean;
  isRescue: boolean;
  parentTaskId: string | null;
  position: number;
  done: boolean;
}

export interface DayBlock {
  id: string;
  title: string;
  kind: string;
  /** "HH:MM" */
  start: string;
  end: string;
  position: number;
  completed: boolean;
  tasks: DayTask[];
  /** WP9: where it happens (commitments and journeys), when it has a place. */
  placeId?: string | null;
  placeLabel?: string | null;
}

/** Where a journey's length came from: the user's default, their own time for the route, or Google. */
export type LegSource = 'default' | 'route' | 'traffic' | 'static';

/** A journey between two placed commitments, derived by the server (commute_legs). */
export interface DayLeg {
  id: string;
  blockId: string | null;
  fromId: string | null;
  toId: string | null;
  fromLabel: string | null;
  toLabel: string | null;
  /** "HH:MM" */
  depart: string;
  arrive: string;
  minutes: number;
  source: LegSource;
  /** Google's free-flow minutes and the buffer added to them, when that is the figure used. */
  staticMinutes: number | null;
  bufferMinutes: number | null;
}

/**
 * The blocks a session (and so the Snitch, the REC bar and every infraction) can run on, and the
 * blocks that hold tasks: never a break, a commitment or a journey.
 */
export const isFocusBlock = (kind: string) => kind !== 'break' && kind !== 'commitment' && kind !== 'commute';

/** Blocks a session may run on (a break can be timed): never a commitment or a journey. */
export const canTime = (kind: string) => kind !== 'commitment' && kind !== 'commute';

/** A type alias (not an interface) so it is assignable to the RPC's Json argument. */
export type SplitPart = {
  id: string;
  title: string;
  minutes: number;
  priority: TaskPriority;
};

export type DayOp =
  /** `actualMinutes`: focused time it took, when ticked during a session on its block (the learned pace). */
  | { op: 'complete'; taskId: string; actualMinutes?: number | null }
  | { op: 'uncomplete'; taskId: string }
  | { op: 'add'; task: { id: string; userId: string; blockId: string; title: string; priority: TaskPriority; estimateMinutes: number | null; position: number } }
  | { op: 'edit'; taskId: string; title: string }
  | { op: 'priority'; taskId: string; priority: TaskPriority }
  | { op: 'delete'; taskId: string; wasDone: boolean }
  /** parts[1].id is the task's own id: the original row becomes the middle part. */
  | { op: 'split'; taskId: string; parts: [SplitPart, SplitPart, SplitPart] }
  | { op: 'park'; id: string; body: string }
  /** The sweep's "move to tomorrow": the tasks leave this day (fn_defer_tasks lands them in the next). */
  | { op: 'defer'; taskIds: string[] }
  /** The sweep's "call it a day" (fn_close_day). No XP moves, nothing is penalised. */
  | { op: 'closeDay'; date: string };

const mapTasks = (blocks: DayBlock[], f: (t: DayTask, b: DayBlock) => DayTask[]): DayBlock[] =>
  blocks.map((b) => ({ ...b, tasks: b.tasks.flatMap((t) => f(t, b)) }));

/** One write, applied to the day. A write that refers to a task this day doesn't have is a no-op. */
export function applyOp(blocks: DayBlock[], o: DayOp): DayBlock[] {
  switch (o.op) {
    case 'complete':
    case 'uncomplete':
      return mapTasks(blocks, (t) => [t.id === o.taskId ? { ...t, done: o.op === 'complete' } : t]);
    case 'edit':
      return mapTasks(blocks, (t) => [t.id === o.taskId ? { ...t, title: o.title } : t]);
    case 'priority':
      return mapTasks(blocks, (t) => [t.id === o.taskId ? { ...t, priority: o.priority } : t]);
    case 'delete':
      return mapTasks(blocks, (t) => (t.id === o.taskId || t.parentTaskId === o.taskId ? [] : [t]));
    case 'add':
      return blocks.map((b) =>
        b.id !== o.task.blockId || b.tasks.some((t) => t.id === o.task.id)
          ? b
          : {
              ...b,
              tasks: [
                ...b.tasks,
                {
                  id: o.task.id,
                  blockId: b.id,
                  title: o.task.title,
                  priority: o.task.priority,
                  estimateMinutes: o.task.estimateMinutes,
                  skill: null,
                  isReview: false,
                  isRescue: false,
                  parentTaskId: null,
                  position: o.task.position,
                  done: false,
                },
              ],
            },
      );
    case 'split':
      return mapTasks(blocks, (t) => {
        if (t.id !== o.taskId) return [t];
        const [a, mid, c] = o.parts;
        // Already split (the server's copy came back): leave it alone.
        if (blocks.some((b) => b.tasks.some((x) => x.id === a.id))) return [t];
        const part = (p: SplitPart, i: number): DayTask => ({
          ...t,
          id: p.id,
          title: p.title,
          priority: p.priority,
          estimateMinutes: p.minutes,
          isReview: false,
          isRescue: i === 1 ? t.isRescue : false,
          parentTaskId: i === 1 ? null : t.id,
          position: t.position + i * 0.001,
        });
        return [part(a, 0), part(mid, 1), part(c, 2)];
      });
    case 'defer':
      return mapTasks(blocks, (t) => (o.taskIds.includes(t.id) && !t.done ? [] : [t]));
    case 'park':
    case 'closeDay':
      return blocks;
  }
}

export const applyOps = (blocks: DayBlock[], ops: readonly DayOp[]): DayBlock[] => ops.reduce(applyOp, blocks);

/** Every task of the day in display order (block, then position). Break blocks hold none. */
export const tasksOf = (blocks: DayBlock[]): DayTask[] =>
  [...blocks].sort((x, y) => x.position - y.position).flatMap((b) => [...b.tasks].sort((x, y) => x.position - y.position));

/** Long-press cycles side → main → boss → side, as the prototype does. */
export const nextPriority = (p: TaskPriority): TaskPriority => (p === 'side' ? 'main' : p === 'main' ? 'boss' : 'side');

/** A task this long (and not already a part, or already split) can be split. */
export const SPLIT_MIN_MINUTES = 25;
export function canSplit(t: DayTask, all: readonly DayTask[]): boolean {
  return !t.done && (t.estimateMinutes ?? 0) >= SPLIT_MIN_MINUTES && !t.parentTaskId && !all.some((x) => x.parentTaskId === t.id);
}

/**
 * Three steps out of one (prototype: data-split): a quarter to skim, half for the deep pass, a
 * quarter to recall it. Part titles are passed in, because words are copy and copy is data.
 */
export function splitParts(
  t: Pick<DayTask, 'id' | 'title' | 'estimateMinutes'>,
  labels: readonly [string, string, string],
  newId: () => string,
): [SplitPart, SplitPart, SplitPart] {
  const m = t.estimateMinutes ?? 30;
  const base = t.title.replace(/^Recall check: /, '');
  const quarter = Math.max(5, Math.round(m * 0.25));
  return [
    { id: newId(), title: `${base} — ${labels[0]}`, minutes: quarter, priority: 'side' },
    { id: t.id, title: `${base} — ${labels[1]}`, minutes: Math.max(5, Math.round(m * 0.5)), priority: 'main' },
    { id: newId(), title: `${base} — ${labels[2]}`, minutes: quarter, priority: 'side' },
  ];
}

/** Minutes since midnight for "HH:MM". */
const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * The block that is "now": the first unfinished work block that hasn't ended yet, else (the day is
 * over) the last work block. Null when the day has no work blocks.
 */
export function currentBlock(blocks: DayBlock[], nowMinutes: number): DayBlock | null {
  const work = [...blocks].filter((b) => isFocusBlock(b.kind)).sort((x, y) => x.position - y.position);
  return work.find((b) => !b.completed && mins(b.end) > nowMinutes) ?? work.at(-1) ?? null;
}

/** Where a new task goes in a block: after everything already there. */
export const nextPosition = (b: DayBlock) => b.tasks.reduce((p, t) => Math.max(p, Math.floor(t.position) + 1), 0);
