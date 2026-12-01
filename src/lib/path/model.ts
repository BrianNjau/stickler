// The Path and the weekly review, as the app reads them. Pure: no React, no network (unit-tested
// under Node). Every figure is the server's (fn_path, fn_weekly_review); this only shapes it.

export type Destination = 'role' | 'build';
export type StageRule = 'milestones' | 'skill' | 'manual';

export interface PathMilestone {
  id: string;
  title: string;
  detail: string | null;
  skill: string | null;
  targetLabel: string | null;
  targetDate: string | null;
  keystone: boolean;
  done: boolean;
  xp: number;
  tokens: number;
}

export interface PathStage {
  id: string;
  title: string;
  description: string | null;
  done: boolean;
  rule: StageRule;
  /** For a 'milestones' rule: the milestones it waits for. */
  milestones: PathMilestone[];
  /** For a 'skill' rule. */
  skill: { key: string; label: string; need: number; have: number } | null;
}

export interface PathTrack {
  id: string;
  key: string;
  title: string;
  goalLine: string | null;
  destination: Destination;
  stages: PathStage[];
  done: number;
}

export interface PathData {
  goal: { title: string; why: string | null };
  plan: { summary: string | null; northStar: string | null };
  tracks: PathTrack[];
  milestones: PathMilestone[];
  /** This week's XP per skill, with labels. */
  week: { key: string; label: string; xp: number }[];
}

type J = unknown;
const o = (j: J): Record<string, J> => (j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, J>) : {});
const a = (j: J): J[] => (Array.isArray(j) ? j : []);
const s = (j: J): string | null => (typeof j === 'string' && j ? j : null);
const n = (j: J): number => (typeof j === 'number' ? j : typeof j === 'string' && j !== '' && !Number.isNaN(Number(j)) ? Number(j) : 0);

/** fn_path → PathData. Null: no active plan. */
export function parsePath(j: J): PathData | null {
  const root = o(j);
  if (!root.plan) return null;
  const labels = new Map(a(root.skills).map((x) => [s(o(x).key) ?? '', s(o(x).label) ?? s(o(x).key) ?? '']));
  const milestones: PathMilestone[] = a(root.milestones).map((x) => {
    const m = o(x);
    return {
      id: s(m.id) ?? '',
      title: s(m.title) ?? '',
      detail: s(m.detail),
      skill: s(m.skill),
      targetLabel: s(m.target_label),
      targetDate: s(m.target_date),
      keystone: m.keystone === true,
      done: !!m.completed_at,
      xp: n(m.xp),
      tokens: n(m.tokens),
    };
  });
  const byId = new Map(milestones.map((m) => [m.id, m]));
  const tracks: PathTrack[] = a(root.tracks).map((x) => {
    const t = o(x);
    const stages: PathStage[] = a(t.stages).map((y) => {
      const st = o(y);
      const rule: StageRule = st.rule === 'milestones' || st.rule === 'skill' ? st.rule : 'manual';
      const key = s(st.skill);
      return {
        id: s(st.id) ?? '',
        title: s(st.title) ?? '',
        description: s(st.description),
        done: !!st.completed_at,
        rule,
        milestones: rule === 'milestones' ? a(st.milestones).flatMap((id) => byId.get(String(id)) ?? []) : [],
        skill: rule === 'skill' && key ? { key, label: labels.get(key) || key, need: n(st.skill_need), have: n(st.skill_have) } : null,
      };
    });
    return {
      id: s(t.id) ?? '',
      key: s(t.key) ?? '',
      title: s(t.title) ?? '',
      goalLine: s(t.goal_line),
      destination: t.destination === 'build' ? 'build' : 'role',
      stages,
      done: stages.filter((x) => x.done).length,
    };
  });
  const week = Object.entries(o(root.week)).map(([key, xp]) => ({ key, label: labels.get(key) || key, xp: n(xp) }));
  for (const [key, label] of labels) if (key && !week.some((w) => w.key === key)) week.push({ key, label, xp: 0 });
  return {
    goal: { title: s(o(root.goal).title) ?? '', why: s(o(root.goal).why) },
    plan: { summary: s(o(root.plan).summary), northStar: s(o(root.plan).north_star) },
    tracks,
    milestones,
    week: week.sort((x, y) => x.xp - y.xp || x.label.localeCompare(y.label)),
  };
}

