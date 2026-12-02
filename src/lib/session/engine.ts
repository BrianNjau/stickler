// The session engine: the one place that moves a session forward. Mounted once (root layout).
//
// The clock is server truth. Remaining time is always round_ends_at minus the server's now
// (serverNow). The 1-second interval below never accumulates anything: it only asks "is something
// due?" and lets the screen re-render. When a round or break is due — on a tick, or the instant the
// app returns from the background, a lock, or a kill — the engine queues the replay-safe RPC for each
// step that came due, stamped with when it was due, so the session lands where it *should* be.
// Those writes go through the same outbox as ticks, so a round finished in airplane mode syncs once
// the connection is back.
import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useStore } from 'zustand';

import type { Database } from '@shared/database.types';

import { getAccount } from '../account';
import { prefs as devicePrefs } from '../prefs';
import { canTime, type DayTask } from '../day/ops';
import { dayActions, newId, outbox, useSync } from '../day/sync';
import { track } from '../events';
import { scheduleSessionAlerts, ensureNotificationPermission } from '../notifications';
import { supabase } from '../supabase';
import {
  applySessionOps,
  attentionGap,
  GUARD,
  isLive,
  isSessionOp,
  observedMs,
  project,
  readClock,
  roundPlan,
  stepEndRound,
  stepResume,
  timeline,
  type ClockView,
  type InterruptionKind,
  type SessionOp,
  type SessionSnapshot,
} from '../timer/clock';
import { serverClock, serverNow, syncServerTime } from '../timer/serverTime';
import { fetchLiveSession, fetchSessionById, toSnapshot } from './api';
import { session, useSessionStore, type SessionBlock } from './store';
import { haptic } from '@/ui/haptics';
import { chime } from '@/ui/sound';

type SessionRow = Database['public']['Tables']['focus_sessions']['Row'];

function prefs() {
  const s = getAccount()?.settings;
  return {
    roundMinutes: s?.round_minutes ?? 25,
    breakMinutes: s?.break_minutes ?? 3,
    attentionOn: s?.attention_checks_on ?? true,
    notificationsOn: s?.notifications_on ?? true,
    snitch: s?.snitch_intensity ?? 2,
    sounds: devicePrefs.soundsOn(),
  };
}

const pendingSessionOps = (): SessionOp[] => outbox.payloads().filter(isSessionOp);

/** The server's copy with every queued session write on top (not yet projected to now). */
export function currentSession(): SessionSnapshot | null {
  return applySessionOps(session.get().server, pendingSessionOps(), prefs().breakMinutes);
}

const enqueue = (o: SessionOp) => outbox.enqueue('rpc', o, { fn: o.op });
// RN 0.88 types currentState loosely; anything unknown counts as not in the foreground.
let appState: AppStateStatus = (AppState.currentState as AppStateStatus | null | undefined) ?? 'unknown';
const foreground = () => appState === 'active';

// ── the tick ──────────────────────────────────────────────────────────────────────────────────

let lastAlertKey = '';

