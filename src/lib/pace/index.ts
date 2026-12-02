// WP8: the pace keeper. Pace is computed on the device from the day already loaded (model.ts); the
// server's fn_pace is a cross-check, called only when something real happens: the app comes to the
// foreground, a block (or sprint) starts or ends, a task is completed. Nothing polls it.
//
// usePaceKeeper (mounted once, at the root) plans the day's notifications ahead, so they fire with
// the app closed; usePaceView gives the Today screen its banner and sweep.
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { RPC, type Pace } from '@shared/types';

import { getAccount, useAccount, type Account } from '../account';
import { dayActions, outbox, queryClient, useDay, type DayData } from '../day';
import { track } from '../events';
import { kv } from '../kv';
import { dayNoticeKind, scheduleDayNotices, type NoticeSettings } from '../notifications';
import { prefs as devicePrefs, useSoundsOn } from '../prefs';
import { useSessionStore } from '../session/store';
import { supabase } from '../supabase';
import {
  addDays,
  isBehind,
  localClock,
  minutesOf,
  openTasks,
  paceAt,
  plan,
  sweepDue,
  type DayFacts,
  type Ledger,
  type PaceView,
  type Planned,
  type PlanSettings,
} from './model';

export { RECOVERY_MINUTES, SWEEP_SPRINT_MINUTES, openTasks, paceAt, type PaceView } from './model';

const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

function settingsOf(a: Account | null): PlanSettings {
  return {
    zone: a?.profile.timezone || deviceZone(),
    notificationsOn: a?.settings.notifications_on ?? true,
    workdayStart: minutesOf(a?.settings.workday_start ?? '08:00'),
    workdayEnd: minutesOf(a?.settings.workday_end ?? '18:00'),
  };
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

function factsOf(d: DayData | undefined, a: Account | null): DayFacts | null {
  if (d?.kind !== 'day') return null;
  return { date: d.localDate, restDay: (a?.settings.rest_days ?? [0]).includes(weekday(d.localDate)), closed: !!d.closed, blocks: d.blocks, paceFrom: d.paceFrom ?? null, realEnd: d.usableEnd ?? null };
}

// ── the plan, persisted per user ─────────────────────────────────────────────────────────────────

interface Saved {
  ledger: Ledger;
  scheduled: Planned[];
}
const planKey = (uid: string) => `stickler.pace.${uid}`;

function replan(uid: string, days: (DayFacts | null)[]) {
  const a = getAccount();
  const settings = settingsOf(a);
  const saved = kv.getJSON<Saved>(planKey(uid)) ?? { ledger: {}, scheduled: [] };
  const next = plan({ ledger: saved.ledger, scheduled: saved.scheduled, days: days.filter((d): d is DayFacts => !!d), settings, now: Date.now() });
  kv.setJSON(planKey(uid), { ledger: next.ledger, scheduled: next.schedule } satisfies Saved);
  void scheduleDayNotices(next.schedule, noticeSettings(a, settings));
}

/** Everything a queued notice depends on: change any of it and the queue is rebuilt (notifications/queue.ts). */
function noticeSettings(a: Account | null, s: PlanSettings): NoticeSettings {
  return {
    notificationsOn: s.notificationsOn,
    snitch: (a?.settings.snitch_intensity ?? 2) > 0,
    sounds: devicePrefs.soundsOn(),
    zone: s.zone,
    workdayStart: s.workdayStart,
    workdayEnd: s.workdayEnd,
    restDays: a?.settings.rest_days ?? [0],
  };
}

// ── the cross-check (fn_pace), on real events only ──────────────────────────────────────────────

let checkTimer: ReturnType<typeof setTimeout> | null = null;
/** Today (and tomorrow, when it is laid out), as last loaded. */
let latest: DayFacts | null = null;
let latestDays: (DayFacts | null)[] = [];

function crossCheck() {
  if (checkTimer) clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    const day = latest;
    // Queued writes would disagree with the server for an honest reason; they refresh the day anyway.
    if (!supabase || !day || outbox.items().length) return;
    const r = await supabase.rpc(RPC.pace, { p_date: day.date });
    if (r.error || !r.data) return;
    const server = r.data as unknown as Pace;
    const here = paceAt(day.blocks, -1, day.paceFrom ?? null);
    // Another device (or the web app) changed the day: take the server's copy.
    if (server.total !== here.total || server.done !== here.done || server.closed !== day.closed) {
      void queryClient.invalidateQueries({ queryKey: ['day'] });
    }
  }, 1500);
}

// ── notification taps ────────────────────────────────────────────────────────────────────────────

let sweepAsked = false;
const askListeners = new Set<() => void>();
const setSweepAsked = (v: boolean) => {
  sweepAsked = v;
  askListeners.forEach((l) => l());
};
const useSweepAsked = () =>
  useSyncExternalStore(
    (l) => {
      askListeners.add(l);
      return () => askListeners.delete(l);
    },
    () => sweepAsked,
    () => sweepAsked,
  );

function onTap(data: unknown) {
  const kind = dayNoticeKind(data);
  if (!kind) return;
  if (kind === 'sweep') setSweepAsked(true);
  router.navigate('/');
}

