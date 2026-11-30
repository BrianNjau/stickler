// The session clock. Pure: no React, no network, no device APIs — unit-tested under Node.
//
// Every number on screen is focus_sessions.round_ends_at minus the server's "now" (src/lib/timer/
// serverTime.ts), never a count of ticks. The step functions mirror 10_session_engine.sql line for
// line, so the app can show where a session *should* be the moment it wakes — after a lock, a kill,
// or a day offline — and the server, when it hears the same steps, agrees to the millisecond.

export type SessionPhase = 'running' | 'paused' | 'break' | 'completed' | 'abandoned';

export interface SessionSnapshot {
  id: string;
  blockId: string;
  state: SessionPhase;
  /** During a break this is already the *next* round (the server increments it as the break starts). */
  roundIndex: number;
  roundsPlanned: number;
  roundMinutes: number;
  /** ISO. The end of the current round, or of the current break. */
  roundEndsAt: string | null;
  pausedAt: string | null;
  startedAt: string;
  endedAt: string | null;
  pausedMs: number;
  focusMs: number;
  awayMs: number;
  tripMs: number;
  driftCount: number;
  suspicion: number;
  preflightPassed: boolean;
}

export type Due = 'endRound' | 'resume' | null;

export interface ClockView {
  phase: SessionPhase;
  /** The round being worked, or (in a break) the one coming up. 1-based. */
  round: number;
  rounds: number;
  roundsDone: number;
  remainingMs: number;
  /** Length of the current stretch (round or break). */
  totalMs: number;
  /** 0 → 1: how much of the current stretch is used. */
  progress: number;
  /** What the server must be asked next, if anything. */
  due: Due;
  /** When the current stretch ends (epoch ms), if it is running. */
  endsAt: number | null;
}

export const MIN = 60_000;
const ms = (iso: string | null): number | null => (iso ? Date.parse(iso) : null);
const iso = (t: number) => new Date(t).toISOString();

export const isLive = (s: Pick<SessionSnapshot, 'state'> | null | undefined): boolean =>
  !!s && (s.state === 'running' || s.state === 'paused' || s.state === 'break');

/** What the clock reads at `now` (server epoch ms). */
export function readClock(s: SessionSnapshot, now: number, breakMinutes: number): ClockView {
  const ends = ms(s.roundEndsAt);
  const rounds = Math.max(1, s.roundsPlanned);
  const base = { round: s.roundIndex, rounds, roundsDone: s.roundIndex - 1 };
  switch (s.state) {
    case 'running':
    case 'break': {
      const totalMs = (s.state === 'running' ? s.roundMinutes : breakMinutes) * MIN;
      const remainingMs = ends == null ? 0 : Math.max(0, ends - now);
      return {
        ...base,
        phase: s.state,
        remainingMs,
        totalMs,
        progress: totalMs ? Math.min(1, 1 - remainingMs / totalMs) : 1,
        due: remainingMs > 0 ? null : s.state === 'running' ? 'endRound' : 'resume',
        endsAt: ends,
      };
    }
    case 'paused': {
      const totalMs = s.roundMinutes * MIN;
      const remainingMs = ends == null ? 0 : Math.max(0, ends - (ms(s.pausedAt) ?? now));
      return { ...base, phase: 'paused', remainingMs, totalMs, progress: totalMs ? 1 - remainingMs / totalMs : 1, due: null, endsAt: null };
    }
    default:
      return {
        phase: s.state,
        round: Math.min(s.roundIndex, rounds),
        rounds,
        roundsDone: s.state === 'completed' ? rounds : s.roundIndex - 1,
        remainingMs: 0,
        totalMs: 0,
        progress: 1,
        due: null,
        endsAt: null,
      };
  }
}

// ── The transitions (10_session_engine.sql) ─────────────────────────────────────────────────────

/** fn_end_round: only the running round `round` ends, once, and only when its time is up. */
export function stepEndRound(s: SessionSnapshot, now: number, breakMinutes: number, round: number | null = null): SessionSnapshot {
  const ends = ms(s.roundEndsAt);
  if (s.state !== 'running' || ends == null || ends > now + 5000 || (round != null && round !== s.roundIndex)) return s;
  const anchor = Math.min(now, ends);
  const focusMs = s.focusMs + s.roundMinutes * MIN;
  if (s.roundIndex >= s.roundsPlanned) return { ...s, state: 'completed', endedAt: iso(anchor), focusMs };
  return { ...s, state: 'break', roundIndex: s.roundIndex + 1, roundEndsAt: iso(anchor + breakMinutes * MIN), focusMs };
}

/** fn_resume_round: after a break (from when it was due, or `at` if cut short), or after a pause. */
export function stepResume(s: SessionSnapshot, at: number): SessionSnapshot {
  if (s.state === 'break') {
    const ends = ms(s.roundEndsAt) ?? at;
    return { ...s, state: 'running', roundEndsAt: iso(Math.min(at, ends) + s.roundMinutes * MIN) };
  }
  if (s.state === 'paused' && s.pausedAt) {
    const paused = ms(s.pausedAt) ?? at;
    const t = Math.max(at, paused);
    const ends = ms(s.roundEndsAt) ?? paused;
    return { ...s, state: 'running', roundEndsAt: iso(t + (ends - paused)), pausedMs: s.pausedMs + (t - paused), pausedAt: null };
  }
  return s;
}

