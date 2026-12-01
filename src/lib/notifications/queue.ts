// What to cancel and what to schedule, given what the OS already holds. Pure (unit-tested).
//
// Each queued notice remembers the fingerprint of the settings it was scheduled under: the workday
// window, rest days, notifications on/off, whether the Snitch speaks, sounds, and the timezone.
// When any of those changes, everything already queued is stale (its time, its voice or whether it
// should exist at all), so all of it is cancelled and the whole plan is scheduled again. With the
// settings unchanged, only the differences are touched, so re-planning often never churns the OS.

export interface NoticeSettings {
  notificationsOn: boolean;
  /** snitch_intensity > 0: the Snitch may speak in a notification. */
  snitch: boolean;
  /** The device's Sounds preference. */
  sounds: boolean;
  zone: string;
  workdayStart: number;
  workdayEnd: number;
  restDays: readonly number[];
}

export const fingerprint = (s: NoticeSettings): string =>
  JSON.stringify([s.notificationsOn, s.snitch, s.sounds, s.zone, s.workdayStart, s.workdayEnd, [...s.restDays].sort((a, b) => a - b)]);

export interface Queued {
  id: string;
  at: number;
  fp: string;
}

export interface QueueChange {
  /** Identifiers to cancel, before anything is scheduled. */
  cancel: string[];
  /** Identifiers (from `want`) to schedule. */
  schedule: string[];
  /** What the OS holds afterwards, if every schedule succeeds. */
  after: Queued[];
  /** True when the settings changed and everything was replaced. */
  replacedAll: boolean;
}

export function reconcileQueue(before: readonly Queued[], want: readonly { id: string; at: number }[], fp: string, now: number): QueueChange {
  const live = want.filter((w) => w.at > now + 1000);
  const replacedAll = before.some((b) => b.fp !== fp);
  const same = (b: Queued) => live.some((w) => w.id === b.id && w.at === b.at);
  const cancel = replacedAll ? before.map((b) => b.id) : before.filter((b) => !same(b)).map((b) => b.id);
  const schedule = replacedAll ? live.map((w) => w.id) : live.filter((w) => !before.some((b) => b.id === w.id && b.at === w.at)).map((w) => w.id);
  return { cancel, schedule, after: live.map((w) => ({ id: w.id, at: w.at, fp })), replacedAll };
}
