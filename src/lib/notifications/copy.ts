// Notification words. Data, not literals in code. Nimbus speaks by default; the Snitch adds a
// line only when snitch_intensity > 0 (and never otherwise, notifications included).
import type { SessionAlert } from './index';

export const notificationCopy = {
  channel: 'Rounds and breaks',
  alert(a: Pick<SessionAlert, 'kind' | 'round' | 'rounds' | 'block'>, snitch: boolean): { title: string; body: string } {
    switch (a.kind) {
      case 'roundEnd':
        return {
          title: `Round ${a.round} of ${a.rounds} done`,
          body: snitch ? 'Three-minute reset. Stand up. The Snitch is timing it.' : 'Three-minute reset: stand up, water, look at something far away.',
        };
      case 'breakEnd':
        return {
          title: `Round ${a.round} of ${a.rounds}`,
          body: snitch ? `Break over. “${a.block}” resumes. Attendance is being taken.` : `Break’s over. “${a.block}” is back on. Fresh brain, same mission.`,
        };
      case 'blockEnd':
        return {
          title: 'Block done',
          body: snitch ? `“${a.block}” closed. Paperwork filed. Come and collect your XP.` : `“${a.block}” is done. Come and collect your XP — and tick your loot.`,
        };
    }
  },

  /** The day's two kinds: behind pace (at most two a day) and the end-of-day sweep (one). */
  dayChannel: 'Pace and end of day',
  nudge(snitch: boolean): { title: string; body: string } {
    return snitch
      ? { title: 'Behind pace by about three', body: 'The paperwork says you’re behind. Twenty minutes on the most important task fixes the paperwork.' }
      : { title: 'A little behind today', body: 'No drama. One 20-minute sprint on the most important task and the day is back on track.' };
  },
  sweep(): { title: string; body: string } {
    return { title: 'The day’s closing', body: 'One last 15 minutes, move the rest to tomorrow, or call it a day. All three are fine.' };
  },
};
