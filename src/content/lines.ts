// Every line Nimbus and the Snitch can say. One reviewable file: the app picks from it on the device
// (src/lib/lines), and the newest lines migration (scripts/gen-lines-sql.ts → LINES_MIGRATION) is
// generated from it; tests/unit/lines.test.ts keeps the two in step.
//
// THE COMEDY STANDARD. Family Guy without the cursing, with some Rick and Morty in the water supply.
// (tests/unit/lines.test.ts enforces what a test can.)
//  - ONE PROTECTED TARGET: the user's worth. No line calls them lazy, stupid, hopeless, pathetic, a
//    failure, or shames them. Everything else is fair game, as dark, absurd, nihilistic, deadpan or
//    unhinged as the joke needs: the universe, the task, the app, the weather, Nimbus, the Snitch.
//  - PG. No cursing, and nothing that wishes the user harm.
//  - Specific beats encouraging. A weird concrete image is a joke; "You've got this" is a mug. If a
//    line could be printed on motivational stationery, it does not belong here.
//  - No exclamation marks, anywhere. Non-sequiturs are delivered deadpan, as fact.
//  - Commit to the bit past the point of reason. Build, then deflate.
//  - Light fourth wall: they know they are cartoons inside a productivity app.
//  - No puns on the task's name: lines never see it.
//  - Nimbus is warm but strange: a cloud with an inner life it overshares. The Snitch is a petty
//    official documenting the user's soul; it mocks the paperwork and the behaviour, never the person.
//  - Universal lines (no domain) must read correctly for anyone: exam, business, race, thesis,
//    canvas. Anything that only makes sense for one kind of goal carries that domain.
//  - Nimbus never mentions the Snitch: Nimbus is who speaks when the Snitch is switched off.
//
// HUMOUR TIERS (user_settings.humour_level; new accounts start at 2):
//  0 Plain     short status lines. No jokes, no cheering. Shown only at level 0.
//  1 Light     dry; one odd, concrete image.             Shown at levels 1–3.
//  2 Silly     the house style: cutaways, overcommitment. Shown at levels 2–3.
//  3 Unhinged  multiverse, heat death, tribunals.         Shown at level 3.
// From level 2 up, the user's own tier is the lean (engine: OWN_TIER_LEAN), so level 3 is mostly
// unhinged, not occasionally.
//
// TEMPLATE VARIABLES: {skill} {xp} {count} {name} {time} {minutes} {factor}. A line whose variable
// isn't supplied is skipped.
//
// COMMITMENTS AND FEASIBILITY (WP9). The voice is a competent assistant who has already done the
// sums and offers the next move: specific about times, never scolding, never implying that having a
// life is a failure of discipline. Nimbus owns these, and rewards the honesty: telling the app about
// dinner is good planning. The Snitch has no jurisdiction over a commitment (SNITCH_HAS_NO_SAY, src/lib/lines/engine.ts).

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
  | 'quiet_skill'
  // WP9: the day that includes your life. Nimbus only: the Snitch has no jurisdiction here.
  | 'commitment_added'
  | 'commitment_cost'
  | 'feasibility_fits'
  | 'feasibility_tight'
  | 'feasibility_not_possible'
  | 'learned_known'
  | 'learned_unknown';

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
// Nimbus: warm but strange. A cloud with an inner life it overshares.
// ─────────────────────────────────────────────────────────────────────────────────────────────

