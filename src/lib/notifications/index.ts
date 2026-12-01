// Local notifications for the running session: every round end and break end still to come,
// scheduled from the session's timeline so they fire with the app closed, locked or killed.
// Rescheduled whenever the session changes; cancelled the moment it stops running (paused, stopped,
// the block finished early). Honours notifications_on, and the Snitch never speaks in a
// notification when snitch_intensity is 0. Web has no local scheduling: there it is a no-op.
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { kv } from '../kv';
import { notificationCopy as copy } from './copy';
import { fingerprint, reconcileQueue, type NoticeSettings, type Queued } from './queue';

export { fingerprint, type NoticeSettings } from './queue';

const CHANNEL = 'rounds';
const IDS_KEY = 'stickler.notifications.session';
const supported = Platform.OS === 'ios' || Platform.OS === 'android';

let configured = false;
function configure() {
  if (configured || !supported) return;
  configured = true;
  // In the foreground the app chimes itself; the banner would only repeat it.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync(CHANNEL, {
      name: copy.channel,
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 120, 200],
    }).catch(() => {});
  }
}

/** Ask once, at the first session start. Resolves true when we may notify. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (!supported) return false;
  configure();
  try {
    const now = await Notifications.getPermissionsAsync();
    if (now.granted) return true;
    if (!now.canAskAgain) return false;
    return (await Notifications.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export interface SessionAlert {
  /** Device wall-clock epoch ms to fire at. */
  at: number;
  kind: 'roundEnd' | 'breakEnd' | 'blockEnd';
  round: number;
  rounds: number;
  block: string;
}

export interface AlertPrefs {
  notificationsOn: boolean;
  snitchIntensity: number;
  /** The device's Sounds preference: off, and alerts arrive silently. */
  sounds?: boolean;
}

let chain: Promise<void> = Promise.resolve();

/** Replace every session alert with `alerts` (an empty list just cancels). Calls are serialised. */
export function scheduleSessionAlerts(alerts: readonly SessionAlert[], prefs: AlertPrefs): Promise<void> {
  chain = chain.then(() => replace(alerts, prefs)).catch(() => {});
  return chain;
}

async function replace(alerts: readonly SessionAlert[], prefs: AlertPrefs) {
  if (!supported) return;
  configure();
  const old = kv.getJSON<string[]>(IDS_KEY) ?? [];
  await Promise.all(old.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
  kv.setJSON(IDS_KEY, []);
  if (!prefs.notificationsOn || alerts.length === 0) return;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted) return;

  const soon = Date.now() + 1000;
  const ids: string[] = [];
  for (const a of alerts) {
    if (a.at <= soon) continue;
    const text = copy.alert(a, prefs.snitchIntensity > 0);
    try {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: { title: text.title, body: text.body, sound: prefs.sounds === false ? false : 'default', data: { kind: a.kind } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(a.at), channelId: CHANNEL },
        }),
      );
    } catch {
      // One that can't be scheduled never blocks the rest.
    }
  }
  kv.setJSON(IDS_KEY, ids);
}

// ── the day's notices: behind pace and the sweep (WP8) ──────────────────────────────────────────

const DAY_CHANNEL = 'day';
const DAY_KEY = 'stickler.notifications.day';

export interface DayNotice {
  /** Stable per day and slot (src/lib/pace/model.ts): scheduling again replaces, never adds. */
  id: string;
  kind: 'nudge' | 'sweep';
  at: number;
  date: string;
}

let dayChain: Promise<void> = Promise.resolve();
let dayChannel = false;

/**
 * Make the scheduled day notices exactly `notices`, each under its own identifier so the OS never
 * holds two copies of a slot. If the settings they depend on changed since they were queued (the
 * workday, rest days, notifications, the Snitch, sounds, the zone), everything queued is cancelled
 * and rescheduled: nothing stale survives a settings change (queue.ts).
 */
export function scheduleDayNotices(notices: readonly DayNotice[], settings: NoticeSettings): Promise<void> {
  dayChain = dayChain.then(() => replaceDay(notices, settings)).catch(() => {});
  return dayChain;
}

async function replaceDay(notices: readonly DayNotice[], settings: NoticeSettings) {
  if (!supported) return;
  configure();
  if (Platform.OS === 'android' && !dayChannel) {
    dayChannel = true;
    await Notifications.setNotificationChannelAsync(DAY_CHANNEL, { name: copy.dayChannel, importance: AndroidImportance.DEFAULT }).catch(() => {});
  }
  const fp = fingerprint(settings);
  const before = (kv.getJSON<Partial<Queued>[]>(DAY_KEY) ?? []).map((q) => ({ id: q.id ?? '', at: q.at ?? 0, fp: q.fp ?? '' }));
  const change = reconcileQueue(before, settings.notificationsOn ? notices : [], fp, Date.now());
  for (const id of change.cancel) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  const perm = change.schedule.length ? await Notifications.getPermissionsAsync().catch(() => null) : null;
  const held = change.after.filter((q) => !change.schedule.includes(q.id));
  for (const id of change.schedule) {
    const n = notices.find((x) => x.id === id);
    if (!n || !perm?.granted) continue;
    const text = n.kind === 'nudge' ? copy.nudge(settings.snitch) : copy.sweep();
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: n.id,
        content: { title: text.title, body: text.body, sound: settings.sounds ? 'default' : false, data: { kind: n.kind, date: n.date } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(n.at), channelId: DAY_CHANNEL },
      });
      held.push({ id: n.id, at: n.at, fp });
    } catch {
      // One that can't be scheduled never blocks the other.
    }
  }
  kv.setJSON(DAY_KEY, held);
}

/** A tap on a day notice: what it was for. Null for anything else. */
export function dayNoticeKind(data: unknown): 'nudge' | 'sweep' | null {
  const k = data && typeof data === 'object' ? (data as { kind?: unknown }).kind : null;
  return k === 'nudge' || k === 'sweep' ? k : null;
}
