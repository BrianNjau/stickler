// Settings copy for the 0–3 mascot dials. Index = the stored value.

export const snitchLevels = [
  {
    short: 'Off',
    name: 'Off. Truly off.',
    about: 'No bubbles, no infractions, no notifications. The camera is unplugged and facing the wall.',
  },
  { short: 'Quiet', name: 'Quiet', about: 'Files the paperwork, rarely reads it aloud.' },
  { short: 'Normal', name: 'On duty', about: 'Notices drifts and says so, briefly and bureaucratically.' },
  { short: 'Relentless', name: 'Relentless', about: 'Treats your to-do list like a federal investigation. You asked for this.' },
] as const;

export const humourLevels = [
  { short: 'Plain', name: 'Plain', about: 'Short, plain status lines. No jokes, no cheering.' },
  { short: 'Light', name: 'Light', about: 'Dry. The odd strange remark from a cloud.' },
  { short: 'Silly', name: 'Silly', about: 'The house style. Cartoon absurdity, delivered with a straight face.' },
  { short: 'Unhinged', name: 'Unhinged', about: 'Parallel universes, the heat death of the sun, and a tribunal you have never seen.' },
] as const;