/** fn_pause_session: a running round with time left pauses at `at`. */
export function stepPause(s: SessionSnapshot, at: number): SessionSnapshot {
  const ends = ms(s.roundEndsAt);
  if (s.state !== 'running' || ends == null || ends <= at) return s;
  return { ...s, state: 'paused', pausedAt: iso(at) };
}

/** fn_stop_session. */
export const stepStop = (s: SessionSnapshot, at: number): SessionSnapshot =>
  isLive(s) ? { ...s, state: 'abandoned', endedAt: iso(at) } : s;

/** fn_start_session's opening state, for a session started before the server has heard of it. */
export function startSnapshot(o: {
  id: string;
  blockId: string;
  at: number;
  rounds: number;
  minutes: number;
  preflight: boolean;
  skipped: boolean;
}): SessionSnapshot {
  return {
    id: o.id,
    blockId: o.blockId,
    state: 'running',
    roundIndex: 1,
    roundsPlanned: o.rounds,
    roundMinutes: o.minutes,
    roundEndsAt: iso(o.at + o.minutes * MIN),
    pausedAt: null,
    startedAt: iso(o.at),
    endedAt: null,
    pausedMs: 0,
    focusMs: 0,
    awayMs: 0,
    tripMs: 0,
    driftCount: 0,
    suspicion: o.preflight ? 0 : o.skipped ? 10 : 5,
    preflightPassed: o.preflight,
  };
}

/**
 * Where the session should be at `now` if every due step had been taken on time: what a phone that
 * was locked, backgrounded, killed or offline shows the instant it wakes, before the server says so.
 */
export function project(s: SessionSnapshot, now: number, breakMinutes: number): SessionSnapshot {
  let cur = s;
  for (let i = 0; i < cur.roundsPlanned * 2 + 2; i++) {
    const { due, endsAt } = readClock(cur, now, breakMinutes);
    if (due === 'endRound') cur = stepEndRound(cur, now, breakMinutes);
    else if (due === 'resume') cur = stepResume(cur, endsAt ?? now);
    else break;
  }
  return cur;
}

/**
 * The rest of the session as a timeline, from `now`: when each round and break will end if nobody
 * touches anything. Local notifications are scheduled from this, so they fire with the app closed.
 */
export function timeline(s: SessionSnapshot, now: number, breakMinutes: number): { at: number; kind: 'roundEnd' | 'breakEnd' | 'blockEnd'; round: number }[] {
  const out: { at: number; kind: 'roundEnd' | 'breakEnd' | 'blockEnd'; round: number }[] = [];
  let cur = project(s, now, breakMinutes);
  for (let i = 0; i < cur.roundsPlanned * 2 + 2 && (cur.state === 'running' || cur.state === 'break'); i++) {
    const ends = ms(cur.roundEndsAt);
    if (ends == null) break;
    if (cur.state === 'running') {
      out.push({ at: ends, kind: cur.roundIndex >= cur.roundsPlanned ? 'blockEnd' : 'roundEnd', round: cur.roundIndex });
      cur = stepEndRound(cur, ends, breakMinutes);
    } else {
      out.push({ at: ends, kind: 'breakEnd', round: cur.roundIndex });
      cur = stepResume(cur, ends);
    }
  }
  return out;
}

/** Time actually spent in the session (wall time minus pauses), for the REC strip. */
export function observedMs(s: SessionSnapshot, now: number): number {
  const start = ms(s.startedAt) ?? now;
  const end = isLive(s) ? now : (ms(s.endedAt) ?? now);
  const pausedNow = s.state === 'paused' && s.pausedAt ? end - (ms(s.pausedAt) ?? end) : 0;
  return Math.max(0, end - start - s.pausedMs - pausedNow);
}

