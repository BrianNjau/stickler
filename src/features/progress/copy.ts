// Celebration words. Data, not literals in components. What Nimbus says at a level-up is in the line
// library (src/content/lines.ts, event level_up).
export const progressCopy = {
  levelUp: 'Level up',
  trophy: 'Trophy unlocked',
  trophyXp: (xp: number) => `+${xp} XP`,
  stage: {
    eyebrow: 'Stage cleared',
    progress: (done: number, of: number) => `${done} of ${of} stages on this track`,
    reward: (xp: number, tokens: number) => `+${xp} XP · +${tokens} tokens`,
    line: (destination: 'role' | 'build', done: number, of: number) =>
      done >= of
        ? 'That’s the whole track. You have options now. Go and use them.'
        : destination === 'build'
          ? 'A real step toward not needing anyone’s permission. That’s not a checkbox; that’s leverage.'
          : 'A real step toward the role that pays like a founder. That’s not a checkbox; that’s leverage.',
    cta: 'Onwards',
  },
} as const;