/** Mount once, for the signed-in user: plans the day's notices and keeps pace honest. */
export function usePaceKeeper(uid: string | null) {
  const { account } = useAccount();
  const today = useDay(uid, null);
  const todayDate = today.data?.kind === 'day' ? today.data.localDate : null;
  // Tomorrow is planned too (if it is already laid out), so a day the app is never opened on still
  // gets its one nudge and one sweep.
  const tomorrow = useDay(uid && todayDate ? uid : null, todayDate ? addDays(todayDate, 1) : null);
  // Settings (the account) and the Sounds pref are inputs: changing either re-plans, and the queue
  // rebuilds itself from scratch when they differ from what it was scheduled under.
  const facts = useMemo(() => [factsOf(today.data, account), factsOf(tomorrow.data, account)] as const, [today.data, tomorrow.data, account]);
  const sounds = useSoundsOn();
  const doneCount = facts[0] ? paceAt(facts[0].blocks, -1, facts[0].paceFrom ?? null).done : 0;

  useEffect(() => {
    latest = facts[0];
    latestDays = [...facts];
    if (uid) replan(uid, latestDays);
  }, [uid, facts]);

  // The Sounds toggle lives on the device, not the account: re-plan when it flips.
  useEffect(() => {
    if (uid) replan(uid, latestDays);
  }, [uid, sounds]);

  // Task completion.
  useEffect(() => {
    if (uid) crossCheck();
  }, [uid, doneCount]);

  // Block (or sprint) start and end.
  useEffect(() => {
    if (!uid) return;
    return useSessionStore.subscribe((s, prev) => {
      if (s.server?.id !== prev.server?.id || s.server?.state !== prev.server?.state) crossCheck();
    });
  }, [uid]);

  // Foreground: re-plan (counts what fired while away) and cross-check.
  useEffect(() => {
    if (!uid) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      replan(uid, latestDays);
      crossCheck();
    });
    return () => sub.remove();
  }, [uid]);

  // A tap on a nudge or the sweep opens Today (the sweep opens its sheet).
  useEffect(() => {
    if (!uid || Platform.OS === 'web') return;
    void Notifications.getLastNotificationResponseAsync()
      .then((r) => r && onTap(r.notification.request.content.data))
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((r) => onTap(r.notification.request.content.data));
    return () => sub.remove();
  }, [uid]);
}

/** The keeper as an element, for inside the query provider (the root layout). Renders nothing. */
export function PaceKeeper({ uid }: { uid: string | null }) {
  usePaceKeeper(uid);
  return null;
}

// ── what Today shows ─────────────────────────────────────────────────────────────────────────────

const snoozeKey = (uid: string) => `stickler.pace.snooze.${uid}`;
const sweepKey = (uid: string, date: string) => `stickler.pace.sweep.${uid}.${date}`;
const SNOOZE_MS = 60 * 60_000;

/** Re-render once a minute (local arithmetic only: no network). */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export interface PaceUi {
  pace: PaceView;
  /** The banner is up: behind by three or more, not snoozed, not a rest day, not called. */
  behind: boolean;
  /** The task a recovery sprint would take (the most important unfinished one). */
  next: ReturnType<typeof openTasks>[number] | null;
  /** The sweep sheet is due (its time has come, or its notification was tapped) and not answered. */
  sweepOpen: boolean;
  top: ReturnType<typeof openTasks>;
  /** Every unfinished task, most important first. */
  all: ReturnType<typeof openTasks>;
  openCount: number;
  snooze: () => void;
  /** The sweep was answered (sprint, move or call it a day) or dismissed: not again today. */
  answerSweep: () => void;
}

/** The pace banner and the sweep, for today's day (null on any other day). */
export function usePaceView(uid: string | null, day: DayData | undefined, opts: { live: boolean }): PaceUi | null {
  const { account } = useAccount();
  const facts = factsOf(day, account);
  const now = useMinute(!!facts);
  const asked = useSweepAsked();
  const [, bump] = useState(0);
  if (!uid || !facts) return null;

  const settings = settingsOf(account);
  const clock = localClock(settings.zone, now);
  if (clock.date !== facts.date) return null;
  const pace = paceAt(facts.blocks, clock.minutes, facts.paceFrom ?? null);
  const open = openTasks(facts.blocks);
  const snoozed = (kv.getJSON<number>(snoozeKey(uid)) ?? 0) > now;
  const answered = kv.getJSON<boolean>(sweepKey(uid, facts.date)) === true;
  const quiet = facts.restDay || facts.closed || opts.live;

  return {
    pace,
    behind: !quiet && !snoozed && isBehind(pace),
    next: open[0] ?? null,
    sweepOpen: !quiet && !answered && open.length > 0 && (asked || sweepDue(facts, settings, now)),
    top: open.slice(0, 3),
    all: open,
    openCount: open.length,
    snooze() {
      kv.setJSON(snoozeKey(uid), Date.now() + SNOOZE_MS);
      track('catchup_snoozed', {});
      bump((n) => n + 1);
    },
    answerSweep() {
      kv.setJSON(sweepKey(uid, facts.date), true);
      setSweepAsked(false);
      bump((n) => n + 1);
    },
  };
}

/** Move every listed unfinished task to the next working day. */
export const moveToTomorrow = (taskIds: readonly string[]) => {
  dayActions.defer(taskIds);
  track('sweep_moved', { count: taskIds.length });
};

/** Close the day: no XP moves, no streak is touched, and the app goes quiet. */
export const callItADay = (date: string) => {
  dayActions.closeDay(date);
  track('sweep_called_it', {});
};