/** Bring the session up to the server's now. Safe to call any time, as often as you like. */
export function tick(): void {
  const s = currentSession();
  const { breakMinutes, attentionOn, notificationsOn, snitch, sounds } = prefs();
  const now = serverNow();
  const st = session.get();

  if (s && isLive(s)) {
    // 1. Every step that has come due, in order, stamped with when it was due.
    let cur = s;
    for (let i = 0; i < cur.roundsPlanned * 2 + 2; i++) {
      const v = readClock(cur, now, breakMinutes);
      if (v.due === 'endRound' && v.endsAt != null) {
        enqueue({ op: 'sessionEndRound', sessionId: cur.id, round: cur.roundIndex, at: v.endsAt });
        track('round_completed', { session_id: cur.id, round: cur.roundIndex });
        cur = stepEndRound(cur, v.endsAt, breakMinutes, cur.roundIndex);
        feedback(v.endsAt, now);
      } else if (v.due === 'resume' && v.endsAt != null) {
        enqueue({ op: 'sessionResume', sessionId: cur.id, at: v.endsAt });
        cur = stepResume(cur, v.endsAt);
        feedback(v.endsAt, now);
      } else break;
    }

    // 2. Accountability while a round runs in front of the user.
    const running = cur.state === 'running';
    const local = st.local;
    const onTrip = !!local.trip && local.trip.sessionId === cur.id;
    if (running && foreground() && attentionOn && !onTrip && !st.prompt) {
      if (local.nextCheckAt == null) session.patchLocal({ nextCheckAt: now + attentionGap() });
      else if (now >= local.nextCheckAt) {
        session.prompt({ kind: 'attention', shownAt: now });
        session.patchLocal({ nextCheckAt: now + attentionGap() });
        haptic('drift');
      }
    }
  }

  // 3. A finished block is completed once the user has answered for any time away (so a drift
  //    confessed on return still counts against it).
  const after = currentSession();
  if (after && after.state === 'completed' && !st.local.away && !(st.prompt && st.prompt.kind !== 'attention') && !blockCompleteQueuedOrDone(after)) {
    if (after.sprintTaskId) finishSprintFor(after);
    else finishBlockFor(after);
  }

  // 4. The attention check times out after 45 seconds.
  const p = session.get().prompt;
  if (p?.kind === 'attention' && now - p.shownAt >= GUARD.attentionTimeoutMs) sessionActions.answerAttention('timeout');

  // 5. Sprint and urge timers end.
  const l = session.get().local;
  if (l.sprint && now >= l.sprint.endsAt) {
    session.patchLocal({ sprint: null });
    if (foreground()) chime();
  }
  if (l.urge && now >= l.urge.endsAt) sessionActions.urgePassed();

  // 6. Notifications: every round end and break end still to come.
  const live = after && isLive(after) ? project(after, now, breakMinutes) : null;
  // Any notification setting in the key: changing one cancels and reschedules every queued alert.
  const key = JSON.stringify([live?.id, live?.state, live?.roundIndex, live?.roundEndsAt, live?.pausedAt, notificationsOn, snitch, sounds]);
  if (key !== lastAlertKey) {
    lastAlertKey = key;
    const block = session.get().block?.title ?? '';
    const skew = serverClock.skew();
    const alerts = live
      ? timeline(live, now, breakMinutes).map((e) => ({ at: e.at - skew, kind: e.kind, round: e.round, rounds: live.roundsPlanned, block }))
      : [];
    void scheduleSessionAlerts(alerts, { notificationsOn, snitchIntensity: snitch, sounds });
  }
}

/** Chime, haptic and the ring pulse — but only for a moment that just happened in front of the user. */
function feedback(at: number, now: number) {
  if (!foreground() || now - at > GUARD.chimeWindowMs) return;
  chime();
  haptic('roundEnd');
  session.pulse();
}

function blockCompleteQueuedOrDone(s: SessionSnapshot): boolean {
  return session.get().local.finished.includes(s.id) || pendingSessionOps().some((o) => o.op === 'blockComplete' && o.blockId === s.blockId);
}

function finishBlockFor(s: SessionSnapshot) {
  // Remembered across kills, so a relaunch never completes the same block twice.
  session.patchLocal({ finished: [s.id, ...session.get().local.finished].slice(0, 20) });
  enqueue({ op: 'blockComplete', sessionId: s.id, blockId: s.blockId });
  track('block_completed', { session_id: s.id, clean: s.driftCount === 0 });
  // Until the server answers (or while offline): an honest estimate, marked as one.
  session.setResult({ blockId: s.blockId, xp: 50, clean: s.driftCount === 0, combo: 0, multiplier: 1, dayComplete: false, estimate: true });
  session.patchLocal({ trip: null, sprint: null, nextCheckAt: null });
}

/**
 * A sprint's one round is done. The block stays open (a sprint is twenty minutes on one task, not
 * the block): the round's XP is already the server's (fn_end_round), and the task is the user's to
 * tick.
 */
function finishSprintFor(s: SessionSnapshot) {
  session.patchLocal({ finished: [s.id, ...session.get().local.finished].slice(0, 20), trip: null, sprint: null, nextCheckAt: null });
  track('sprint_completed', { session_id: s.id, clean: s.driftCount === 0 });
  const task = session.get().block?.intent ?? '';
  session.setResult({ blockId: s.blockId, xp: 15, clean: s.driftCount === 0, combo: 0, multiplier: 1, dayComplete: false, estimate: false, sprint: { task } });
}

