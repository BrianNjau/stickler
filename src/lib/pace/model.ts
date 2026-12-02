// The pace keeper's model. Pure: no React, no network, no device APIs, so it is unit-tested under
// Node, including whole simulated days of notifications.
//
// Pace is computed here from the day the app already has (the same sum as fn_pace in
// 13_pace.sql). fn_pace is only the cross-check, called on foreground, block start and end, and
// task completion; nothing polls it.
//
// Notifications are planned ahead as local notifications, so they fire with the app closed. The
// rules, per day:
//   - nothing on a rest day, nothing once the day is complete or called, nothing if notifications
//     are off;
//   - at most two behind-pace nudges, each only inside the workday window. A nudge fires when the day
//     *crosses* into "behind by 3"; the next one is only armed once the user has caught back up. A
//     day that is simply abandoned crosses once, so it gets exactly one;
//   - exactly one sweep, 30 minutes after the workday ends (never later than 21:00).
// Every plan is "replace everything with this list", under ids that are stable per day, so planning
// again (as often as the app likes) can never stack a second copy of anything.

export type Priority = 'side' | 'main' | 'boss';

export interface PaceTask {
  id: string;
  blockId: string;
  title: string;
  priority: Priority;
  position: number;
  done: boolean;
}

export interface PaceBlock {
  id: string;
  title: string;
  kind: string;
  /** "HH:MM" */
  start: string;
  end: string;
  position: number;
  tasks: readonly PaceTask[];
}

export const BEHIND_AT = 3;
export const MAX_NUDGES = 2;
export const RECOVERY_MINUTES = 20;
export const SWEEP_SPRINT_MINUTES = 15;
const SWEEP_AFTER = 30;
const SWEEP_LATEST = 21 * 60;
const DAY = 24 * 60;

export const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Work blocks: never a break, a commitment or a journey (WP9: a commitment is never something to be behind on). */
const work = (blocks: readonly PaceBlock[]) => blocks.filter((b) => b.kind !== 'break' && b.kind !== 'commitment' && b.kind !== 'commute');
/** The work blocks pace counts: not one that was over before the day was laid out. */
const counted = (blocks: readonly PaceBlock[], paceFrom: number | null) =>
  work(blocks).filter((b) => paceFrom == null || minutesOf(b.end) > paceFrom);

export interface PaceView {
  total: number;
  done: number;
  expected: number;
  behind: number;
  /** The first work block has begun. */
  started: boolean;
  /** 0–1 */
  donePct: number;
  expectedPct: number;
}

/**
 * Where the day stands at `nowMin` (minutes since local midnight): fn_pace's sum, on the device.
 * `paceFrom` (day_plans.pace_from, in minutes): when the day was laid out inside its window. Nothing
 * that was already past at that moment counts, so a day is never behind for time that went by before
 * the plan existed.
 */
export function paceAt(blocks: readonly PaceBlock[], nowMin: number, paceFrom: number | null = null): PaceView {
  let total = 0;
  let done = 0;
  let expected = 0;
  const ws = counted(blocks, paceFrom);
  for (const b of ws) {
    const n = b.tasks.length;
    const st = Math.max(minutesOf(b.start), paceFrom ?? 0);
    const en = minutesOf(b.end);
    total += n;
    done += b.tasks.filter((t) => t.done).length;
    const f = nowMin >= en ? 1 : nowMin <= st ? 0 : (nowMin - st) / Math.max(1, en - st);
    expected += n * f;
  }
  const exp = Math.round(expected);
  const first = ws.reduce((m, b) => Math.min(m, minutesOf(b.start)), Infinity);
  return {
    total,
    done,
    expected: exp,
    behind: Math.max(0, exp - done),
    started: ws.length > 0 && nowMin >= first,
    donePct: total ? done / total : 0,
    expectedPct: total ? Math.min(1, exp / total) : 0,
  };
}

const RANK: Record<Priority, number> = { boss: 0, main: 1, side: 2 };

