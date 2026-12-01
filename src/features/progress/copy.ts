// Celebration words. Data, not literals in components (Nimbus's lines move to character_lines in WP7).
const LEVEL_LINES = [
  'I’d throw confetti but I’m mostly water vapour. Here, have some anyway.',
  'New level. The forecast: more of this.',
  'Look at that. A whole level, and I didn’t even rain on it.',
  'Level up. I’m so proud I’ve gone slightly cumulonimbus.',
] as const;

export const progressCopy = {
  levelUp: 'Level up',
  levelLine: (level: number) => LEVEL_LINES[level % LEVEL_LINES.length] ?? LEVEL_LINES[0],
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