// ── leaving and coming back ───────────────────────────────────────────────────────────────────

function departed() {
  const s = currentSession();
  const st = session.get();
  if (!s || st.local.away) return;
  const now = serverNow();
  if (readClock(project(s, now, prefs().breakMinutes), now, prefs().breakMinutes).phase !== 'running') return;
  session.patchLocal({ away: { at: now, onTrip: !!st.local.trip && st.local.trip.sessionId === s.id } });
}

async function returned() {
  await syncServerTime();
  void outbox.flush();
  const { local } = session.get();
  const s = currentSession();
  if (local.away && s) {
    const ms = serverNow() - local.away.at;
    const onTrip = local.away.onTrip;
    session.patchLocal({ away: null });
    if (ms >= GUARD.graceMs) {
      if (onTrip && local.trip) {
        if (ms >= GUARD.receiptAfterTripMs && serverNow() - local.lastRecallAt > GUARD.receiptCooldownMs) {
          session.prompt({ kind: 'receipt', awayMs: ms, source: local.trip.source });
        } else {
          logInterruption(s.id, 'study_trip', ms, local.trip.source);
        }
      } else {
        session.prompt({ kind: 'checkin', awayMs: ms });
      }
    }
  } else if (local.away) {
    session.patchLocal({ away: null });
  }
  tick();
}

function logInterruption(sessionId: string, kind: InterruptionKind, awayMs: number, source: string | null, note: string | null = null) {
  enqueue({ op: 'interruption', id: newId(), sessionId, kind, awayMs: Math.max(0, Math.round(awayMs)), source, note });
}

