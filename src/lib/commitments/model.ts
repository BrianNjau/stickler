// WP9: the day that includes your life, as the app reads it. Pure: no React, no network (unit-tested
// under Node). Every figure is the server's (fn_add_commitment, fn_feasibility, fn_suggest_cuts,
// commute-check); this shapes it, and works out what adding one task costs without a round trip.

export type Verdict = 'fits' | 'tight' | 'not_possible';
/** Where a journey's length came from: the user's default, their own time for that route, or Google. */
export type LegSource = 'default' | 'route' | 'traffic' | 'static';
export type Priority = 'side' | 'main' | 'boss';

export interface Learned {
  /** Tasks timed in a session since the last rescale. */
  timed: number;
  /** How many it takes before a factor is quoted (the weekly review's rule). */
  needed: number;
  /** The measured factor, once there are enough timed tasks; null until then. */
  factor: number | null;
  /** What the plan actually uses (user_settings). */
  paceFactor: number;
  rampMinutes: number;
}

export interface Feasibility {
  verdict: Verdict;
  available: number;
  required: number;
  overflow: number;
  spare: number;
  travel: number;
  commitments: number;
  ramp: number;
  paceFactor: number;
  studyEnd: string | null;
  usableEnd: string | null;
  learned: Learned;
}

export interface Leg {
  to: string | null;
  depart: string;
  arrive: string;
  minutes: number;
  source: LegSource;
}

export interface LowTask {
  taskId: string;
  title: string;
  minutes: number;
  priority: Priority;
}

/** What adding (or removing) a commitment did to the rest of the day. */
export interface Impact {
  blockId: string | null;
  studyEndBefore: string | null;
  studyEndAfter: string | null;
  minutesLost: number;
  legs: Leg[];
  feasibility: Feasibility;
  lowest: LowTask | null;
}

export interface Cut {
  taskId: string;
  title: string;
  minutes: number;
}

type J = unknown;
const o = (j: J): Record<string, J> => (j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, J>) : {});
const a = (j: J): J[] => (Array.isArray(j) ? j : []);
const s = (j: J): string | null => (typeof j === 'string' && j ? j : null);
const n = (j: J): number => (typeof j === 'number' ? j : typeof j === 'string' && j !== '' && !Number.isNaN(Number(j)) ? Number(j) : 0);
const verdictOf = (v: J): Verdict => (v === 'tight' || v === 'not_possible' ? v : 'fits');
const sourceOf = (v: J): LegSource => (v === 'route' || v === 'traffic' || v === 'static' ? v : 'default');
const priorityOf = (v: J): Priority => (v === 'main' || v === 'boss' ? v : 'side');

export function parseFeasibility(j: J): Feasibility {
  const f = o(j);
  const l = o(f.learned);
  return {
    verdict: verdictOf(f.verdict),
    available: n(f.available_minutes),
    required: n(f.required_minutes),
    overflow: n(f.overflow_minutes),
    spare: n(f.spare_minutes),
    travel: n(f.travel_minutes),
    commitments: n(f.commitment_minutes),
    ramp: n(f.ramp_minutes),
    paceFactor: n(f.pace_factor) || 1,
    studyEnd: s(f.study_end),
    usableEnd: s(f.usable_end),
    learned: {
      timed: n(l.timed),
      needed: n(l.needed) || 20,
      factor: l.factor == null ? null : n(l.factor),
      paceFactor: n(l.pace_factor) || 1,
      rampMinutes: n(l.ramp_up_minutes),
    },
  };
}

const parseLow = (j: J): LowTask | null => {
  const t = o(j);
  const id = s(t.task_id);
  return id ? { taskId: id, title: s(t.title) ?? '', minutes: n(t.minutes), priority: priorityOf(t.priority) } : null;
};

export function parseImpact(j: J): Impact {
  const r = o(j);
  return {
    blockId: s(r.block_id),
    studyEndBefore: s(r.study_end_before),
    studyEndAfter: s(r.study_end_after),
    minutesLost: n(r.minutes_lost),
    legs: a(r.legs).map((x) => {
      const l = o(x);
      return { to: s(l.to), depart: s(l.depart) ?? '', arrive: s(l.arrive) ?? '', minutes: n(l.minutes), source: sourceOf(l.source) };
    }),
    feasibility: parseFeasibility(r.feasibility),
    lowest: parseLow(r.lowest),
  };
}