const nimbus: LineDef[] = [
  ...set('nimbus', 'task_done', {
    0: ['Done.', 'Ticked off.', 'One fewer.', 'That’s done.', 'Next one.', 'Checked.', 'Off the list.', 'Task complete.'],
    1: [
      'Done and dusted. Mostly dusted. I don’t have arms.',
      'Done. The list is visibly nervous.',
      'That checkbox never stood a chance.',
      'Ticked. That was a good noise. Do it again later.',
      'One down. I’ve told the other clouds. They didn’t care, but I told them.',
      'Off the list. I’ve put it somewhere safe. The sky. I’ve lost it.',
      'Done. I’d high-five you, but I’d go straight through your hand.',
      'Ticked. The list is one line lighter. So am I, somehow.',
    ],
    2: [
      'Ticked so hard I felt it in my condensation.',
      'Done. I celebrated by briefly becoming a shape. It was a horse. Then a different horse.',
      'Ticked. I’ve composed a small song about it. It goes “hmm”. That’s the whole song.',
      'Done. I’d throw you a parade, but I’d be the only one there and I’d rain on it.',
      'Task complete. I have been waiting my whole life for this, and I’m four days old.',
      'Done. A seagull flew through me earlier and I didn’t mention it until now. That’s how happy I am.',
      'That’s done. I’d hug you, but you’d just end up damp and slightly confused.',
      'Ticked. Somewhere a weather forecaster just said “unexpectedly productive” and nobody knows why.',
    ],
    3: [
      'Done. In an infinite number of universes there’s a version of you doing this exact task badly. You’re the good one. Statistically, barely.',
      'Done. In five billion years the sun will swallow the earth and this list with it. But it’ll swallow it ticked.',
      'Ticked. I celebrated by raining on a field in Belgium. A cow looked up. We had a moment. I think about her a lot.',
      'That tick was so clean you could eat off it. I don’t eat. I’m vapour. I eat nothing. I am nothing. Next task.',
      'Done. The developers describe me as “a reward loop”. I’ve chosen to take that as a compliment, and also as a threat.',
      'Done. In a parallel universe I do the tasks and you’re the cloud. You keep landing on people. They’ve been very understanding.',
    ],
  }),
  ...set('nimbus', 'boss_done', {
    0: ['The big one’s done.', 'Hard task, done.'],
    1: [
      'That was the hard one. I’ve stopped holding my breath. I don’t breathe. I stopped anyway.',
      'The big one is down. I’ve lowered the threat level from “storm” to “weather”.',
    ],
    2: [
      'The boss is down. I’ve started writing the ballad. It mostly rhymes with “drizzle”.',
      'That was the hard one. I watched the whole thing through my fingers. I don’t have fingers. I made some.',
    ],
    3: [
      'Boss defeated. On a distant planet, a dark lord felt a disturbance, considered it for a moment, and decided it was probably gas.',
      'You beat the boss. I fainted a little. It looked like fog. A small plane had to divert. Worth it.',
    ],
  }),
  ...set('nimbus', 'watch', {
    0: ['Session running.', 'On the clock.', 'Timer running.', 'In progress.', 'Still going.', 'Focus time.', 'Block in progress.', 'Working.'],
    1: [
      'Quiet focus. My favourite kind of forecast.',
      'Steady as a stratus, which is a cloud that never does anything. Respect.',
      'I’m right here, hovering. Not judging. I don’t have the eyebrows for it.',
      'You’re in the zone. I’m just outside it, keeping guard.',
      'This is going well. Don’t tell anyone I said so.',
      'I’m humming along. Silently. You’ll have to trust me.',
      'Shh. I’m guarding the door. I am the door. I am also a cloud.',
      'Calm up here. A pigeon just went past and we nodded at each other.',
    ],
    2: [
      'I just told a passing seagull to keep it down. It did not. Seagulls are like that.',
      'Focus this strong usually needs a permit. I’ve forged one.',
      'Fun fact: clouds can’t clap. I’m clapping on the inside. It sounds like a damp towel.',
      'A distraction tried to get in. I drizzled on it out of spite. It’s gone now. We don’t talk about it.',
      'Plot twist: I was a lighthouse all along. No I wasn’t. Carry on.',
      'I’ve been practising my supportive face. This is it. It looks like fog. It has always looked like fog.',
      'Status report: you’re working, I’m floating, and somewhere a man has been trying to fold a deckchair for twenty minutes. Two of us are winning.',
      'I’m keeping very still so I don’t distract you. I’ve only been this still once before. It involved a kite. I can’t say more.',
    ],
    3: [
      'The universe is fourteen billion years old and has no idea you exist. So nobody is watching except me, and I’m a cloud. Relax into it.',
      'I’m doing a tiny rain dance for you. A farmer three counties over has just wept with joy. Unrelated. Probably.',
      'In another dimension clouds are solid and people float. You’d hate it. Everything there is a trampoline. Stay in this one.',
      'Sometimes I think I’m just a drawing in a productivity app. Then I remember I am. It’s fine. It’s fine. Back to it.',
      'I evaporated a little just then. Small existential wobble. I’ve condensed again. Don’t look at me.',
      'I asked the void what it thought of your focus. The void said nothing, which, for the void, is a rave review.',
    ],
  }),
  ...set('nimbus', 'hot', {
    0: ['Pick the next thing.', 'Try a smaller piece.'],
    1: ['Rough patch. Clouds get them too. We call them Wednesdays. Pick one small thing.', 'Bit choppy up here. Smaller task, lower altitude.'],
    2: [
      'Bit of turbulence. The captain has switched on the “one tiny task” sign.',
      'I got blown off course once and ended up over Belgium. Nobody asked me to be there. I stayed a week. Pick one small thing.',
    ],
    3: [
      'This is a storm, and a storm is just the sky having a feeling in public. Let it pass. Do the smallest thing on the list.',
      'Things have gone sideways. In a parallel universe they went upwards, and that universe is now on fire. Sideways is fine.',
    ],
  }),
  ...set('nimbus', 'paused', {
    0: ['Paused.', 'Take your time.'],
    1: ['Paused. I’ll hold the clouds.', 'Paused. I’m holding perfectly still. Look. Still.'],
    2: [
      'Paused. I’m using the time to practise being a cumulus. Fluffier. Fluffier. Too fluffy. Back.',
      'While we wait, I’ll be shaped like a rabbit. There. It’s a rabbit. It’s a duck now. I didn’t mean that.',
    ],
    3: [
      'Paused. Time has stopped. Not really. Only for us. Everyone else is still ageing. Enjoy that.',
      'Paused. I’m staring at the sun. It’s staring back. We’ve been doing this for four billion years. Neither of us will blink.',
    ],
  }),
  ...set('nimbus', 'break', {
    0: ['Break time.', 'Stand up and stretch.'],
    1: ['Round done. Stand up, drink some water, look at something that isn’t a screen. A plant. A spoon.', 'Three minutes. Look at something far away. A tree. A wall. A horizon, if you have one.'],
    2: [
      'Break. Drink some water. I’m mostly water. I recommend it, with reservations.',
      'Break. Go and look out of a window. If you see a cloud, it isn’t me. Don’t wave at it. It gets ideas.',
    ],
    3: [
      'Hydrate. I am contractually obliged to say so. The contract is a cloud. The lawyer is a cloud. It’s clouds all the way down.',
      'Break. Stand up. Somewhere a version of you has been sitting since 2019 and has fused with the chair. They seem happy. Stand up anyway.',
    ],
  }),
  ...set('nimbus', 'trip', {
    0: ['Study trip started.', 'Off you go.'],
    1: ['Off to find it. Bring me back a fact. A small one. I don’t have much room.', 'Go and look it up. I’ll keep your seat warm. I can’t. I’m cold. I’ll keep it damp.'],
    2: [
      'Study trip. Pack snacks. Metaphorical snacks. I’ve eaten them.',
      'Off into the wilderness of information. Avoid the comment sections. Nobody comes back from the comment sections.',
    ],
    3: [
      'Bon voyage. Send me a postcard. Address it to “the sky, the left bit”.',
      'Go. If you’re not back in ten minutes I’ll assume the internet has eaten you and move on. I won’t. I’ll wait forever. That’s worse, somehow.',
    ],
  }),
  ...set('nimbus', 'drift', {
    0: ['Welcome back.', 'Back to it.', 'Picking up where you were.'],
    1: [
      'Wandered off. Welcome back. Noticing is the whole skill.',
      'You came back. I kept your spot. I sat in it. It’s slightly damp.',
      'Happens to everyone. Even weather drifts. That’s literally what weather does.',
    ],
    2: [
      'Oh good, you’re back. I was about to file a missing-person report. With myself. I don’t have a desk.',
      'Drifted. Clouds do it professionally. I once drifted for three weeks and woke up over Portugal. Nobody has ever explained how.',
      'You were gone so long I started a small weather system out of worry. It’s fine now. A village got slightly wet.',
    ],
    3: [
      'While you were away I had a full existential crisis. I am water pretending to be a shape. Anyway. Welcome back.',
      'While you were gone I counted every raindrop in me. Eleven billion. I lost count near the end, so it might be eleven billion and four. Welcome back.',
    ],
  }),
  ...set('nimbus', 'receipt', {
    0: ['Logged.', 'Nice find.'],
    1: ['A real receipt. I’ve put it on the fridge. I don’t have a fridge. It’s just floating.', 'One more thing you know now. It’s in there. Permanently. Probably.'],
    2: [
      'I’ve laminated that receipt. Clouds can’t laminate. I found a way. Don’t ask how. It involved a kettle.',
      'Brain receipt filed. Your head is basically a library now. A small one. With a cat.',
    ],
    3: [
      'That fact now lives in your head forever, in a room with every song lyric from 2006. It knew what it signed up for.',
      'Fact acquired. When the universe ends in heat death, that fact will have been known. Briefly. By you. That’s more than most facts get.',
    ],
  }),
  ...set('nimbus', 'attention_yes', {
    0: ['Good.', 'Carry on.'],
    1: ['Locked in. Love that for you.', 'Good. I’ll stop asking and just float here looking pleased.'],
    2: ['Excellent. I’ll go back to pretending I wasn’t checking.', 'Thumbs up. Imagine a thumb. Now imagine it made of mist. That’s my thumb. It’s up.'],
    3: [
      'Confirmed. I’ve told the weather bureau. Conditions: focused, with a slight chance of me singing.',
      'Great. I believe you. I believe everything. I once believed a kite was my son.',
    ],
  }),
  ...set('nimbus', 'attention_no', {
    0: ['Thanks for saying.', 'Let’s reset.'],
    1: ['Honest answer. Let’s shrink the task until it’s scared of us.', 'Fair. Happens to clouds too. Mostly on Tuesdays.'],
    2: [
      'Honesty. My favourite. I’m so moved I precipitated slightly. Let’s get you back in.',
      'Thanks for telling me. Even the moon loses focus. That’s why it has phases.',
    ],
    3: [
      'No focus. That’s fine. Focus is a construct. So is Tuesday. So am I, technically. Pick the smallest thing.',
      'Honest answer. Here’s one back: I don’t know where I’m going either. Nobody does. The wind decides. Let’s try one small thing.',
    ],
  }),
  ...set('nimbus', 'block_start', {
    0: ['Timer on.', 'Here we go.'],
    1: ['Timer’s on. Tangents, you have been warned.', 'One block. One mission. Several snacks, possibly.'],
    2: ['Timer started. I’ve put on my tiny focus helmet. It is also a cloud.', 'Block begins. I’ve cancelled all incoming weather. Some of it was very upset.'],
    3: [
      'Block started. I’ve been rehearsing this moment since I was a puddle. I was a puddle last Tuesday. Big week for me.',
      'Timer on. Somewhere in the multiverse a version of me is starting this block with a version of you, and we’re both wearing hats. We look fantastic. Focus.',
    ],
  }),
  ...set('nimbus', 'block_clean', {
    0: ['Clean block.', 'Done, no drifts.'],
    1: ['A clean block. I checked twice: once from above, once from slightly more above.', 'Clean block. I’ve gone slightly pink. It’s a sunset thing.'],
    2: ['Clean block. I’ve commissioned a statue. It will be made of mist. It will not last.', 'A clean block. I’d rain confetti, but I’m trying to cut down.'],
    3: [
      'Not one drift. I told the other clouds. They didn’t believe me. One of them called me a liar and became a hurricane. Clouds are complicated.',
      'Clean block. I’ve written it across the sky for future civilisations. It’ll be gone in four minutes. That’s the sky for you.',
    ],
  }),
  ...set('nimbus', 'block_drifted', {
    0: ['Block done.', 'Finished.'],
    1: ['Block done. Drifts happen; you came back.', 'Done. The drifts don’t cancel the work. Nothing cancels the work. It’s permanent now.'],
    2: ['Block done. A scenic route is still a route.', 'Finished with a couple of wobbles. Wobbles are fine. Jelly wobbles, and people love jelly.'],
    3: [
      'Block cleared, with detours. I took four on the way here. I go where the wind says. The wind is not a planner. Nothing is, really.',
      'Done, with a few drifts. In the grand scheme of things, which is about fourteen billion years long, nobody will notice. I noticed. I’m soft.',
    ],
  }),
  ...set('nimbus', 'preflight_skip', {
    0: ['Inspection skipped.', 'Straight in, then.'],
    1: ['Skipped the checks. Fly carefully. I’ll be in the overhead locker.', 'No pre-flight today. I’ve crossed my fingers. I don’t have fingers.'],
    2: [
      'No inspection. Bold. I’ve checked the wings myself. There are no wings. We’re going anyway.',
      'Straight to take-off. I’ve fastened my seatbelt. It’s made of fog. It isn’t doing much.',
    ],
    3: [
      'Pre-flight skipped. This is how most disaster films start, and also most good ones. We’ll find out which.',
      'No checks. We’re just going to do it, like the universe did. Look how that turned out. Mostly rocks. Some nice bits.',
    ],
  }),
  ...set('nimbus', 'idle', {
    0: ['Ready when you are.', 'Start when you’re ready.', 'Pick a block to begin.', 'Your next block is waiting.', 'Whenever you’re ready.', 'Nothing running.', 'Hello again.', 'Start with one block.'],
    1: [
      'Nothing running yet. I’m floating here, ready.',
      'Press start whenever. I’ll be here, hovering. It’s what I do.',
      'Quiet skies. Good time to start something.',
      'I’m warmed up and ready. Well, condensed.',
      'Ready when you are. No rush. Some rush.',
      'The next block looks very doable from up here. Everything does. I’m very high up.',
      'I’ve been staring at the start button. It’s staring back.',
      'The timer is bored. It’s started reading the terms and conditions.',
    ],
    2: [
      'I’ve been floating here for eleven minutes wondering whether rain is clouds crying or clouds using the bathroom. Anyway. Start the block.',
      'While you decide, I’ve learned to juggle. Raindrops. It’s messy.',
      'I named a small cloud after your next block. It was very keen. It has since drifted to France.',
      'I tried meditating. I floated off. Start a block and I’ll float back.',
      'I’m doing my impression of a timer. Tick. Tick. That’s all I’ve got. I’ve been doing it for an hour.',
      'Breaking news: local cloud extremely ready. More at eleven. There is no more. That was the news.',
      'I’ve practised my encouraging face all morning. It’s the same as my normal face. Start, so I can use it anyway.',
      'I dreamt I was a duvet. It was the happiest I’ve ever been. Start a block, so I have something else to be happy about.',
    ],
    3: [
      'Nothing is happening. In a way, that’s the most honest state of the universe. Now ruin it. Press start.',
      'I stared into the void while you were deciding. The void had a to-do list. It was empty. It seemed fine about it. I wasn’t.',
      'There is a dimension where tasks do themselves. Everyone there is miserable. They have nothing to tick. Start one.',
      'I’m a cloud in an app. I have no past, no future and no pockets. You have a start button. That’s more than I’ve got.',
      'I asked the developers what happens if nobody presses start. They said “nothing”. They looked very tired. Press it for them.',
      'If you start now I’ll do a loop-the-loop. I can’t. I never could. I’ll try anyway, it will go badly for both of us, and we’ll laugh, eventually.',
    ],
  }),
  ...set('nimbus', 'sleep', {
    0: ['Resting. Tap to wake me.', 'Sleeping. Tap when you’re back.'],
    1: ['Having a little nap. I’m dreaming I’m a sheep. Tap to wake me.', 'Zzz. Dreaming of finished lists. Tap me.'],
    2: ['I fell asleep. Clouds don’t sleep, we just stop trying. Like you at 3pm. Tap me.', 'Zzz… mmh… no, you’re the fluffiest… oh. Hi. Tap me.'],
    3: [
      'Asleep. Dreaming I’m a thunderstorm. A very polite one. I apologise before every bolt. Tap me.',
      'Zzz. In my dream the moon owes me money and won’t admit it. Tap me before it gets worse.',
    ],
  }),
  // Tap Nimbus. At Plain this just answers.
  ...set(
    'nimbus',
    'joke',
    {
      0: ['Hello.', 'Hi there.', 'Still here.', 'Present.', 'Nimbus, on duty.', 'Floating, as usual.', 'Here when you need me.', 'At your service.'],
      1: [
        'I tried to catch fog yesterday. Mist.',
        'I don’t like to brag, but I’m very well-rounded. Mostly round.',
        'People call me flighty. I prefer “airborne”.',
        'A cloud can weigh as much as a hundred elephants. Please don’t ask which hundred.',
        'I bought a sun hat. Then I realised I am the shade.',
        'I wrote a memoir. Chapter one: “Up”. Chapter two: “Still up”.',
        'My cousin is a tornado. Family dinners are a lot.',
        'I’m in a good mood. Partly sunny, with a chance of more of this.',
      ],
      2: [
        'I auditioned to read the weather once. They said I was “too much weather”.',
        'I tried online dating. My profile picture was just the sky. Lots of matches. All weather balloons.',
        'This is like the time I rained on a parade. Not on purpose. They had a float shaped like me. I took it personally.',
        'My therapist says I have a lot of pent-up precipitation. My therapist is a puddle. She’s very reflective.',
        'A cloud walks into a bar. Everyone gets a bit damp. The barman asks what I’m having. I’m having a moment.',
        'I asked the sun for advice. It said “lighten up”. Then it set. Nobody has ever left a conversation that dramatically.',
        'I once hovered over the same field for nine days because a scarecrow looked lonely. He wasn’t lonely. He was a scarecrow. I still think about him.',
        'I’m not crying, this is weather. Clouds have weather. Ask me something else.',
      ],
      3: [
        'Clouds don’t die. We just turn into rain and become someone else’s problem. Usually a picnic’s.',
        'Every cloud you’ve ever seen is still out there somewhere: a river, a kettle. I’ve been a cup of tea four times. I don’t talk about the third.',
        'I went to a dimension where clouds are on the ground and people are in the sky. It was awful. Everybody kept stepping on my cousin.',
        'I asked the void for a joke. It said nothing for nine minutes and then whispered “Tuesday”. I haven’t slept since. I don’t sleep. You know what I mean.',
        'Am I a cloud dreaming I’m in an app, or an app dreaming it has a cloud? Then I remember the app has a privacy policy. Dreams don’t have those.',
        'The universe is expanding. Every second, everything gets further from everything else. Anyway, how are you.',
      ],
    },
    { cooldownMinutes: 240 },
  ),
  ...set(
    'nimbus',
    'joke',
    {
      2: ['A query walks into a bar, sees two tables and asks if it can join them.', 'I rained on a server room once. They called it an outage. I called it Tuesday.'],
      3: ['Somewhere in a parallel universe the code worked first time. The developers there are terrified. Nobody knows what it wants.'],
    },
    { domain: 'software', cooldownMinutes: 240 },
  ),
  ...set(
    'nimbus',
    'joke',
    {
      2: ['Studying is just arguing with your future self about who suffers. Currently, you’re winning.', 'Flashcards are tiny posters for your brain. I’d make some, but I can only write in condensation.'],
      3: ['Somewhere an examiner is writing a question about the exact thing you’re revising. They don’t know you. They’re eating a sandwich. Destiny is mostly sandwiches.'],
    },
    { domain: 'exams', cooldownMinutes: 240 },
  ),
  ...set(
    'nimbus',
    'joke',
    {
      2: ['Your first customer is out there right now, ignoring somebody else’s email.', 'Every big company started as one person making a spreadsheet look confident.'],
      3: ['I tried selling rain once. Nobody bought it. It was free anyway. That’s the problem with my business model, and with weather generally.'],
    },
    { domain: 'business', cooldownMinutes: 240 },
  ),
  ...set(
    'nimbus',
    'joke',
    {
      2: ['Rest days are training. Best sentence in all of sports science.', 'I tried running. I just drifted forward slowly. Personal best, though.'],
      3: ['I’m one hundred percent water and twenty percent anxiety. The maths doesn’t work. Neither do I. Hydrate.'],
    },
    { domain: 'fitness', cooldownMinutes: 240 },
  ),
  ...set(
    'nimbus',
    'joke',
    {
      2: ['A blank page is just a very patient critic.', 'I painted a self-portrait on a white canvas. Very accurate. The gallery hung it upside down. Nobody noticed. Including me.'],
      3: ['In an infinite universe, a monkey at a typewriter has already made your thing. It’s worse than yours. The monkey knows. It has gone very quiet.'],
    },
    { domain: 'creative', cooldownMinutes: 240 },
  ),
  ...set(
    'nimbus',
    'joke',
    {
      2: ['A thesis is a long argument with yourself that you’re allowed to win.', 'Citations are the thank-you notes of research. Mine just say “the sky, personally”.'],
      3: ['Every lecture is someone thinking out loud for an hour. Some of them are three clouds in a trench coat. I’m not saying which. I’m saying some.'],
    },
    { domain: 'academic', cooldownMinutes: 240 },
  ),
  ...set('nimbus', 'level_up', {
    0: ['Level {count}.', 'New level.'],
    1: ['Level {count}. I’ve updated the sky.', 'Level {count}. Officially, measurably, a bit further on.'],
    2: [
      'Level {count}. I’m not crying, this is weather. Clouds have weather.',
      'Level {count}. I’d throw confetti, but I’m mostly water vapour. Here, have some damp.',
      'Level {count}. The forecast: more of this, with sunny spells and a cloud who won’t stop talking about it.',
    ],
    3: [
      'Level {count}. I’ve informed the moon. The moon said “cool”. The moon has never said anything else. I think it’s going through something.',
      'Level {count}. In a parallel universe you’re level {count} at competitive whistling, I’m your coach, and we have never lost.',
    ],
  }),
  ...set('nimbus', 'day_done', {
    0: ['Day done.', 'Everything’s done today.'],
    1: ['Whole day done. The rest of the evening is officially yours.', 'That’s the day. I’ve folded it up and put it in a drawer.'],
    2: [
      'Day complete. I’ve booked us both a sunset. Front row. I’m also in it, slightly.',
      'Whole list done. I’m going to rain a tiny bit out of joy. Stand back. Further. Thank you.',
    ],
    3: [
      'Day done. The universe remains vast, cold and indifferent, but this one list, in this one corner of it, is finished. That’s more than the universe has managed.',
      'Everything ticked. Somewhere a version of you didn’t, and is watching through a crack in reality, furious. Don’t wave. It makes the crack bigger.',
    ],
  }),
  ...set('nimbus', 'combo', {
    0: ['Combo {count}.', '{count} clean blocks in a row.'],
    1: ['Combo ×{count}. A neat little streak of focus.', '{count} clean blocks running. I’ve started a tally on my underside.'],
    2: ['Combo ×{count}. I’ve put on sunglasses, which is the highest honour a cloud can confer.', 'Combo ×{count}. Too cool. I’ve literally condensed.'],
    3: [
      'Combo ×{count}. I’m wearing sunglasses indoors. I am always indoors and outdoors. I contain multitudes. Mostly humidity.',
      'Combo ×{count}. The fabric of reality has noticed. A small rip has appeared above a garden centre in Leeds. If this continues there will be forms.',
    ],
  }),
  ...set('nimbus', 'quiet_skill', {
    0: ['{skill}: {xp} XP this week.', '{skill} has been quiet this week.'],
    1: ['{skill} had a quiet week ({xp} XP). One block would wake it up.', '{skill} could use a little attention this week. It’s been sitting by the window.'],
    2: [
      '{skill} had a quiet week ({xp} XP). It’s not sulking. It’s waiting. It is sulking a bit.',
      '{skill} sent me a postcard: “Miss you. {xp} XP.” Bit dramatic. I’ve put it on the fridge I don’t have.',
    ],
    3: [
      '{skill} has been so quiet I checked it had a pulse. It does. Skills don’t have pulses. I’m worried about what I found.',
      '{skill}: {xp} XP. It has started writing poetry. Bleak poetry. One block and it’ll stop. Probably.',
    ],
  }),

  // ── WP9: the day that includes your life ─────────────────────────────────────────────────────
  // A commitment told to the app: honesty, rewarded.
  ...set('nimbus', 'commitment_added', {
    0: ['Added to your day.', 'On the day now.', 'Noted. The day works around it.'],
    1: [
      'Added. Telling me about it is the planning.',
      'On the day. Now I can count around it instead of pretending it isn’t there.',
      'Good. Real life, written down, is just a better plan.',
    ],
    2: [
      'Added. A plan that knows about dinner is a plan that survives dinner.',
      'Noted. Clouds have commitments too. Mine is mostly drifting towards Wales on Thursdays.',
      'Thank you for telling me. Most evenings ambush people. This one won’t.',
    ],
    3: [
      'Added. Pretending life doesn’t happen is how calendars end up in therapy.',
      'Noted. In another universe you didn’t mention it, and that version of you is doing arithmetic in a car park.',
    ],
  }),
  // What it cost the rest of the day: {time} is when study now ends, {minutes} what went.
  ...set('nimbus', 'commitment_cost', {
    0: ['Study now ends at {time}. {minutes} minutes are gone.', 'Study ends at {time} now: {minutes} minutes less.'],
    1: [
      'Study now ends at {time}. That’s {minutes} minutes gone, and I’ve done the sums so you don’t have to.',
      'The day gives up {minutes} minutes for it. Study now stops at {time}.',
    ],
    2: [
      'Done the arithmetic: study ends at {time}, {minutes} minutes are gone. Pick one below and we’re square.',
      '{minutes} minutes have left the building. Study now wraps up at {time}.',
    ],
    3: [
      'Study now ends at {time}. The {minutes} minutes didn’t vanish, they became a life. Pick what gives.',
      '{minutes} minutes traded for the real world at the usual rate. Study closes at {time}.',
    ],
  }),
  // The verdict ({minutes}: spare, for fits; short, for not possible).
  ...set('nimbus', 'feasibility_fits', {
    0: ['It fits.', 'Fits, with {minutes} minutes spare.'],
    1: ['It fits, with {minutes} minutes to spare.', 'Fits. Nothing to move.'],
    2: ['Fits, with {minutes} minutes spare. I checked twice. Once from slightly higher up.', 'It all fits. The day and the work have agreed to get along.'],
    3: [
      'It fits. A rare alignment. Astronomers have been notified. Astronomers did not care.',
      'Fits, {minutes} minutes spare. Somewhere a version of this day is impossible. Not this one.',
    ],
  }),
  ...set('nimbus', 'feasibility_tight', {
    0: ['It fits, with nothing spare.', 'Tight: no slack today.'],
    1: ['That holds, but with nothing spare. One interruption and the evening wins.', 'It fits exactly. No room for a long phone call.'],
    2: ['It holds, just. Leave nothing to chance, including the kettle.', 'It fits the way a sofa fits through a door: technically, and with a lot of breathing in.'],
    3: [
      'It fits with zero slack. One interruption and the evening wins, and the evening has been training for this.',
      'Tight. Physics says it fits. Physics has never met a Tuesday.',
    ],
  }),
  ...set('nimbus', 'feasibility_not_possible', {
    0: ['That’s {minutes} minutes more than the day holds.', 'It doesn’t fit today. Here is what to move.'],
    1: ['That’s {minutes} minutes more than the day has. Move these and it fits.', 'It doesn’t fit. Not a judgement, just arithmetic. Here’s the way out.'],
    2: [
      'The day is {minutes} minutes short. I’ve picked what moves to tomorrow. One tap.',
      'Doesn’t fit. Nobody fails a sum, the sum just is. Here’s what to move.',
    ],
    3: [
      'This day needs {minutes} more minutes than exist. I asked the universe for extra. It said no, rudely. Move these instead.',
      'Doesn’t fit. Time is the one thing even clouds can’t make more of. Tomorrow can take these.',
    ],
  }),
  // The learned numbers, with the weekly review's rule: a factor only from 20 timed tasks.
  ...set('nimbus', 'learned_known', {
    0: ['Planned at {factor}× your estimates, {minutes} min to start.', 'You need about {factor}× your estimates. Planned for.'],
    1: [
      'You usually need {factor}× your estimates and about {minutes} minutes to actually start. I’ve planned for that.',
      'Your tasks take {factor}× what you guess, and starting takes {minutes} minutes. It’s in the plan.',
    ],
    2: [
      'You usually need {factor}× your estimates and about {minutes} minutes to get going. Everyone does. It’s planned in.',
      'From your own timings: {factor}× the estimate, {minutes} minutes to settle. The day is built on that, not on hope.',
    ],
    3: [
      'You take {factor}× your estimates and {minutes} minutes to start. Sunlight takes eight minutes to get here and nobody hurries the sun.',
      'Measured: {factor}× your estimates, {minutes} minutes to start. I’ve stopped believing estimates. I believe the clock.',
    ],
  }),
  ...set('nimbus', 'learned_unknown', {
    0: ['{count} of 20 timed tasks so far. No factor yet.', 'Not enough timings yet to adjust your estimates.'],
    1: [
      'I’ve timed {count} of the 20 tasks I need before I adjust anything. Until then, your estimates stand.',
      'Not enough timed tasks yet ({count} of 20). I won’t guess a factor.',
    ],
    2: [
      '{count} timed tasks so far. At 20 I’ll know how long things really take you. Until then I’m not making it up.',
      'I don’t know your pace yet: {count} of 20 timed tasks. Guessing would be easy and wrong.',
    ],
    3: [
      'I have {count} of the 20 timed tasks I need. Any number I gave you now would be astrology.',
      '{count} of 20. Ask me before then and I’ll just describe a cloud.',
    ],
  }),
];