/** "14:38". Rounds up, so a round never reads 00:00 while there is still time in it. */
export function formatClock(remainingMs: number): string {
  const t = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** "00:42:10". */
export function formatObserved(msIn: number): string {
  const t = Math.floor(Math.max(0, msIn) / 1000);
  return `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** Rounds and round length a block runs as: the same sum fn_start_session does. */
export function roundPlan(blockMinutes: number, roundMinutes: number, breakMinutes: number): { rounds: number; minutes: number } {
  const rounds = Math.max(1, Math.ceil(blockMinutes / (roundMinutes + breakMinutes)));
  const minutes = Math.max(5, Math.floor((blockMinutes - (rounds - 1) * breakMinutes) / rounds));
  return { rounds, minutes };
}

/** The prototype's thresholds (back(), openRecall, openAttention, urge, sprint). */
export const GUARD = {
  /** Away for less than this is a glance, not a departure. */
  graceMs: 5_000,
  /** A study trip at least this long asks for a brain receipt. */
  receiptAfterTripMs: 3 * MIN,
  /** "I was studying elsewhere" for at least this long also asks. */
  receiptAfterCheckinMs: MIN,
  /** At most one receipt demand in this window. */
  receiptCooldownMs: 10 * MIN,
  attentionTimeoutMs: 45_000,
  urgeHoldMs: 10 * MIN,
  sprintMs: 5 * MIN,
  /** A round that ended longer ago than this ends silently (its notification already rang). */
  chimeWindowMs: 15_000,
  /** Suspicion at which the Snitch runs hot. */
  hot: 60,
} as const;

/** The next attention check: 18–30 minutes away. */
export const attentionGap = (rand: () => number = Math.random) => (18 + rand() * 12) * MIN;

// ── Queued session writes ─────────────────────────────────────────────────────────────────────

export type InterruptionKind = 'drift' | 'study_trip' | 'attention_check' | 'snap_out';

export type SessionOp =
  | {
      op: 'sessionStart';
      id: string;
      blockId: string;
      at: number;
      rounds: number;
      minutes: number;
      preflight: boolean;
      skipped: boolean;
      intent: string | null;
    }
  /** `at` is when the round was due: the server anchors the break there too. */
  | { op: 'sessionEndRound'; sessionId: string; round: number; at: number }
  | { op: 'sessionResume'; sessionId: string; at: number }
  | { op: 'sessionPause'; sessionId: string; at: number }
  | { op: 'sessionStop'; sessionId: string; at: number }
  | { op: 'blockComplete'; sessionId: string | null; blockId: string }
  | { op: 'interruption'; id: string; sessionId: string; kind: InterruptionKind; awayMs: number; source: string | null; note: string | null }
  | { op: 'receipt'; id: string; sessionId: string; body: string; source: string | null }
  | { op: 'urgeSurfed'; key: string };

const SESSION_OPS = new Set<string>(['sessionStart', 'sessionEndRound', 'sessionResume', 'sessionPause', 'sessionStop', 'blockComplete', 'interruption', 'receipt', 'urgeSurfed']);
export const isSessionOp = (o: { op: string }): o is SessionOp => SESSION_OPS.has(o.op);

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** One queued write applied to the session (null: no session yet). */
export function applySessionOp(s: SessionSnapshot | null, o: SessionOp, breakMinutes: number): SessionSnapshot | null {
  if (o.op === 'sessionStart') {
    if (s?.id === o.id) return s; // the server already has it
    return startSnapshot(o);
  }
  if (!s) return s;
  switch (o.op) {
    case 'sessionEndRound':
      return s.id === o.sessionId ? stepEndRound(s, o.at, breakMinutes, o.round) : s;
    case 'sessionResume':
      return s.id === o.sessionId ? stepResume(s, o.at) : s;
    case 'sessionPause':
      return s.id === o.sessionId ? stepPause(s, o.at) : s;
    case 'sessionStop':
      return s.id === o.sessionId ? stepStop(s, o.at) : s;
    case 'blockComplete':
      return s.blockId === o.blockId && isLive(s) ? { ...s, state: 'completed', endedAt: s.endedAt ?? s.roundEndsAt } : s;
    case 'interruption': {
      if (s.id !== o.sessionId) return s;
      switch (o.kind) {
        case 'drift':
          return { ...s, driftCount: s.driftCount + 1, awayMs: s.awayMs + o.awayMs, suspicion: clamp(s.suspicion + 25) };
        case 'study_trip':
          return { ...s, tripMs: s.tripMs + o.awayMs };
        case 'snap_out':
          return { ...s, suspicion: clamp(s.suspicion - 5) };
        case 'attention_check':
          return o.source === 'yes' ? { ...s, suspicion: clamp(s.suspicion - 5) } : o.source === 'no' ? { ...s, suspicion: clamp(s.suspicion + 3) } : s;
      }
      return s;
    }
    case 'receipt':
      return s.id === o.sessionId ? { ...s, suspicion: clamp(s.suspicion - 10) } : s;
    case 'urgeSurfed':
      return s;
  }
}

export const applySessionOps = (s: SessionSnapshot | null, ops: readonly SessionOp[], breakMinutes: number) =>
  ops.reduce<SessionSnapshot | null>((cur, o) => applySessionOp(cur, o, breakMinutes), s);

/** XP the pending session ops will pay once they land (the header moves at once, offline too). */
export function pendingSessionXp(ops: readonly SessionOp[]): number {
  let xp = 0;
  for (const o of ops) {
    if (o.op === 'sessionStart' && o.preflight) xp += 10;
    else if (o.op === 'sessionEndRound') xp += 15;
    else if (o.op === 'receipt') xp += 15;
    else if (o.op === 'urgeSurfed') xp += 5;
    else if (o.op === 'interruption' && o.kind === 'snap_out') xp += 10;
    else if (o.op === 'interruption' && o.kind === 'attention_check' && o.source === 'yes') xp += 5;
  }
  return xp;
}

/** The combo a clean block would pay with, for the celebration before the server answers. */
export const comboMultiplier = (combo: number) => Math.min(2, 1 + 0.25 * Math.max(0, combo - 1));