export const parseCuts = (j: J): Cut[] =>
  a(j).flatMap((x) => {
    const c = o(x);
    const id = s(c.task_id);
    return id ? [{ taskId: id, title: s(c.title) ?? '', minutes: n(c.minutes) }] : [];
  });

/** fn_feasibility's verdict rule: fits under 85% of the time left, tight up to all of it. */
export const verdictFor = (required: number, available: number): Verdict =>
  required === 0 || required <= available * 0.85 ? 'fits' : required <= available ? 'tight' : 'not_possible';

/**
 * What one more task costs the day, before it reaches the server: its minutes, at the learned pace,
 * against the study time the day has left. (A task without an estimate counts 20 minutes, as the
 * server does.)
 */
export function afterAddingTask(f: Feasibility, minutes: number | null): Feasibility {
  const required = Math.round(f.required + (minutes ?? 20) * f.paceFactor);
  return {
    ...f,
    required,
    verdict: verdictFor(required, f.available),
    overflow: Math.max(0, Math.ceil(required - f.available)),
    spare: Math.max(0, Math.floor(f.available - required)),
  };
}

export interface TaskLike {
  id: string;
  title: string;
  priority: Priority;
  estimateMinutes: number | null;
  isRescue: boolean;
  position: number;
  done: boolean;
}
export interface BlockLike {
  kind: string;
  start: string;
  tasks: readonly TaskLike[];
}

/** Blocks a task can live in: everything but breaks, commitments and journeys. */
export const isWorkKind = (kind: string) => kind !== 'break' && kind !== 'commitment' && kind !== 'commute';

/**
 * The lowest-priority unfinished task of the day (what "drop it or move it to tomorrow" offers), in
 * fn_suggest_cuts's order: side before main before boss, a rescue last, the latest in the day first.
 */
export function lowestTask(blocks: readonly BlockLike[], except: readonly string[] = []): LowTask | null {
  const rank: Record<Priority, number> = { side: 0, main: 1, boss: 2 };
  const all = blocks
    .filter((b) => isWorkKind(b.kind))
    .flatMap((b) => b.tasks.filter((t) => !t.done && !except.includes(t.id)).map((t) => ({ t, start: b.start })));
  all.sort(
    (x, y) =>
      rank[x.t.priority] - rank[y.t.priority] ||
      Number(x.t.isRescue) - Number(y.t.isRescue) ||
      y.start.localeCompare(x.start) ||
      y.t.position - x.t.position,
  );
  const first = all[0];
  return first ? { taskId: first.t.id, title: first.t.title, minutes: first.t.estimateMinutes ?? 20, priority: first.t.priority } : null;
}

/** "7:05", "07:05", "19:05", "1905", "7" → "HH:MM". Null: not a time. */
export function parseTime(text: string): string | null {
  const t = text.trim().replace('.', ':');
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] === undefined ? 0 : Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

/** The line-engine event for a verdict. */
export const verdictEvent = (v: Verdict) => (v === 'fits' ? 'feasibility_fits' : v === 'tight' ? 'feasibility_tight' : 'feasibility_not_possible');

/** The learned numbers, honestly: a factor only once the history supports one. */
export function learnedLine(l: Learned): { event: 'learned_known'; vars: { factor: string; minutes: number } } | { event: 'learned_unknown'; vars: { count: number } } {
  return l.factor != null && l.timed >= l.needed
    ? { event: 'learned_known', vars: { factor: l.paceFactor.toFixed(1), minutes: l.rampMinutes } }
    : { event: 'learned_unknown', vars: { count: l.timed } };
}

/** Saved places: a pasted "lat, lng" or a Google Maps link, as the pin. Null: not a location. */
export function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const t = text.trim();
  const m = /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/.exec(t) ?? /(?:[?&](?:q|query|ll|destination)=)(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/.exec(t) ?? /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(t);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}
