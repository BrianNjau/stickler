// Path words. Data, not literals in components.
import type { Destination } from '@/lib/path';

export const pathCopy = {
  title: 'Your path',
  intro: 'Two tracks, one destination: you pick the employer, or you don’t need one.',
  why: 'Why:',
  track: 'Track',
  tracks: 'Tracks',
  destinations: 'The Endgame',
  destination: {
    role: { tab: 'Track A · Job', label: 'Track A', title: 'A role that pays like a founder', line: 'A senior role at the top of the market, remote or relocated. You pick the employer.' },
    build: { tab: 'Track B · Business', label: 'Track B', title: 'No employer required', line: 'Something you own that pays the bills whether or not anyone hires you.' },
  } satisfies Record<Destination, { tab: string; label: string; title: string; line: string }>,
  destinationTab: (tab: string, done: number, of: number) => (of ? `${tab}, ${done} of ${of} stages` : `${tab}, not on your plan yet`),
  notFed: (d: Destination) =>
    d === 'build'
      ? 'Nothing on your plan builds toward this one yet. The skills you’re earning still count the day you start: a product, a service, a first customer.'
      : 'Nothing on your plan aims at this one yet. Every stage you clear on the other track is leverage you’ll carry here.',
  fedBy: (titles: string[]) => `Fed by: ${titles.join(', ')}`,
  stagesDone: (done: number, of: number) => `${done} of ${of} stages · ${of ? Math.round((done / of) * 100) : 0}%`,
  youAreHere: 'You are here',
  ticksItself: (n: number) => (n === 1 ? 'Ticks itself when this is done' : n === 2 ? 'Ticks itself when both are done' : `Ticks itself when all ${n} are done`),
  skillRule: (label: string, need: number, have: number) => `Ticks itself at ${label} ${need.toLocaleString()} XP (now ${have.toLocaleString()})`,
  manualRule: 'Only you can judge this one.',
  markStage: 'Mark this stage done (+300 XP)',
  stageProgress: (pct: number) => `${pct}% of this stage`,
  done: 'done',
  trackComplete: 'Track complete. You have options. Go use them.',
  milestones: 'Milestones',
  keystone: 'Keystone',
  didIt: 'I did this',
  confirm: {
    milestoneTitle: 'Done for real?',
    milestoneBody: (title: string, xp: number, keystone: boolean) =>
      `${title}. Tick it once it has actually happened${keystone ? ': it’s a keystone, so the stage waiting on it ticks too' : ''}. +${xp} XP.`,
    yes: 'Yes, it’s done',
    stageTitle: 'Is this stage done?',
    stageBody: (title: string) => `${title}. No rule can check this one, so it’s your call. Be honest: it’s your path. +300 XP.`,
    notYet: 'Not yet',
    failed: 'That didn’t save. Your connection may have dropped; try again.',
  },
  review: { title: 'Weekly review', line: 'Hours, tasks, skills going quiet, and one honest adjustment.', action: 'Open the review' },
  weekLine: {
    snitch: (label: string, xp: number) => `${label}: ${xp} XP this week. The paperwork on this one is getting thin. I checked.`,
    nimbus: (label: string, xp: number) => `${label} had a quiet week (${xp} XP). One block on it would wake it up.`,
  },
  loadFailed: { message: 'Your path didn’t load. Your connection dropped on the way.', action: 'Try again' },
  empty: { line: 'No plan yet, so there’s no path to draw. Tell me what you want and I’ll map it.', action: 'Set your first goal' },
} as const;
