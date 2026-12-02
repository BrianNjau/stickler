// Every line Nimbus and the Snitch can say. One reviewable file: the app picks from it on the device
// (src/lib/lines), and supabase/migrations/15_mascot_lines.sql is generated from it
// (scripts/gen-lines-sql.ts, kept in step by tests/unit/lines.test.ts).
//
// THE COMEDY STANDARD (tests/unit/lines.test.ts enforces what a test can):
//  - Absurd, deadpan, PG. Family-cartoon absurdity, no cursing.
//  - Nothing lands on the user as a person. No line calls them lazy, stupid, hopeless, a failure, or
//    anything like it. Mock the paperwork, the weather, the camera, the situation: never the human.
//  - The Snitch is ridiculous theatre about surveillance (forms, stamps, ledgers, its own lens), not
//    judgement. Nimbus is warm, never saccharine, and very proud of its puns.
//  - Universal lines (no domain) must read correctly for anyone: exam, business, race, thesis,
//    canvas. Anything that only makes sense for one kind of goal carries that domain.
//  - Nimbus never mentions the Snitch: Nimbus is who speaks when the Snitch is switched off.
//
// HUMOUR TIERS (user_settings.humour_level):
//  0 Plain   short, plain encouragement; never a joke. Shown only at level 0.
//  1 Light   gentle; the occasional pun.        Shown at levels 1–3.
//  2 Silly   the house style.                   Shown at levels 2–3.
//  3 Absurd  full weather-system comedy.        Shown at level 3.
//
// TEMPLATE VARIABLES: {skill} {xp} {count} {name}. A line whose variable isn't supplied is skipped.

export type Persona = 'nimbus' | 'snitch';
export type Domain = 'software' | 'exams' | 'business' | 'fitness' | 'creative' | 'academic' | 'career' | 'admin';
export type Tier = 0 | 1 | 2 | 3;

export type LineEvent =
  | 'block_start'
  | 'watch'
  | 'hot'
  | 'paused'
  | 'break'
  | 'trip'
  | 'drift'
  | 'receipt'
  | 'attention_yes'
  | 'attention_no'
  | 'block_clean'
  | 'block_drifted'
  | 'preflight_skip'
  | 'task_done'
  | 'boss_done'
  | 'idle'
  | 'sleep'
  | 'joke'
  | 'poke'
  | 'combo'
  | 'level_up'
  | 'day_done'
  | 'roast'
  | 'quiet_skill';

export interface LineDef {
  persona: Persona;
  event: LineEvent;
  tier: Tier;
  body: string;
  /** Absent: universal. */
  domain?: Domain;
  /** Relative chance among the lines that are eligible. Default 1. */
  weight?: number;
  /** Minutes before this line may be picked again (as well as the 20-pick window). Default 120. */
  cooldownMinutes?: number;
}

type Tiers = Partial<Record<Tier, readonly string[]>>;
const set = (persona: Persona, event: LineEvent, tiers: Tiers, extra: Pick<LineDef, 'domain' | 'weight' | 'cooldownMinutes'> = {}): LineDef[] =>
  (Object.entries(tiers) as [string, readonly string[]][]).flatMap(([t, bodies]) => bodies.map((body) => ({ persona, event, tier: Number(t) as Tier, body, ...extra })));

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Nimbus: warm, absurd, a cloud with a great deal of self-belief
// ─────────────────────────────────────────────────────────────────────────────────────────────

