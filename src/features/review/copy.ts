// Weekly review words. Honest about what the data supports; never scolding.
export const reviewCopy = {
  title: 'Weekly review',
  range: (from: string, to: string) => `${from} – ${to}`,
  restDay: 'Rest day: a good day to look back, and nothing else.',
  notRestDay: 'Your week so far. The full review lands on your rest day.',
  hours: 'Focused',
  hoursValue: (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`,
  tasks: 'Tasks done',
  tasksValue: (done: number, planned: number) => `${done} of ${planned}`,
  tasksLabel: (done: number, planned: number) => `${done} of ${planned} planned tasks done`,
  skills: 'Skills this week',
  neglected: (labels: string[]) =>
    labels.length === 1 ? `${labels[0]} is going quiet: under half the others this week.` : `${labels.join(' and ')} are going quiet: under half the others this week.`,
  balanced: 'Nothing going quiet. A balanced week.',
  noSkillXp: 'No skill XP logged this week yet, so nothing to compare.',
  noSkills: 'No skills on your plan to compare.',
  milestones: 'Milestones',
  milestonesDone: (n: number) => `${n} done this week`,
  slipped: (title: string, when: string | null) => `${title} slipped past ${when ?? 'its date'}. Worth a new date, not a guilt trip.`,
  noMilestones: 'None done and none slipped this week. The long ones take a while.',
  pace: {
    title: 'Your pace',
    notEnough: (timed: number, needed: number) =>
      `I’ve timed ${timed} task${timed === 1 ? '' : 's'} so far. Rescaling on fewer than about ${needed} would be guessing, so I won’t offer a number yet. Tick tasks during a session and I’ll learn how long things really take you.`,
    progress: (timed: number, needed: number) => `${timed} of ${needed} timed tasks`,
    onTheMoney: (pct: number) => `Your estimates are within ${pct}% of reality. Nothing to rescale. Suspiciously accurate.`,
    offer: (percent: number, direction: 'optimistic' | 'pessimistic') =>
      direction === 'optimistic' ? `Your estimates run ${percent}% optimistic. Shall I rescale next week?` : `Your estimates run ${percent}% pessimistic: you’re faster than you plan for. Shall I rescale next week?`,
    basis: (timed: number) => `Based on the last ${timed} tasks you timed in a session.`,
    apply: (factor: number) => `Rescale my estimates (× ${factor.toFixed(2)})`,
    applied: 'Rescaled this week. I’ve started counting again from zero, so next week’s number is about the new estimates.',
    done: (quests: number) => `Done: ${quests} quests rescaled. New days are planned with the new estimates.`,
    failed: 'That didn’t go through. Try again when you’re online.',
  },
  nimbus: {
    done: (n: number) => `${n} done this week. Every one of them moved something.`,
    quiet: 'A quiet week. They happen. The next one starts fresh.',
  },
  back: 'Your path',
  loadFailed: { message: 'The review didn’t load. Your connection dropped on the way.', action: 'Try again' },
} as const;