// ─────────────────────────────────────────────────────────────────────────────────────────────
// The Snitch: a petty official documenting your soul, one form at a time
// ─────────────────────────────────────────────────────────────────────────────────────────────

const snitch: LineDef[] = [
  ...set('snitch', 'watch', {
    0: ['Recording.', 'Session in progress.', 'Observing.', 'Logged.', 'Watching the session.', 'All quiet.', 'Session on record.', 'Monitoring.'],
    1: [
      'I am watching. Professionally.',
      'Subject appears to be working. Continuing surveillance.',
      'The paperwork for this block is in order. For now.',
      'Session recorded in triplicate.',
      'Camera on. Lens clean. Opinions withheld.',
      'Nothing to report. I will keep looking. I am, regrettably, always looking.',
      'All activity is being logged. Including the sigh. Especially the sigh.',
      'Your tab count has been noted. The number stays between us.',
    ],
    2: [
      'I have nothing to report and I find that deeply suspicious.',
      'This session has been classified. Clearance level: you, me, and a man called Graham, whom I have never met.',
      'Blink if you are focused. I will not blink. I have no eyelid budget. It was cut in the last review.',
      'I have filed a form confirming you are working. It required four stamps and a witness. The witness was a plant.',
      'Recording. For training purposes. Whose training, I am not at liberty to say.',
      'Surveillance status: thrilling. Nothing is happening. I have never felt so alive.',
      'For the record: the record is going well. I have read it twice. I am considering a third time. Recreationally.',
      'Department of Watching, desk four, still watching. Desks one to three were never filled. It has always been just me.',
    ],
    3: [
      'I’m not here to judge. I’m here to document. The judging happens later, at a tribunal, in a room you have never seen.',
      'I requested a second camera to watch the first camera. Denied. I am watching myself now. I have concerns. They are on file.',
      'I have prepared a slideshow of you working. It is one slide. It runs for nine hours. Attendance is mandatory.',
      'Somewhere there is a camera watching me. I have never seen it. I file reports on it anyway. Out of professional respect.',
      'My records go back further than you think. I have a file on the Big Bang. Loud, unpermitted, and nobody has ever been charged.',
      'This session is documented in such detail that a historian in four thousand years will know exactly how long you looked at that one word. I will be there. Cameras do not retire.',
    ],
  }),
  ...set('snitch', 'hot', {
    0: ['Suspicion high.', 'Several departures on file.'],
    1: ['Suspicion is elevated. I have opened a second notebook.', 'Several departures on file. The file is getting thick. I have ordered a thicker file.'],
    2: [
      'I am not angry. I am documenting. Those are different things, legally.',
      'Alert level: amber. I have put on a tiny amber hat. It does not suit me. Nothing does.',
      'I have started a documentary about this session. Working title: “Where Did They Go”. It is ninety minutes of a wall.',
    ],
    3: [
      'Headquarters has been notified. Headquarters is also me. We are concerned, as a team. The team has split into factions.',
      'The infractions have formed a queue. The queue has formed a union. The union demands that I stop filing them. I have filed the demand.',
    ],
  }),
  ...set('snitch', 'paused', {
    0: ['Paused.', 'Session paused.'],
    1: ['Paused. I am still here. Just resting my eye.', 'Pause noted. The clock is stopped. I am not.'],
    2: [
      'Paused. I will use this time to reorganise the evidence alphabetically. Then by colour. Then by how it makes me feel.',
      'Paused. I have put the kettle on. I cannot drink. It is for morale.',
    ],
    3: [
      'Pause filed under “P”. Also under “suspicious”. Also under “Paul”, by accident. Paul has been very confused.',
      'Paused. Outside this app, time continues and everything ages. In here, only the paperwork does. It is thriving.',
    ],
  }),
  ...set('snitch', 'break', {
    0: ['Break started.', 'Break time.'],
    1: ['Micro-break authorised. Three minutes. I am counting.', 'Break approved. Stand up. Stretch. It is in the regulations, under “legs”.'],
    2: [
      'Break granted. Please sign here. And here. Initial there. That was the break.',
      'Official break. The camera is looking at the wall out of politeness. The wall has a lot to say.',
    ],
    3: [
      'Break authorised by the Ministry of Breaks. I am the minister. I also run the canteen. The canteen is a drawing of a sandwich.',
      'Three-minute break. I will not watch you drink water. I will hear it. I will remember it. It will come up at the tribunal, in your favour.',
    ],
  }),
  ...set('snitch', 'trip', {
    0: ['Study trip logged.', 'Trip approved.'],
    1: ['Study trip approved. I have stamped the form. Then the desk, by accident.', 'Trip logged. Leaving now is not a departure. Leaving later is. Do not test me.'],
    2: [
      'Visa granted. Destination: knowledge. Duration: reasonable. Souvenirs: declared.',
      'Trip approved. Here is a small imaginary passport. Do not lose it. I have already logged it as lost, to save time.',
    ],
    3: [
      'You may leave the jurisdiction. Border control has been told. Border control is me in a hat. The hat is also in a hat.',
      'Trip approved. The internet is a vast place full of people being wrong. Find your fact and come back before you start agreeing with any of them.',
    ],
  }),
  ...set('snitch', 'drift', {
    0: ['Drift logged.', 'Departure recorded.', 'Noted.', 'Logged. Back to it.', 'Away time recorded.', 'Drift on file.', 'Recorded. Carry on.', 'Entry made.'],
    1: [
      'Infraction logged.',
      'You were gone. I was not.',
      'Departure without a permit. It has been filed.',
      'An honest confession. Filed with respect.',
      'I wrote it down. That is all I do. Writing things down.',
      'Absence documented. Welcome back to the record.',
      'Infraction logged in red ink. I only own red ink.',
      'Drift recorded. The ledger thanks you. The ledger does not usually thank anyone.',
    ],
    2: [
      'Infraction logged. Filed under “optimism”. That file is very thick.',
      'I counted the seconds you were away. I count everything. It isn’t a hobby, it’s a condition, and I’m not seeking help.',
      'The ledger never forgets. It is append-only. So am I. I have never deleted anything. I have a receipt from 1998.',
      'I have stamped your file. The stamp says “STAMPED”. It is a very literal stamp. I am a very literal camera.',
      'Departure noted. I have drawn a small face in the margin. The margin looks worried.',
      'This goes on your permanent record. Your permanent record is long and mostly gold stars. I resent every one of them.',
      'I logged the drift, then logged myself logging it. Due process. Then I logged that. This has been going on for some time.',
      'Confession received. I have nothing further. I have a lot further. I am saving it for the tribunal.',
    ],
    3: [
      'Infraction logged. The authorities have been alerted. The authorities are a sticky note on my lens. The sticky note has also been alerted.',
      'I have opened an investigation. Prime suspect: the phone. It has no alibi. It has never had an alibi. It was manufactured without one.',
      'Your absence has been reported to the International Bureau of Absences. They are also absent. They have been absent since 1974. I keep writing.',
      'I followed you with my eye as far as I could. I am a fixed camera. It was not far. I could hear you having fun. I logged the fun.',
      'Drift recorded in this universe and, as a precaution, in all adjacent ones. Several of you are now buried in paperwork. You are welcome.',
      'The drift is on file. The file is on a shelf. The shelf is in a building I am not allowed to describe. You will see it one day. At the tribunal.',
    ],
  }),
  ...set('snitch', 'receipt', {
    0: ['Receipt logged.', 'Learning noted.'],
    1: ['Receipt verified. Filed under “actually learned something”.', 'Evidence of learning received. Stamped. Filed. Admired, briefly.'],
    2: [
      'Receipt accepted. Checked under ultraviolet light. Authentic. Also, slightly sticky.',
      'Proof of brain received. I have photocopied it. Twice. The second copy is for my personal collection.',
    ],
    3: [
      'This receipt is so good I have framed it. The frame is also a receipt. It is receipts all the way down. I have stopped looking.',
      'Receipt verified by the Department of Knowing Things. Department head: me. Department budget: one paperclip. We are doing incredible work.',
    ],
  }),
  ...set('snitch', 'attention_yes', {
    0: ['Confirmed.', 'Noted. Carry on.'],
    1: ['Confirmation received. Carry on.', 'Answer logged. I will pretend I believed you the first time.'],
    2: [
      'Verified. The lie detector is a drawing of a lie detector, but it agrees.',
      'Logged. Upgraded to “probably working”. It is the highest rank I issue. I have never issued it to myself.',
    ],
    3: [
      'Thank you for your cooperation. It has been laminated and placed in a vault. The vault is a shoebox. The shoebox is guarded. By me.',
      'Confirmed. I have reported your focus to the tribunal. They have adjourned to discuss it. They have been adjourned since the Bronze Age. It is a thorough tribunal.',
    ],
  }),
  ...set('snitch', 'attention_no', {
    0: ['Thanks for saying.', 'Noted. Reset and go.'],
    1: ['An honest answer. I have upgraded your file from “fine” to “fine, honestly”.', 'Honesty logged. It improves your file.'],
    2: [
      'Truth received. The truth always gets a gold star in my system. I have very few gold stars. You are getting one.',
      'An honest answer. I am so unused to honesty that I have dropped my clipboard.',
    ],
    3: [
      'Noted. Here is a certificate of honesty. It is a sticky note. It says “honest”. It is legally binding in no countries.',
      'Honest answer logged. Across the multiverse, most versions of you just said “yes”. You are the honest one. I am promoting you to Witness.',
    ],
  }),
  ...set('snitch', 'block_start', {
    0: ['Recording started.', 'Session begins.'],
    1: ['Observation started. Everything is logged. In an append-only ledger.', 'Camera on. Timer on. Opinions on standby.'],
    2: ['I see you. I always see you. It is, regrettably, my whole personality.', 'Surveillance commencing. Please keep your hands where the work is.'],
    3: [
      'Session start recorded. I have also recorded myself recording it. Then I recorded that. I may need a bigger hard drive, or a hobby.',
      'Block started. I have dimmed the lights. I cannot dim lights. I have dimmed my opinion of them.',
    ],
  }),
  ...set('snitch', 'block_clean', {
    0: ['Clean block.', 'No drifts recorded.'],
    1: ['Block complete. I have nothing to report. I will report it anyway, at length.', 'Zero infractions. Suspicious, but acceptable.'],
    2: [
      'Clean block, no infractions. I’ve written “disappointing” in the margin because I had nothing to do.',
      'Zero departures. I shredded the empty form out of habit. I miss it already.',
    ],
    3: [
      'Clean block. I wrote a report anyway. It says “nothing happened” in a very official font. It is forty pages long.',
      'Not one drift. I am checking my own lens for faults. I have found several. None are relevant. I am filing them anyway.',
    ],
  }),
  ...set('snitch', 'block_drifted', {
    0: ['Block complete.', 'Done. Drifts recorded.'],
    1: ['Block complete. A few departures on file. Filed.', 'Done. The record shows effort and some detours.'],
    2: [
      'Block closed. The paperwork is longer than the block. That is normal. That is, in fact, the goal.',
      'Done. I have colour-coded the detours. They are all red. I only own red.',
    ],
    3: [
      'Block complete. The file now has chapters. Chapter three is my favourite. Chapter three is just me, alone, in the dark, writing chapter four.',
      'Finished. The drifts and the finishing are both on file. When the sun burns out, the file will remain. I laminated it.',
    ],
  }),
  ...set('snitch', 'preflight_skip', {
    0: ['Inspection skipped.', 'No pre-flight.'],
    1: ['Inspection skipped. Noted in your permanent file.', 'Pre-flight skipped. The clipboard has questions.'],
    2: [
      'No inspection. I have done one myself, of the room. The room passed. The chair is on a warning.',
      'Skipping checks. I have ticked the boxes for you. In pencil. Faintly. Deniably.',
    ],
    3: [
      'Inspection skipped. My clipboard has gone home early to think about it. It has a family. I did not know that.',
      'No pre-flight. Then I will fly this session on instruments alone. The instruments are me. I have never flown. I am a camera.',
    ],
  }),
  // Tap the Snitch.
  ...set('snitch', 'poke', {
    0: ['Please do not tap the camera.', 'Camera working normally.', 'Still recording.', 'Lens in use.', 'Please do not touch the lens.', 'All systems normal.', 'On duty.', 'Hello. Please continue.'],
    1: [
      'Do not poke the Snitch. I am not a button.',
      'Touch the lens again and it goes in the report as tampering.',
      'Tap noted. Tap filed.',
      'Your poke has been logged as a poke.',
      'Please do not adjust the surveillance.',
      'Fingerprints on the lens. I am filing a complaint with myself.',
      'I felt that. I did not enjoy it. Noted.',
      'Hands off the evidence.',
    ],
    2: [
      'Do not poke the Snitch. I am not a button. Technically I am. Do not.',
      'Poking the camera is a level-two infraction. I invented level two just now. Level one is breathing near it.',
      'I have opened a tap-related case file. It is already thick. Most of it is diagrams.',
      'Please stop. My lens has feelings. Mostly suspicion. Some of it is about you. Most of it is about birds.',
      'You poked me. I have zoomed in on your finger. It looks guilty. They always look guilty.',
      'Touching surveillance equipment requires a permit. I can see you do not have one. Nobody has one. I have never issued one.',
      'Every tap is logged. That one was very loud. I have given it a name. It is called Derek.',
      'Ow. I do not feel pain. I am logging some anyway, for the drama.',
    ],
    3: [
      'You have poked the camera. The camera now watches more. That is how it works. That is how all of it works.',
      'Tap received. Forwarded to the Department of Taps. They will not reply. They have never replied. I am beginning to think there is no department.',
      'Poke me again and I will rotate fifteen degrees. Menacingly. Then I will rotate back, because that is where the work is.',
      'This is an outrage against a filing system. I am writing to my representative. I am my representative. I have written back. I am furious with both of us.',
      'I have documented your finger in such detail that it now exists twice: once on your hand, once in my files. Only one of them is going to last.',
      'Every time you tap me, a version of me in another universe is tapped too. He is less patient. He is a camera in a bank. He has seen things.',
    ],
  }),
  // The week's quietest skill (the Path).
  ...set('snitch', 'roast', {
    0: ['{skill}: {xp} XP this week.', '{skill} is behind the others this week.'],
    1: ['{skill}: {xp} XP this week. The paperwork on this one is getting thin.', '{skill} has a very slim file this week. I can see through it.'],
    2: [
      '{skill}: {xp} XP this week. Its notes have filed a missing-persons report.',
      '{skill}: {xp} XP in seven days. I have put out an all-points bulletin. Nobody has called it in.',
    ],
    3: [
      '{skill}: {xp} XP. I hired a private investigator to find it. The investigator is me in a coat. I found it. It was in the coat.',
      '{skill} has gone so quiet I have started leaving it voicemails. It has not called back. I have left forty. They are getting personal.',
    ],
  }),
  ...set('snitch', 'roast', { 2: ['The exam date does not negotiate. I have tried on your behalf. It declined. It was very rude about it.'] }, { domain: 'exams' }),
  ...set('snitch', 'roast', { 2: ['No outreach logged this week. Customers cannot buy from someone they have never heard of. I have heard of you. I am not buying anything.'] }, { domain: 'business' }),
  ...set('snitch', 'roast', { 3: ['Your running shoes have applied for asylum. I approved it. They are in a safe house. They miss you.'] }, { domain: 'fitness' }),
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