// ── what the user does ────────────────────────────────────────────────────────────────────────

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export const sessionActions = {
  /** "Start the timer": the pre-flight inspection first (except for a break block). */
  requestStart(block: SessionBlock) {
    // A commitment or a journey is not timed, watched or scored: no session, so no Snitch at all.
    if (!canTime(block.kind)) return;
    if (block.kind === 'break') return sessionActions.start(block, { preflight: false, skipped: false, intent: null });
    session.prompt({ kind: 'preflight', block });
  },

  start(block: SessionBlock, o: { preflight: boolean; skipped: boolean; intent: string | null }) {
    if (!canTime(block.kind)) return;
    const { roundMinutes, breakMinutes } = prefs();
    const plan = roundPlan(minutes(block.end) - minutes(block.start), roundMinutes, breakMinutes);
    const id = newId();
    const at = serverNow();
    session.setBlock(o.intent ? { ...block, intent: o.intent } : block);
    session.setResult(null);
    session.patchLocal({ trip: null, sprint: null, urge: null, away: null, nextCheckAt: at + attentionGap() });
    session.prompt(null);
    enqueue({ op: 'sessionStart', id, blockId: block.id, at, rounds: plan.rounds, minutes: plan.minutes, preflight: o.preflight, skipped: o.skipped, intent: o.intent });
    track('block_started', { block_id: block.id, preflight: o.preflight, skipped: o.skipped });
    if (o.skipped) track('preflight_skipped', { block_id: block.id });
    session.cue(o.skipped ? 'preflight_skip' : 'block_start');
    void ensureNotificationPermission().then(() => tick());
    tick();
  },

  /**
   * A sprint as a real session: one round of `minutes` on one task (the recovery sprint, the
   * sweep's last push). No pre-flight: one tap starts it. Same clock, alerts and drift guard.
   */
  startSprint(block: SessionBlock, task: { id: string; title: string }, minutes: number, source: 'recovery' | 'sweep') {
    const id = newId();
    const at = serverNow();
    session.setBlock({ ...block, intent: task.title });
    session.setResult(null);
    session.patchLocal({ trip: null, sprint: null, urge: null, away: null, nextCheckAt: at + attentionGap() });
    session.prompt(null);
    enqueue({ op: 'sessionStart', id, blockId: block.id, at, rounds: 1, minutes, preflight: false, skipped: false, intent: task.title, sprintTask: task.id });
    track('block_started', { block_id: block.id, sprint: source, minutes });
    void ensureNotificationPermission().then(() => tick());
    tick();
  },

  pause() {
    const s = currentSession();
    if (s?.state === 'running') enqueue({ op: 'sessionPause', sessionId: s.id, at: serverNow() });
    tick();
  },

  /** Resume after a pause, or cut a break short. */
  resume() {
    const s = currentSession();
    if (s && (s.state === 'paused' || s.state === 'break')) enqueue({ op: 'sessionResume', sessionId: s.id, at: serverNow() });
    tick();
  },

  /** Leave without completing the block. */
  stop() {
    const s = currentSession();
    if (s && isLive(s)) enqueue({ op: 'sessionStop', sessionId: s.id, at: serverNow() });
    session.patchLocal({ trip: null, sprint: null, urge: null, nextCheckAt: null, away: null });
    tick();
  },

  /** "Finish the block": complete it now, rounds left or not (prototype: btnDone). */
  finishBlock() {
    const s = currentSession();
    if (s && isLive(s)) finishBlockFor(s);
    tick();
  },

  dismissResult: () => session.setResult(null),

  // Study trips: a sanctioned resource. Leaving for it is not a drift.
  startTrip(source: string, url: string | null) {
    const s = currentSession();
    if (!s || !isLive(s)) return;
    session.patchLocal({ trip: { source, url, sessionId: s.id, startedAt: serverNow() } });
    if (s.state === 'paused') sessionActions.resume();
    track('study_trip_started', { source });
  },
  endTrip: () => session.patchLocal({ trip: null }),
  addSource(name: string, url: string) {
    const { sources } = session.get().local;
    if (name.trim() && url.trim()) session.patchLocal({ sources: [...sources, { name: name.trim(), url: url.trim() }] });
  },
  removeSource: (name: string) => session.patchLocal({ sources: session.get().local.sources.filter((s) => s.name !== name) }),

  // The drift guard's question on return.
  checkin(answer: 'studying' | 'drift', awayMs: number, studyingSource: string) {
    const s = currentSession();
    if (!s) return session.prompt(null);
    if (answer === 'drift') {
      logInterruption(s.id, 'drift', awayMs, null);
      track('drift_logged', { away_ms: Math.round(awayMs) });
      haptic('drift');
      session.stamp();
      session.cue('drift');
      session.prompt({ kind: 'snap', drifted: true });
      return;
    }
    if (awayMs >= GUARD.receiptAfterCheckinMs && serverNow() - session.get().local.lastRecallAt > GUARD.receiptCooldownMs) {
      session.prompt({ kind: 'receipt', awayMs, source: studyingSource });
      return;
    }
    logInterruption(s.id, 'study_trip', awayMs, studyingSource);
    session.prompt(null);
    tick();
  },

  /** A brain receipt: one thing learned, in the user's own words. */
  receipt(body: string, awayMs: number, source: string) {
    const s = currentSession();
    if (!s) return session.prompt(null);
    enqueue({ op: 'receipt', id: newId(), sessionId: s.id, body: body.trim(), source });
    logInterruption(s.id, 'study_trip', awayMs, source);
    session.patchLocal({ lastRecallAt: serverNow() });
    session.cue('receipt');
    track('receipt_logged', {});
    session.prompt(null);
    tick();
  },

  answerAttention(answer: 'yes' | 'no' | 'timeout') {
    const s = currentSession();
    if (s) logInterruption(s.id, 'attention_check', 0, answer);
    if (answer !== 'timeout') session.cue(answer === 'yes' ? 'attention_yes' : 'attention_no');
    session.prompt(answer === 'no' ? { kind: 'snap', drifted: false } : null);
    tick();
  },

  openSnapOut: () => session.prompt({ kind: 'snap', drifted: false }),

  /** The snap-out's last step: the tiny next thing, as a 5-minute sprint (+10 XP). */
  sprint(step: string, cause: string | null) {
    const s = currentSession();
    if (s) {
      logInterruption(s.id, 'snap_out', 0, cause);
      if (s.state === 'paused') enqueue({ op: 'sessionResume', sessionId: s.id, at: serverNow() });
    }
    session.patchLocal({ sprint: { endsAt: serverNow() + GUARD.sprintMs, step } });
    track('snap_out_used', { cause });
    session.prompt(null);
    tick();
  },

  closePrompt: () => session.prompt(null),

  // Urge surfing: notice it, hold it for ten minutes, let it pass.
  holdUrge: () => session.patchLocal({ urge: { endsAt: serverNow() + GUARD.urgeHoldMs, key: newId() } }),
  urgePassed() {
    const u = session.get().local.urge;
    if (u) enqueue({ op: 'urgeSurfed', key: u.key });
    session.patchLocal({ urge: null });
  },
  cancelUrge: () => session.patchLocal({ urge: null }),

  park: (body: string) => dayActions.park(body),

  /**
   * Tick a task from the session screen. Ticked while its block's session runs, it carries the focused
   * minutes since the session began or since the last tick in it — the only time the app measures,
   * and what the learned pace (and the weekly review's rescale offer) is built on.
   */
  tickTask(t: DayTask) {
    const s = currentSession();
    let minutes: number | null = null;
    if (!t.done && s && isLive(s) && s.blockId === t.blockId) {
      const now = serverNow();
      const observed = observedMs(project(s, now, prefs().breakMinutes), now);
      const mark = session.get().local.tickMark;
      const from = mark && mark.sessionId === s.id ? mark.observedMs : 0;
      minutes = Math.min(240, Math.max(1, Math.round((observed - from) / 60_000)));
      session.patchLocal({ tickMark: { sessionId: s.id, observedMs: observed } });
    }
    dayActions.toggle(t, minutes);
  },
  toggleTunnel: () => session.patchLocal({ tunnel: !session.get().local.tunnel }),
  /** Tap the Snitch. */
  poke: () => session.cue('poke'),
};