/** Unfinished tasks, most important first (boss, main, side), then in the order of the day. */
export function openTasks(blocks: readonly PaceBlock[]): (PaceTask & { block: PaceBlock })[] {
  return work(blocks)
    .slice()
    .sort((x, y) => x.position - y.position)
    .flatMap((b) =>
      b.tasks
        .filter((t) => !t.done)
        .slice()
        .sort((x, y) => x.position - y.position)
        .map((t) => ({ ...t, block: b })),
    )
    .sort((x, y) => RANK[x.priority] - RANK[y.priority]);
}

/** The banner's question: is the user behind enough to be offered a recovery sprint? */
export const isBehind = (p: PaceView) => p.started && p.behind >= BEHIND_AT && p.done < p.total;

/** 30 minutes after the workday ends, but never later than 21:00. */
export const sweepMinute = (workdayEnd: number) => Math.min(workdayEnd + SWEEP_AFTER, SWEEP_LATEST);

/**
 * The first minute after `fromMin` at which, if nothing more gets done, the day is behind by three:
 * when a behind-pace nudge would be due. Only inside the workday window. Null: it never gets there.
 */
export function crossingMinute(
  blocks: readonly PaceBlock[],
  fromMin: number,
  windowStart: number,
  windowEnd: number,
  paceFrom: number | null = null,
): number | null {
  const last = work(blocks).reduce((m, b) => Math.max(m, minutesOf(b.end)), 0);
  const end = Math.min(windowEnd, last, DAY - 1);
  for (let m = Math.max(fromMin + 1, windowStart); m <= end; m++) {
    if (paceAt(blocks, m, paceFrom).behind >= BEHIND_AT) return m;
  }
  return null;
}

// ── time in the user's zone ───────────────────────────────────────────────────────────────────

export interface LocalClock {
  /** YYYY-MM-DD */
  date: string;
  /** Minutes since local midnight. */
  minutes: number;
}

function parts(zone: string, epoch: number) {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  } catch {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  }
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(new Date(epoch))) p[x.type] = x.value;
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), s: Number(p.second) };
}

/** The user's local date and time of day at `epoch`. */
export function localClock(zone: string, epoch: number): LocalClock {
  const p = parts(zone, epoch);
  return { date: `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`, minutes: p.h * 60 + p.mi };
}

/** The epoch of `minutes` past local midnight on `date`, in `zone` (DST-safe to the minute). */
export function epochAt(zone: string, date: string, minutes: number): number {
  const [y, mo, d] = date.split('-').map(Number);
  const wall = Date.UTC(y ?? 1970, (mo ?? 1) - 1, d ?? 1, 0, minutes);
  const offset = (t: number) => {
    const p = parts(zone, t);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - t;
  };
  const first = wall - offset(wall);
  return wall - offset(first);
}

export const addDays = (date: string, n: number): string => {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (mo ?? 1) - 1, (d ?? 1) + n)).toISOString().slice(0, 10);
};

// ── the notification plan ─────────────────────────────────────────────────────────────────────

/** Everything the planner needs to know about one day. */
export interface DayFacts {
  /** YYYY-MM-DD, the user's local date. */
  date: string;
  restDay: boolean;
  /** "Call it a day" was pressed (day_plans.closed_at). */
  closed: boolean;
  blocks: readonly PaceBlock[];
  /** day_plans.pace_from in minutes: pace ignores what was past when the day was laid out. */
  paceFrom?: number | null;
  /**
   * day_plans.usable_end in minutes: when the last leg home leaves, if that is before the workday
   * window closes (WP9). The day really ends then: nudges stop, and the sweep follows it.
   */
  realEnd?: number | null;
}

/** The end of the usable day: the real one (the last leg home) when it is earlier than the window's. */
export const dayEnd = (day: Pick<DayFacts, 'realEnd'>, settings: Pick<PlanSettings, 'workdayEnd'>) =>
  day.realEnd != null ? Math.min(day.realEnd, settings.workdayEnd) : settings.workdayEnd;