const nimbus: LineDef[] = [
  ...set('nimbus', 'task_done', {
    0: ['Done.', 'Ticked off.', 'Nice work.', 'One more down.', 'That’s done.', 'Good. Next one.', 'Checked.', 'Progress.'],
    1: [
      'Ticked. Lovely.',
      'That one’s handled.',
      'Another one off the list. I’m beaming.',
      'Done and dusted. Mostly dusted. I don’t have arms.',
      'Look at that list getting shorter.',
      'Nicely done. The list is visibly nervous.',
      'Off the list and into the history books.',
      'That’s a satisfying little tick.',
    ],
    2: [
      'That checkbox never stood a chance.',
      'Ooh, satisfying. Do another one, I’m enjoying this.',
      'Ticked so hard I felt it in my condensation.',
      'Another one! I’d high-five you, but I’d go straight through your hand.',
      'The list is getting shorter and I’m getting fluffier. Coincidence? Yes.',
      'Crushed it. Gently. Clouds are pacifists.',
      'Tick. The sweetest sound in the sky.',
      'One down. I’ve told the other clouds. They’re impressed.',
    ],
    3: [
      'Done! Like the time I rained on a parade, except good, and nobody chased me.',
      'I’m so proud I accidentally made a rainbow. Nobody look.',
      'That tick was so clean you could eat off it. I don’t eat. I’m vapour.',
      'Ticked! Somewhere a weather forecaster just said “unexpectedly productive”.',
      'Another one! I’m going to need a bigger sky for all this pride.',
      'I’ve been told to stay calm. I am a cumulonimbus of calm.',
    ],
  }),
  ...set('nimbus', 'boss_done', {
    0: ['The big one’s done.', 'Hard task, done.'],
    1: ['That was the hard one. Done.', 'The boss is down. Take a breath.'],
    2: ['BOSS DOWN. Somebody alert the authorities.', 'That was the hard one. Show-off.'],
    3: ['Boss defeated. I’ve started writing the ballad. It mostly rhymes with “drizzle”.', 'You beat the boss. I fainted a little. It looked like fog.'],
  }),
  ...set('nimbus', 'watch', {
    0: ['Keep going.', 'You’re doing fine.', 'Steady.', 'One thing at a time.', 'Stay with it.', 'Good focus.', 'Nearly there.', 'Keep at it.'],
    1: [
      'You’re doing great. I’ll keep the weather nice.',
      'Steady as a stratus. Keep going.',
      'Quiet focus. My favourite kind of forecast.',
      'I’m right here, hovering supportively.',
      'Calm skies, clear head. Carry on.',
      'You’re in the zone. I’m just outside it, keeping guard.',
      'This is going well. Don’t tell anyone I said so.',
      'Keep that rhythm. I’m humming along. Silently.',
    ],
    2: [
      'Look at you, focusing like a cumulonimbus. Which is to say: intensely.',
      'I’d cheer, but I don’t want to break the spell.',
      'Focus level: fog so thick you can’t see the distractions.',
      'I’ve cleared your schedule of thunderstorms.',
      'If focus were rain, we’d be on a flood warning.',
      'I’m keeping the tangents out. One tried. I drizzled on it.',
      'Shh. I’m guarding the door. I am the door. I am also a cloud.',
      'Steady progress. My favourite weather pattern.',
    ],
    3: [
      'I just told a passing seagull to keep it down. It did not. Seagulls are like that.',
      'Focus this strong usually needs a permit. I’ve forged one.',
      'I’m doing a tiny rain dance for you. It’s more of a drizzle shuffle.',
      'Plot twist: I was a lighthouse all along. Keep heading toward me.',
      'I’ve been practising my supportive face. This is it. It looks like fog.',
      'Fun fact: clouds can’t clap. I’m clapping on the inside.',
    ],
  }),
  ...set('nimbus', 'hot', {
    0: ['Next small step.', 'Small steps.'],
    1: ['Rough patch? Happens. One small thing next.', 'Let’s reel it back in. Tiny steps.'],
    2: ['A little stormy. Storms pass. Pick the next small thing.', 'We drifted a bit. Clouds do too. Back on course.'],
    3: ['Bit of turbulence. The captain has switched on the “one tiny task” sign.', 'I got blown off course once and ended up over Belgium. We can come back from anything.'],
  }),
  ...set('nimbus', 'paused', {
    0: ['Paused.', 'Take your time.'],
    1: ['Paused. Take a breath; I’ll hold the clouds.', 'Resting is allowed. I’ll wait right here.'],
    2: ['Paused. I’m holding perfectly still. Look. Still.', 'A break in the clouds. Enjoy it.'],
    3: ['Paused. I’m using the time to practise being a cumulus. Fluffier. Fluffier.', 'While we wait, I’ll be shaped like a rabbit. Ta-da. It’s a rabbit.'],
  }),
  ...set('nimbus', 'break', {
    0: ['Break time.', 'Stand up and stretch.'],
    1: ['Round done! Stand up, stretch, have some water.', 'Three minutes: water and a look out of the window.'],
    2: ['Round done! Stand up, stretch, hydrate. You’re basically a plant.', 'Break time. Drink some water. I’m mostly water; I recommend it.'],
    3: ['Break! Go and look at something far away. Not me. I’m right here.', 'Hydrate. I am contractually obliged to say so. The contract is also a cloud.'],
  }),
  ...set('nimbus', 'trip', {
    0: ['Study trip started.', 'Off you go.'],
    1: ['Off to learn something. Bring me back a fact!', 'Go and find it. I’ll keep your seat warm.'],
    2: ['Study trip! Pack snacks. Metaphorical snacks.', 'Go fetch knowledge. I’ll look after the timer.'],
    3: ['Bon voyage! Send me a postcard. Address it to “the sky”.', 'Off into the wilderness of information. Avoid the comment sections.'],
  }),
  ...set('nimbus', 'drift', {
    0: ['Welcome back.', 'Back to it.', 'No problem. Next step.'],
    1: ['Wandered off? Welcome back. That’s the skill.', 'You came back. That’s the part that counts.', 'Happens to everyone. Let’s pick up where you were.'],
    2: [
      'Oh good, you’re back. I was about to file a missing-person report. With myself.',
      'Drifted? Clouds do it professionally. Back on course.',
      'Noticing you drifted is the whole skill. You’ve got it.',
    ],
    3: ['You were gone so long I started a small weather system out of worry. It’s fine now.', 'I once drifted for three weeks and woke up over Portugal. You did great.'],
  }),
  ...set('nimbus', 'receipt', {
    0: ['Logged.', 'Nice find.'],
    1: ['A real receipt. Lovely.', 'One more thing you know now.'],
    2: ['A real receipt. My fluffy little heart.', 'Brain receipt filed. Your head is basically a library now.'],
    3: ['I’ve laminated that receipt. Clouds can’t laminate. I found a way.', 'Fact acquired. I’d put it on the fridge if I had a fridge.'],
  }),
  ...set('nimbus', 'attention_yes', {
    0: ['Good.', 'Great, carry on.'],
    1: ['Locked in. Love that for you.', 'Good answer. Carry on.'],
    2: ['Excellent. I’ll stop asking. For now.', 'Thumbs up. Imagine a thumb. I don’t have one.'],
    3: ['Confirmed. I’ve told the weather bureau: conditions are “focused”.', 'Great! I’ll go back to pretending I wasn’t checking.'],
  }),
  ...set('nimbus', 'attention_no', {
    0: ['Thanks for saying.', 'Let’s reset.'],
    1: ['Honest answer. Let’s fix it together.', 'Fair. Let’s find the next small step.'],
    2: ['Honesty! My favourite. Let’s get you back in.', 'Thanks for telling me. Clouds respect the truth.'],
    3: ['An honest answer. I’m so moved I precipitated slightly.', 'No worries. Even the moon loses focus. That’s why it has phases.'],
  }),
  ...set('nimbus', 'block_start', {
    0: ['Timer on.', 'Here we go.'],
    1: ['Timer’s on. Tangents, you have been warned.', 'Let’s go. One block, one mission.'],
    2: ['Let’s go. I’ll hover supportively, which is my entire skill set.', 'Locked in. Somewhere, a procrastinator senses a disturbance.'],
    3: ['Timer started. I’ve put on my tiny focus helmet. It is also a cloud.', 'Block begins. I’ve cancelled all incoming weather.'],
  }),
  ...set('nimbus', 'block_clean', {
    0: ['Clean block.', 'Done, no drifts.'],
    1: ['A clean block! Not a single drift.', 'Clean block. That’s focus.'],
    2: ['A clean block! I’d rain confetti, but I’m trying to cut down.', 'Zero drifts. I’m so proud I’ve gone slightly pink.'],
    3: ['Clean block. I’ve commissioned a statue. It will be made of mist. It will not last.', 'Not one drift. I told the other clouds. They didn’t believe me.'],
  }),
  ...set('nimbus', 'block_drifted', {
    0: ['Block done.', 'Finished. Well done.'],
    1: ['Block done. Drifts happen; you came back.', 'Done! The drifts don’t cancel the work.'],
    2: ['Block done. A few detours, still arrived. That’s a road trip.', 'Finished with a couple of wobbles. Wobbles are fine. Jelly wobbles.'],
    3: ['Done! A scenic route is still a route.', 'Block cleared, with detours. I took four on the way here. I go where the wind says.'],
  }),
  ...set('nimbus', 'preflight_skip', {
    0: ['Inspection skipped.', 'Straight in, then.'],
    1: ['Skipped the checks. Fair enough, let’s go.', 'No pre-flight today. Fly carefully.'],
    2: ['No inspection? Bold. I’ll check the wings myself.', 'Skipping the checks. I’ve crossed my fingers. I don’t have fingers.'],
    3: ['Pre-flight skipped. I’ve quietly put your phone in a drawer. Metaphorically.', 'Straight to take-off! I’ve fastened my seatbelt. It’s made of fog.'],
  }),
  ...set('nimbus', 'idle', {
    0: ['Ready when you are.', 'Start when you’re ready.', 'Pick a block to begin.', 'Your next block is waiting.', 'Whenever you’re ready.', 'One block at a time.', 'Hello again.', 'Let’s start with one.'],
    1: [
      'Nothing running yet. I’m floating here, ready.',
      'Press start whenever. I’ll be here, hovering.',
      'Hello! The day is open. Let’s fill a bit of it.',
      'Quiet skies. Good time to start something.',
      'I’m warmed up and ready. Well, condensed.',
      'Ready when you are. No rush. Some rush.',
      'Your next block looks very doable from up here.',
      'Tap start and I’ll bring the good weather.',
    ],
    2: [
      'Nothing is running. I’m just floating here. Supportively.',
      'Press start. I dare you. I double-dare you.',
      'I’ve been staring at the start button. It’s staring back.',
      'The timer is bored. Let’s give it something to do.',
      'I’m idling. It’s mostly drifting with intent.',
      'Free tip from a cloud: the first five minutes are the hard bit.',
      'I’ve practised my encouraging face all morning. Start, so I can use it.',
      'Quiet up here. Want to make some noise? Productive noise?',
    ],
    3: [
      'While you decide, I’ve learned to juggle. Raindrops. It’s messy.',
      'I named a small cloud after your next task. It’s very keen to be done.',
      'I tried meditating. I floated off. Start a block and I’ll float back.',
      'I’m doing my impression of a timer. Tick. Tick. That’s all I’ve got.',
      'Breaking news: local cloud extremely ready. More at eleven.',
      'If you start now I’ll do a little loop-the-loop. I can’t. I’ll try.',
    ],
  }),
  ...set('nimbus', 'sleep', {
    0: ['Resting. Tap to wake me.', 'Sleeping. Tap when you’re back.'],
    1: ['Zzz. Tap me when you’re back.', 'Having a little nap. Tap to wake.'],
    2: ['Zzz… dreaming of finished lists. Tap me.', 'Napping. Clouds need their beauty sleep. Tap to wake.'],
    3: ['Zzz… mmh… no, you’re the fluffiest… oh. Hi. Tap me.', 'Asleep. Dreaming I’m a thunderstorm. A very polite one. Tap me.'],
  }),
  // Tap Nimbus. At Plain these are encouragement, not jokes.
  ...set(
    'nimbus',
    'joke',
    {
      0: ['Hi. Keep going.', 'Good to see you.', 'One step at a time.', 'Nice to see you.', 'Small steps count.', 'Keep it up.', 'Steady wins.', 'You’ve got this.'],
      1: [
        'I’m in a good mood. Partly sunny, actually.',
        'I tried to catch fog yesterday. Mist.',
        'Why am I so cheerful? I’m on cloud nine. I’m nine clouds, actually.',
        'My favourite exercise? Drizzling. Short bursts, lots of rest.',
        'What’s a cloud’s favourite game? Hide and mist.',
        'I’d tell you a weather joke, but it might go over your head. Like me.',
        'People call me flighty. I prefer “airborne”.',
        'I don’t like to brag, but I’m very well-rounded. Mostly round.',
      ],
      2: [
        'What do clouds wear under their shorts? Thunderwear. I’ll see myself out.',
        'My therapist says I have a lot of pent-up precipitation.',
        'I asked the sun for advice. It said “lighten up”. Rude, but fair.',
        'I entered a fog-sculpting contest. Nobody could see my entry.',
        'A cloud walks into a bar. Everyone gets a bit damp.',
        'Why don’t clouds get lost? They always know which way the wind blows.',
        'I got stuck on a mountain for a week once. Very peaky.',
        'My cousin is a tornado. Family dinners are a whirlwind.',
      ],
      3: [
        'This is like the time I rained on a parade. Not on purpose. The parade was in my way.',
        'I auditioned to read the weather once. They said I was “too much weather”.',
        'A cloud can weigh as much as a hundred elephants. Please don’t ask which hundred.',
        'I bought a sun hat. Then I realised I am the shade.',
        'I wrote a memoir. Chapter one: “Up”. Chapter two: “Still up”.',
        'I tried online dating. My profile picture was just the sky. Lots of matches. All weather balloons.',
      ],
    },
    { cooldownMinutes: 240 },
  ),
  ...set('nimbus', 'joke', { 2: ['A query walks into a bar, sees two tables and asks: may I join you?', 'Why do programmers prefer dark mode? Light attracts bugs.'], 3: ['I rained on a server room once. They called it a cloud outage. I called it Tuesday.'] }, { domain: 'software', cooldownMinutes: 240 }),
  ...set('nimbus', 'joke', { 2: ['Studying is just arguing with your future self about who suffers.', 'Flashcards are tiny posters for your brain.'], 3: ['The exam can’t see you yet. Let’s keep it that way until you’re ready.'] }, { domain: 'exams', cooldownMinutes: 240 }),
  ...set('nimbus', 'joke', { 2: ['Your first customer is out there right now, ignoring somebody else’s email.', 'Every big company started as one person making a spreadsheet look confident.'], 3: ['I tried selling rain once. Nobody bought it. It was free anyway.'] }, { domain: 'business', cooldownMinutes: 240 }),
  ...set('nimbus', 'joke', { 2: ['Rest days are training. Best sentence in all of sports science.', 'I tried running. I just drifted forward slowly. Personal best, though.'], 3: ['Hydrate. I’m one hundred percent water and look how well I’m doing.'] }, { domain: 'fitness', cooldownMinutes: 240 }),
  ...set('nimbus', 'joke', { 2: ['A blank page is just a very patient critic.', 'Every masterpiece started as a mess somebody refused to throw away.'], 3: ['I painted a self-portrait on a white canvas. Very accurate.'] }, { domain: 'creative', cooldownMinutes: 240 }),
  ...set('nimbus', 'joke', { 2: ['A thesis is a long argument with yourself that you’re allowed to win.', 'Citations: the thank-you notes of research.'], 3: ['Every lecture is someone thinking out loud for an hour. You can do that too.'] }, { domain: 'academic', cooldownMinutes: 240 }),
  ...set('nimbus', 'level_up', {
    0: ['Level {count}.', 'New level.'],
    1: ['Level {count}. Nicely done.', 'You’ve reached level {count}.'],
    2: ['Level {count}. I’d throw confetti but I’m mostly water vapour. Here, have some anyway.', 'New level. The forecast: more of this.', 'A whole level, and I didn’t even rain on it.'],
    3: ['Level {count}! I’m so proud I’ve gone slightly cumulonimbus.', 'Level {count}. I’ve informed the moon. The moon said “cool”.'],
  }),
  ...set('nimbus', 'day_done', {
    0: ['Day done.', 'Everything’s done today.'],
    1: ['Whole day done. Rest well.', 'That’s the day. Nicely done.'],
    2: ['Whole day cleared. Go and touch grass, you magnificent creature.', 'Every task done. The rest of the evening is officially yours.'],
    3: ['Day complete. I’ve booked us both a sunset. Front row.', 'Whole list done! I’m going to rain a tiny bit out of joy. Stand back.'],
  }),
  ...set('nimbus', 'combo', {
    0: ['Combo {count}.', '{count} clean blocks in a row.'],
    1: ['Combo ×{count}. A lovely streak of focus.', '{count} clean blocks running. Keep it up.'],
    2: ['Combo ×{count}. Sunglasses on. It’s getting bright in here.', 'Combo ×{count}. Too cool. I’ve literally condensed.'],
    3: ['Combo ×{count}. I’m wearing sunglasses indoors. I am always indoors and outdoors.', 'Combo ×{count}. Too cool for school. Too cool for weather.'],
  }),
  ...set('nimbus', 'quiet_skill', {
    0: ['{skill}: {xp} XP this week.', '{skill} has been quiet this week.'],
    1: ['{skill} had a quiet week ({xp} XP). One block would wake it up.', '{skill} could use a little attention this week.'],
    2: ['{skill} had a quiet week ({xp} XP). It’s not sulking. It’s waiting.', '{skill}: {xp} XP this week. One small block and it’ll perk right up.'],
    3: ['{skill} has been so quiet I checked it had a pulse. It does. Give it a block.', '{skill} sent me a postcard: “Miss you. {xp} XP.” Bit dramatic.'],
  }),
];