// ── keeping the server's copy current ─────────────────────────────────────────────────────────

async function refresh(uid: string) {
  try {
    const live = await fetchLiveSession(uid);
    if (live) return session.setServer(live.session, live.block ?? session.get().block);
    const known = session.get().server;
    // Ours finished or was stopped elsewhere (another device): take the server's word for it.
    if (known && isLive(known) && !pendingSessionOps().some((o) => o.op === 'sessionStart' && o.id === known.id)) {
      const s = await fetchSessionById(known.id);
      if (s) session.setServer(s);
    }
  } catch {
    // Offline: the device copy stands.
  }
}

/** Mount once, for the signed-in user. */
export function useSessionEngine(uid: string | null) {
  useEffect(() => {
    session.use(uid);
    if (!uid) return;
    void syncServerTime().then(() => refresh(uid)).then(tick);

    const id = setInterval(tick, 1000);
    const sub = AppState.addEventListener('change', (next) => {
      const was = appState;
      appState = next;
      if (was === 'active' && next !== 'active') departed();
      if (next === 'active' && was !== 'active') void returned().then(() => refresh(uid));
    });

    // The same session on every device the user has open (Realtime on focus_sessions).
    const channel = supabase
      ?.channel(`sessions:${uid}`)
      .on<SessionRow>('postgres_changes', { event: '*', schema: 'public', table: 'focus_sessions', filter: `user_id=eq.${uid}` }, (p) => {
        const row = p.new as Partial<SessionRow>;
        if (!row.id || !row.block_id) return;
        const snap = toSnapshot(row as SessionRow);
        if (session.get().block?.id !== snap.blockId) void refresh(uid);
        else session.setServer(snap);
      })
      .subscribe();

    return () => {
      clearInterval(id);
      sub.remove();
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [uid]);
}

// ── reading it ────────────────────────────────────────────────────────────────────────────────

/** Re-render every `ms` while `on` (the time itself always comes from serverNow). */
export function useNow(on: boolean, ms = 250): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [on, ms]);
  return on ? now : serverNow();
}

export interface SessionView {
  session: SessionSnapshot | null;
  clock: ClockView | null;
  live: boolean;
  now: number;
}

/** The session as it should be right now, re-rendering 4× a second while it is live. */
export function useSessionView(): SessionView {
  const server = useStore(useSessionStore, (s) => s.server);
  const { pending } = useSync();
  const breakMinutes = getAccount()?.settings.break_minutes ?? 3;
  const base = applySessionOps(server, pending.filter(isSessionOp), breakMinutes);
  const liveBase = !!base && isLive(base);
  const now = useNow(liveBase);
  const s = base ? project(base, now, breakMinutes) : null;
  return { session: s, clock: s ? readClock(s, now, breakMinutes) : null, live: !!s && isLive(s), now };
}