export interface PlanSettings {
  zone: string;
  notificationsOn: boolean;
  /** Minutes since midnight. */
  workdayStart: number;
  workdayEnd: number;
}

export type NoticeKind = 'nudge' | 'sweep';

export interface Planned {
  /** Stable per day and slot: planning again replaces, never adds. */
  id: string;
  kind: NoticeKind;
  date: string;
  /** Epoch ms. */
  at: number;
  /** For the copy: how far behind the day will be when it fires. */
  behind: number;
}

/** Per day: what has already fired, and whether a nudge is armed. Persisted on the device. */
export interface DayLedger {
  nudges: number;
  armed: boolean;
  sweep: boolean;
}

export type Ledger = Record<string, DayLedger>;

const freshDay = (): DayLedger => ({ nudges: 0, armed: true, sweep: false });

/**
 * Reconcile: what is still to come, for each known day. `scheduled` is what was planned last time;
 * anything in it whose time has passed has fired (the OS delivered it, app open or not), and is
 * counted before the new plan is made. Returns the new ledger and the complete list to schedule
 * (everything else is cancelled).
 */
export function plan(input: { ledger: Ledger; scheduled: readonly Planned[]; days: readonly DayFacts[]; settings: PlanSettings; now: number }): {
  ledger: Ledger;
  schedule: Planned[];
} {
  const { settings, now } = input;
  const today = localClock(settings.zone, now);
  const ledger: Ledger = {};
  // Keep a week of history; older days can never fire again.
  for (const [d, l] of Object.entries(input.ledger)) if (d >= addDays(today.date, -7)) ledger[d] = { ...l };

  // 1. What fired since last time.
  for (const p of input.scheduled) {
    if (p.at > now) continue;
    const l = (ledger[p.date] ??= freshDay());
    if (p.kind === 'nudge') {
      l.nudges += 1;
      l.armed = false;
    } else {
      l.sweep = true;
    }
  }

  // 2. What is still to come.
  const schedule: Planned[] = [];
  for (const day of input.days) {
    if (day.date < today.date) continue;
    const l = (ledger[day.date] ??= freshDay());
    const open = openTasks(day.blocks).length;
    if (!settings.notificationsOn || day.restDay || day.closed || open === 0) continue;

    const nowMin = day.date === today.date ? today.minutes : -1;
    const behindNow = paceAt(day.blocks, nowMin, day.paceFrom ?? null).behind;
    // Caught back up: the next fall behind may nudge again (up to the cap).
    if (behindNow < BEHIND_AT) l.armed = true;
    else if (l.armed) {
      // Already behind with no nudge pending: the crossing happened while the app could see it (the
      // banner says it in the app) or before the app could plan it. Either way, not a notification.
      l.armed = false;
    }

    if (l.armed && l.nudges < MAX_NUDGES) {
      const m = crossingMinute(day.blocks, nowMin, settings.workdayStart, dayEnd(day, settings), day.paceFrom ?? null);
      if (m != null) {
        const at = epochAt(settings.zone, day.date, m);
        if (at > now) schedule.push({ id: `nudge:${day.date}:${l.nudges + 1}`, kind: 'nudge', date: day.date, at, behind: BEHIND_AT });
      }
    }

    if (!l.sweep) {
      const at = epochAt(settings.zone, day.date, sweepMinute(dayEnd(day, settings)));
      if (at > now) schedule.push({ id: `sweep:${day.date}`, kind: 'sweep', date: day.date, at, behind: 0 });
    }
  }
  return { ledger, schedule };
}

/** The sweep is due in the app (sheet) once its time has come, until it has been answered. */
export function sweepDue(day: DayFacts | null, settings: PlanSettings, now: number): boolean {
  if (!day || day.restDay || day.closed) return false;
  const today = localClock(settings.zone, now);
  if (day.date !== today.date) return false;
  if (openTasks(day.blocks).length === 0) return false;
  if (!paceAt(day.blocks, today.minutes, day.paceFrom ?? null).started) return false;
  return today.minutes >= sweepMinute(dayEnd(day, settings));
}