// ─────────────────────────────────────────────────────────────────────────────────────────────
// The Snitch: a surveillance camera that takes its paperwork extremely seriously
// ─────────────────────────────────────────────────────────────────────────────────────────────

const snitch: LineDef[] = [
  ...set('snitch', 'watch', {
    0: ['Recording.', 'Session in progress.', 'Observing.', 'Logged.', 'Watching the session.', 'All quiet.', 'Session on record.', 'Monitoring.'],
    1: [
      'Observation in progress. Your tab count has been noted.',
      'I am watching. Professionally.',
      'Subject appears to be working. Continuing surveillance.',
      'The paperwork for this block is in order. For now.',
      'Session recorded in triplicate.',
      'All activity is being logged. Carry on.',
      'Camera on. Lens clean. Opinions withheld.',
      'Nothing to report. I will keep looking.',
    ],
    2: [
      'This session is being recorded for quality and training purposes. Mostly mine.',
      'Blink if you are focused. I will not blink. No eyelid budget.',
      'I have filed a form confirming you are working. It required four stamps.',
      'Surveillance status: thrilling. Nothing is happening. I love it.',
      'I have zoomed in on your focus. It is very in focus.',
      'This session has been classified. Clearance level: you.',
      'I have nothing to report and I find that deeply suspicious.',
      'Department of Watching, desk four, still watching.',
    ],
    3: [
      'I requested a second camera to watch the first camera. Denied. I am watching it myself.',
      'For the record: the record is going well.',
      'I have prepared a slideshow of you working. It is one slide. It is very good.',
      'Status update for headquarters: subject is concentrating. Headquarters is me.',
      'I would like to report suspicious behaviour. It is mine. I have not looked away for forty minutes.',
      'My lens is fogged with respect. That is not a metaphor. Please wipe it later.',
    ],
  }),
  ...set('snitch', 'hot', {
    0: ['Suspicion high.', 'Several departures on file.'],
    1: ['Suspicion is elevated. I have opened a second notebook.', 'Several departures on file. The file is getting thick.'],
    2: ['I am not angry. I am documenting.', 'The filing cabinet is full. I have ordered a bigger filing cabinet.', 'Alert level: amber. I have put on a tiny amber hat.'],
    3: ['I have started a documentary about this session. Working title: “Where Did They Go”.', 'Headquarters has been notified. Headquarters is also me. We are concerned, as a team.'],
  }),
  ...set('snitch', 'paused', {
    0: ['Paused.', 'Session paused.'],
    1: ['Paused. I am still here. Just resting my eye.', 'Pause noted. The clock is stopped. I am not.'],
    2: ['Paused. I will use this time to reorganise the evidence alphabetically.', 'Pause logged. I am pretending not to watch. Badly.'],
    3: ['Paused. I have put the kettle on. I cannot drink. It is for morale.', 'Pause filed under “P”. Also under “suspicious”. Cross-referenced.'],
  }),
  ...set('snitch', 'break', {
    0: ['Break started.', 'Break time.'],
    1: ['Micro-break authorised. Three minutes. I am counting.', 'Break approved. Stand up. Stretch. It is in the regulations.'],
    2: ['Break granted. Please sign here. And here. Initial there.', 'Official break. The camera is looking at the wall out of politeness.'],
    3: ['Break authorised by the Ministry of Breaks. I am the minister. I also run the canteen.', 'Three-minute break. I will not watch you drink water. I will hear it.'],
  }),
  ...set('snitch', 'trip', {
    0: ['Study trip logged.', 'Trip approved.'],
    1: ['Study trip approved. I have stamped the form.', 'Trip logged. Leaving now is not a departure.'],
    2: ['Study trip approved. Please return with evidence of learning.', 'Visa granted. Destination: knowledge. Duration: reasonable.'],
    3: ['Trip approved. Here is a small imaginary passport. Do not lose it.', 'You may leave the jurisdiction. Border control has been told. Border control is me in a hat.'],
  }),
  ...set('snitch', 'drift', {
    0: ['Drift logged.', 'Departure recorded.', 'Noted.', 'Logged. Back to it.', 'Away time recorded.', 'Drift on file.', 'Recorded. Carry on.', 'Entry made.'],
    1: [
      'Infraction logged.',
      'You were gone. I was not.',
      'Departure without a permit. It has been filed.',
      'An honest confession. Filed with respect.',
      'Drift recorded. The ledger thanks you for your honesty.',
      'Absence documented. Welcome back to the record.',
      'I wrote it down. That is all I do. Writing things down.',
      'Logged. The form is complete. You may resume.',
    ],
    2: [
      'The ledger never forgets. It is append-only. Like my filing cabinet.',
      'Infraction logged in red ink. I only own red ink.',
      'I have stamped your file. The stamp says “STAMPED”. It is a very literal stamp.',
      'Departure noted. I have drawn a small face in the margin. The margin looks worried.',
      'Filed under “away”. Cross-referenced under “back now”. Excellent.',
      'This goes on your permanent record. Your permanent record is long and mostly gold stars.',
      'I logged the drift and then logged myself logging it. Due process.',
      'Confession received. I have nothing further. I have a lot further. I will save it.',
    ],
    3: [
      'Infraction logged. The authorities have been alerted. The authorities are a sticky note on my lens.',
      'I have opened an investigation. Prime suspect: the phone. It has no alibi.',
      'Your absence has been reported to the International Bureau of Absences. They are also absent.',
      'I followed you with my eye as far as I could. I am a fixed camera. It was not far.',
      'Drift logged. The distraction has been demoted to “mild nuisance”, effective immediately.',
      'The drift is on file. The file is on a shelf. The shelf is labelled “Shelf”. We are very organised.',
    ],
  }),
  ...set('snitch', 'receipt', {
    0: ['Receipt logged.', 'Learning noted.'],
    1: ['Receipt verified. Filed under “actually learned something”.', 'Evidence of learning received. Thank you.'],
    2: ['Receipt accepted. Checked under ultraviolet light. Authentic.', 'Proof of brain received. I have photocopied it. Twice.'],
    3: ['This receipt is so good I have framed it. The frame is also a receipt.', 'Receipt verified by the Department of Knowing Things. Department head: me.'],
  }),
  ...set('snitch', 'attention_yes', {
    0: ['Confirmed.', 'Noted. Carry on.'],
    1: ['Confirmation received. Carry on.', 'Answer logged. Proceed.'],
    2: ['Excellent. I will pretend I believed you the first time.', 'Verified. The lie detector is a drawing of a lie detector, but it agrees.'],
    3: ['Logged. Upgraded to “probably working”. It is the highest rank I issue.', 'Thank you for your cooperation. Your cooperation has been laminated.'],
  }),
  ...set('snitch', 'attention_no', {
    0: ['Thanks for saying.', 'Noted. Reset and go.'],
    1: ['An honest answer. Rare. Filed with respect.', 'Honesty logged. It improves your file.'],
    2: ['Truth received. The truth always gets a gold star in my system.', 'Thank you. Honest answers skip the queue.'],
    3: ['An honest answer. I am so unused to this I have dropped my clipboard.', 'Noted. Here is a certificate of honesty. It is a sticky note. It says “honest”.'],
  }),
  ...set('snitch', 'block_start', {
    0: ['Recording started.', 'Session begins.'],
    1: ['Observation started. Everything is logged. In an append-only ledger.', 'Camera on. Timer on. Opinions on standby.'],
    2: ['I see you. I always see you. It is, regrettably, my whole personality.', 'Surveillance commencing. Please keep your hands where the work is.'],
    3: ['Session start recorded. I have also recorded myself recording it. For completeness.', 'Block started. I have dimmed the lights. I cannot dim lights. I have dimmed my opinion of them.'],
  }),
  ...set('snitch', 'block_clean', {
    0: ['Clean block.', 'No drifts recorded.'],
    1: ['Block complete. I have nothing to report.', 'Zero infractions. Suspicious, but acceptable.'],
    2: ['Clean block. I have nothing to report. This annoys me.', 'Zero departures. I shredded the empty form out of habit.'],
    3: ['Clean block. I wrote a report anyway. It says “nothing happened” in a very official font.', 'Not one drift. I am checking my own lens for faults.'],
  }),
  ...set('snitch', 'block_drifted', {
    0: ['Block complete.', 'Done. Drifts recorded.'],
    1: ['Block complete. A few departures on file. Filed.', 'Done. The record shows effort and some detours.'],
    2: ['Block closed. The paperwork is longer than the block. That is normal.', 'Finished. The drifts are recorded; so is the finishing.'],
    3: ['Block complete. The file now has chapters. Chapter three is my favourite.', 'Done. I have colour-coded the detours. They are all red. I only own red.'],
  }),
  ...set('snitch', 'preflight_skip', {
    0: ['Inspection skipped.', 'No pre-flight.'],
    1: ['Inspection skipped. Noted in your permanent file.', 'Pre-flight skipped. The clipboard has questions.'],
    2: ['No inspection. I have done one myself, of the room. The room passed.', 'Skipping checks. I have ticked the boxes for you. In pencil. Faintly.'],
    3: ['Inspection skipped. My clipboard has gone home early to think about it.', 'No pre-flight? Then I will fly this session on instruments alone. The instruments are me.'],
  }),
  // Tap the Snitch.
  ...set('snitch', 'poke', {
    0: ['Please do not tap the camera.', 'Camera working normally.', 'Still recording.', 'Lens in use.', 'Please do not touch the lens.', 'All systems normal.', 'On duty.', 'Hello. Please continue.'],
    1: [
      'Do not poke the Snitch. I am not a button.',
      'That is my lens. Please refrain.',
      'Tap noted. Tap filed.',
      'Your poke has been logged as a poke.',
      'Please do not adjust the surveillance.',
      'Contact registered. Please resume work.',
      'Fingerprints on the lens. I am filing a complaint with myself.',
      'I felt that. I did not enjoy it. Noted.',
    ],
    2: [
      'Do not poke the Snitch. I am not a button. Technically I am. Do not.',
      'Hands off the evidence.',
      'Poking the camera is a level-two infraction. I invented level two just now.',
      'I have opened a tap-related case file. It is already thick.',
      'Please stop. My lens has feelings. Mostly suspicion.',
      'You poked me. I have zoomed in on your finger. It looks guilty.',
      'Touching surveillance equipment requires a permit. I can see you do not have one.',
      'Every tap is logged. That one was very loud.',
    ],
    3: [
      'Ow. I do not feel pain. I am logging some anyway, for the drama.',
      'You have poked the camera. The camera now watches more. That is how it works.',
      'Tap received. Forwarded to the Department of Taps. They will not reply.',
      'Poke logged under “provocations”. The folder is labelled in my best handwriting.',
      'Poke me again and I will rotate fifteen degrees. Menacingly.',
      'This is an outrage against a filing system. I am writing to my representative. I am my representative.',
    ],
  }),
  // The week's quietest skill (the Path).
  ...set('snitch', 'roast', {
    0: ['{skill}: {xp} XP this week.', '{skill} is behind the others this week.'],
    1: ['{skill}: {xp} XP this week. The paperwork on this one is getting thin.', '{skill} has a very slim file this week.'],
    2: ['{skill}: {xp} XP this week. Its notes have filed a missing-persons report.', '{skill}: {xp} XP in seven days. I have put out an all-points bulletin.'],
    3: ['{skill}: {xp} XP. I have hired a private investigator to find it. The investigator is me in a coat.', '{skill} has gone so quiet I have started leaving it voicemails.'],
  }),
  ...set('snitch', 'roast', { 2: ['The exam date does not negotiate. I have tried on your behalf. It declined.'] }, { domain: 'exams' }),
  ...set('snitch', 'roast', { 2: ['No outreach logged this week. Customers cannot buy from someone they have never heard of.'] }, { domain: 'business' }),
  ...set('snitch', 'roast', { 3: ['Your running shoes have applied for asylum. They miss you.'] }, { domain: 'fitness' }),
];

export const LIBRARY: readonly LineDef[] = [...nimbus, ...snitch];

/** Events that fire often: each needs at least eight eligible lines at every humour level. */
export const FREQUENT: readonly (readonly [Persona, LineEvent])[] = [
  ['nimbus', 'task_done'],
  ['nimbus', 'watch'],
  ['nimbus', 'idle'],
  ['nimbus', 'joke'],
  ['snitch', 'watch'],
  ['snitch', 'drift'],
  ['snitch', 'poke'],
];

/** When the Snitch is switched off, its events are spoken by Nimbus instead (none of them silently). */
export const NIMBUS_STANDS_IN: Partial<Record<LineEvent, LineEvent>> = { roast: 'quiet_skill', poke: 'joke' };