export interface DestinationView {
  key: Destination;
  tracks: PathTrack[];
  done: number;
  total: number;
  /** 0–1 */
  progress: number;
}

/** The two Endgame destinations, always both, with what feeds each. */
export function destinations(p: PathData): [DestinationView, DestinationView] {
  const view = (key: Destination): DestinationView => {
    const tracks = p.tracks.filter((t) => t.destination === key);
    const total = tracks.reduce((x, t) => x + t.stages.length, 0);
    const done = tracks.reduce((x, t) => x + t.done, 0);
    return { key, tracks, done, total, progress: total ? done / total : 0 };
  };
  return [view('role'), view('build')];
}

/** "You are here": the first unfinished stage of a track (null: the track is complete). */
export const currentStage = (t: PathTrack): PathStage | null => t.stages.find((x) => !x.done) ?? null;

/** The destination to open on: the one with a stage in progress, the role first. */
export function openingDestination(p: PathData): Destination {
  const [role, build] = destinations(p);
  if (role.tracks.some((t) => currentStage(t))) return 'role';
  if (build.tracks.some((t) => currentStage(t))) return 'build';
  return role.tracks.length ? 'role' : 'build';
}

// ── the weekly review ────────────────────────────────────────────────────────────────────────────

export interface WeeklyReview {
  from: string;
  to: string;
  restDay: boolean;
  focusMinutes: number;
  tasksPlanned: number;
  tasksDone: number;
  skills: { key: string; label: string; xp: number }[];
  neglected: string[];
  milestonesDone: { title: string; keystone: boolean }[];
  milestonesSlipped: { title: string; target: string | null }[];
  pace: { timed: number; needed: number; factor: number | null; applied: boolean };
}

export function parseReview(j: J): WeeklyReview {
  const r = o(j);
  const p = o(r.pace);
  return {
    from: s(r.from) ?? '',
    to: s(r.to) ?? '',
    restDay: r.rest_day === true,
    focusMinutes: n(r.focus_minutes),
    tasksPlanned: n(r.tasks_planned),
    tasksDone: n(r.tasks_done),
    skills: a(r.skills).map((x) => ({ key: s(o(x).key) ?? '', label: s(o(x).label) ?? '', xp: n(o(x).xp) })),
    neglected: a(r.neglected).flatMap((x) => (typeof x === 'string' ? [x] : [])),
    milestonesDone: a(r.milestones_done).map((x) => ({ title: s(o(x).title) ?? '', keystone: o(x).keystone === true })),
    milestonesSlipped: a(r.milestones_slipped).map((x) => ({ title: s(o(x).title) ?? '', target: s(o(x).target) })),
    pace: { timed: n(p.timed), needed: n(p.needed) || 20, factor: p.factor == null ? null : n(p.factor), applied: p.applied === true },
  };
}

/**
 * What the review may honestly offer about pace:
 *  - 'notEnough': fewer timed tasks than the threshold — say so, offer no number;
 *  - 'onTheMoney': the factor is within 10% — nothing to rescale;
 *  - 'offer': a real factor, as a percentage optimistic (or pessimistic), one tap to apply;
 *  - 'applied': already rescaled this week.
 */
export type PaceOffer =
  | { kind: 'notEnough'; timed: number; needed: number }
  | { kind: 'onTheMoney'; factor: number }
  | { kind: 'offer'; factor: number; percent: number; direction: 'optimistic' | 'pessimistic' }
  | { kind: 'applied' };

export function paceOffer(r: WeeklyReview): PaceOffer {
  if (r.pace.applied) return { kind: 'applied' };
  if (r.pace.factor == null || r.pace.timed < r.pace.needed) return { kind: 'notEnough', timed: r.pace.timed, needed: r.pace.needed };
  const f = r.pace.factor;
  if (Math.abs(f - 1) < 0.1) return { kind: 'onTheMoney', factor: f };
  return { kind: 'offer', factor: f, percent: Math.round(Math.abs(f - 1) * 100), direction: f > 1 ? 'optimistic' : 'pessimistic' };
}
