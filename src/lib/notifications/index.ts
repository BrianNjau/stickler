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
          content: { title: text.title, body: text.body, sound: 'default', data: { kind: a.kind } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(a.at), channelId: CHANNEL },
        }),
      );
    } catch {
      // One that can't be scheduled never blocks the rest.
    }
  }
  kv.setJSON(IDS_KEY, ids);
}
