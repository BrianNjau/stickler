// Session words. Data, not literals in components. Mascot lines move to character_lines with the
// line engine (WP7); until then they live here, PG, and the Snitch mocks the paperwork, never the person.

export type Persona = 'nimbus' | 'snitch';

export const sessionCopy = {
  rec: 'REC',
  observed: 'Under observation',
  suspicion: (pct: number) => `Suspicion ${pct}%`,
  round: (n: number, of: number) => `round ${n} of ${of}`,
  roundPill: (n: number, of: number) => `Round ${n} of ${of}`,
  leftInRound: 'left in this round',
  paused: 'Paused',
  breakLabel: 'Micro-break',
  breakBody: 'Stand up. Water. Look at something far away.',
  breakNext: (n: number) => `Round ${n} starts when the ring empties.`,
  skipBreak: (n: number) => `Start round ${n} now`,
  mission: 'Mission:',
  bossUp: 'Boss up',
  next: 'Next',
  pause: 'Pause',
  resume: 'Resume',
  close: 'Leave the session (it keeps running)',
  distracted: 'I’m distracted',
  studyTrip: 'Study trip',
  park: 'Park a tangent',
  tunnelOn: 'Tunnel vision',
  tunnelOff: 'Exit tunnel',
  tunnelHint: 'Just this block, the parking lot and the way out.',
  finish: 'Finish now',
  stop: 'Stop without finishing',
  endSprint: 'End the sprint early',
  sprintLabel: (minutes: number) => `Sprint · ${minutes} min · one task`,
  allDone: 'Every task in this block is ticked. Finish now, or keep going on the mission.',
  tasks: 'In this block',
  noTasks: 'Nothing listed for this block. Work on the mission.',
  parked: 'Parking lot',
  parkedEmpty: 'Nothing parked. Your head is suspiciously tidy.',
  loadFailed: { message: 'This session didn’t load. Your connection dropped on the way.', action: 'Try again' },
  idle: { line: 'Nothing is running. Start a block from Today and its timer runs here.', action: 'Go to today' },
  liveCard: { label: 'Running now', back: 'Back to the session' },
  devPreview: 'Preview a session (dev)',
  infraction: 'INFRACTION LOGGED',
  offlineNote: 'Offline. The clock keeps time; it all syncs when you’re back.',

  done: {
    title: 'Block done',
    clean: 'Clean block. Not a single drift.',
    drifted: (n: number) => `${n} drift${n === 1 ? '' : 's'} logged. Honesty noted; the combo resets.`,
    combo: (n: number, mult: number) => `Combo x${n} · this block paid ${Math.round(mult * 100)}%`,
    xp: (xp: number) => `+${xp} XP`,
    estimate: 'XP lands when you’re back online.',
    day: 'That was the whole day. +100 XP and three tokens.',
    cta: 'Back to today',
    tick: 'Tick off your loot on Today.',
    sprintTitle: 'Sprint done',
    sprintClean: 'Not a single drift. That is how days get rescued.',
    sprintTick: 'Finished it? Tick it on Today. Not quite? It’s still on the list.',
  },

  sprint: (step: string) => `Sprint: ${step}. Just this. Nothing else.`,
  urge: {
    hold: 'Hold the urge for 10 minutes',
    holding: 'Urge on hold. Notice it, don’t act on it. Urges rise, peak and pass, like weather. (I’d know.)',
    passed: 'It passed (+5 XP)',
    cancel: 'Cancel',
  },

  trip: {
    title: 'Study trip',
    body: 'Off to a source? Pick it here and leaving the app is a trip, not a drift. Long trips end with one thing you learned.',
    elsewhere: 'Studying elsewhere (book, notes)',
    active: (src: string) => `On a study trip: ${src}. Leaving won’t count as a drift.`,
    end: 'End trip',
    addTitle: 'Add a source',
    name: 'Name',
    namePlaceholder: 'e.g. AWS docs',
    url: 'Link',
    urlPlaceholder: 'https://…',
    add: 'Add to the launchpad',
    remove: (name: string) => `Remove ${name}`,
    none: 'No sources yet. Add the sites you study from.',
  },

  parkSheet: {
    label: 'What’s in your head?',
    placeholder: 'e.g. Email the landlord about the boiler',
    cta: 'Park it (+2 XP)',
  },

  preflight: {
    title: 'Pre-flight inspection',
    lead: (block: string) => `Before the clock starts on “${block}”. Every box plus one specific mission: +10 XP.`,
    checks: [
      'Phone out of reach: another room, or a drawer, face down',
      'Everything unrelated is closed: tabs, chat, email',
      'Notifications off / Do Not Disturb on',
      'Water within reach, so there’s no “quick trip” to the kitchen',
    ],
    mission: 'In this block I will…',
    missionPlaceholder: (task: string | null) => `e.g. ${task ?? 'finish the practice questions'}`,
    launch: 'Launch',
    skip: 'Skip inspection',
    why: 'A phone on the desk drains attention even when it’s silent, and writing down exactly what you’ll do makes you far likelier to do it.',
  },

  checkin: {
    snitch: { eyebrow: 'The Snitch demands answers', title: (away: string) => `You vanished for ${away}.`, body: 'I noticed. I always notice. State your whereabouts.' },
    nimbus: { eyebrow: 'Welcome back', title: (away: string) => `You were away ${away}.`, body: 'No judgement, just weather data. What were you up to?' },
    studying: 'I was studying (book, notes, elsewhere)',
    drift: 'Busted. I drifted.',
    tip: 'Launch sources from the study trip and you won’t be asked. Fibbing only cheats you.',
    elsewhereSource: 'Studying elsewhere',
  },

  receipt: {
    eyebrow: 'Proof of brain',
    title: (src: string) => `Back from ${src}. Show me the receipt.`,
    body: (away: string) => `You were gone ${away}. One thing you learned, in your own words. +15 XP.`,
    label: 'One thing you learned',
    placeholder: 'e.g. Aurora replicas take over in about 30 seconds',
    tooShort: 'A few words, at least.',
    log: 'Log it (+15 XP)',
    wandered: 'Honestly? I wandered.',
  },

  attention: {
    snitch: { title: 'Attention check', body: 'Are you actually working on this block right now?' },
    nimbus: { title: 'Quick check-in', body: 'Still with the block? Honest answers only; clouds can tell.' },
    yes: 'Yes, locked in (+5 XP)',
    no: 'Honestly, no',
  },

  snap: {
    eyebrow: 'Nimbus to the rescue',
    title: 'Hey. It happens. Even to clouds.',
    bodyDrift: 'Okay, the Snitch was a bit much. Let’s get you back. What pulled you away?',
    body: 'No shame, no penalty. You caught it, and that’s the skill. What pulled you away?',
    causes: {
      phone: { label: 'My phone', title: 'The phone. Classic.', tip: 'Put it in another room, or at least in a drawer, face down. Just having it on the desk quietly drains attention. I’ll guard the drawer. Menacingly.' },
      tab: { label: 'Another tab or app', title: 'The Tab Goblin strikes again.', tip: 'Close it. Not minimise: close. If it really matters, park it and deal with it at the break.' },
      work: { label: 'Other work thoughts', title: 'Work brain, huh?', tip: 'Park the thought, word for word. Once it’s written down, your brain stops nagging you about it.' },
      tired: { label: 'Tired or foggy', title: 'Low battery mode detected.', tip: 'Stand up. Fifteen squats or a two-minute walk, then water. Moving beats a third coffee.' },
      bored: { label: 'Bored', title: 'Boredom: the silent combo killer.', tip: 'Switch the mode, not the topic. Reading? Do practice questions. Watching? Explain it out loud like you’re teaching someone.' },
      stuck: { label: 'Stuck on something hard', title: 'Stuck? That’s where the XP lives.', tip: 'Mark the confusing bit, skip to the next part and come back later. Or find a different explanation of the same thing.' },
    },
    step1: 'Step 1 of 2 · Reset',
    breathIntro: 'Two physiological sighs: a deep breath in through the nose, a short second sip of air on top, then a long, slow breath out through the mouth.',
    breath: ['Breathe in', 'Sip more air', 'Long breath out…'] as const,
    breathReady: 'Ready',
    breathDone: 'Calmer already. I can tell. Clouds are very sensitive to air pressure.',
    next: 'Done, next step',
    step2: 'Step 2 of 2 · Shrink it',
    shrinkTitle: 'Make the next step tiny.',
    shrinkBody: 'The smallest thing you can do in the next two minutes. Not “study networking” — more like “open the notes and read the first section”.',
    stepLabel: 'Tiny next step',
    go: 'Start a 5-minute sprint (+10 XP)',
    goNote: 'Anyone can do five minutes. Even me, and I’m water vapour.',
  },

  lines: {
    snitch: {
      watch: [
        'Observation in progress. Your tab count has been noted.',
        'I am watching. Professionally.',
        'Subject appears to be working. Continuing surveillance.',
        'The paperwork for this block is in order. For now.',
      ],
      hot: [
        'Suspicion is elevated. I have opened a second notebook.',
        'Several departures on file. The file is getting thick.',
        'I am not angry. I am documenting.',
      ],
      paused: 'Paused. I am still here. Just… resting my eye.',
      break: 'Micro-break authorised. Three minutes. I am counting.',
      trip: 'Study trip approved. I have stamped the form.',
      drift: 'Departure without a permit. It has been filed.',
      receipt: 'Receipt verified. Filed under “actually learned something”.',
      clean: 'Block complete. I have nothing to report. This is unusual for me.',
      attentionYes: 'Noted. Carry on.',
      attentionNo: 'An honest answer. Rare. Filed with respect.',
    },
    nimbus: {
      watch: ['You’re doing great. I’ll keep the weather nice.', 'Steady as a stratus. Keep going.', 'Look at you, focusing like a cumulonimbus. Which is to say: intensely.'],
      hot: ['Rough patch? Happens. One small thing next.', 'Let’s reel it back in. Tiny steps.'],
      paused: 'Paused. Take a breath; I’ll hold the clouds.',
      break: 'Round done! Stand up, stretch, hydrate. You’re basically a plant.',
      trip: 'Off to learn something. Bring me back a fact!',
      drift: 'Wandered off? Welcome back. That’s the skill.',
      receipt: 'A real receipt. My fluffy little heart.',
      clean: 'A clean block! I’d rain confetti but I’m trying to cut down.',
      attentionYes: 'Locked in. Love that for you.',
      attentionNo: 'Honest answer. Let’s fix it together.',
    },
  },
} as const;

/** "3 min 12 s" / "42 s". */
export function awayLabel(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export type CauseKey = keyof typeof sessionCopy.snap.causes;
