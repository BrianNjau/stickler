// The mascot lines: the comedy standard (as far as a test can hold it), coverage, and the no-repeat
// guarantee over a simulated half hour of ordinary use.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { FREQUENT, LIBRARY, NIMBUS_STANDS_IN, type Domain, type LineEvent, type Persona } from '../../src/content/lines.ts';
import { eligibleTier, lineKey, lineUuid, pickLine, poolOf, varsOf, WINDOW, type HistoryEntry } from '../../src/lib/lines/engine.ts';
import { LINES_MIGRATION, librarySql } from '../../scripts/gen-lines-sql.ts';

// ── the comedy standard ──────────────────────────────────────────────────────────────────────

// One protected target: the user's worth. A line may be as dark, bleak, nihilistic or unhinged as it
// likes about the universe, the task, the app, Nimbus or the Snitch (death, the void and heat death
// included). It may never call the user lazy, stupid, hopeless, pathetic or a failure, never shame
// them, never wish them harm, and never curse.

/** The word itself or a plain inflection of it (hell ≠ hello; disappoint → disappointing). */
const word = (w: string) => new RegExp(`\\b${w}(s|es|d|ed|ing|ment|ly|ness)?\\b`, 'i');

/** Cursing: banned anywhere (Family Guy's absurdity, without the cursing). */
const CURSING = ['damn', 'hell', 'crap', 'shit', 'fuck', 'bitch', 'bastard', 'piss', 'bloody', 'wtf', 'arse', 'ass', 'sucks', 'screw you', 'bollocks', 'bugger'];

/** Words that judge a person: banned in any sentence that addresses the user. Aimed elsewhere, they're fair game. */
const JUDGEMENT = [
  'lazy', 'laziness', 'stupid', 'stupidity', 'dumb', 'idiot', 'moron', 'hopeless', 'failure', 'loser', 'pathetic', 'useless', 'worthless',
  'incompetent', 'disappoint', 'disappointing', 'shame', 'ashamed', 'shameful', 'embarrass', 'embarrassing', 'pitiful', 'quitter',
  'slacker', 'weak', 'ugly', 'fat', 'lame', 'no good', 'not good enough', 'waste of space', 'a mess', 'a joke',
];
const ADDRESSES_USER = /\b(you|your|yours|yourself|ya)\b/i;

/** Shaming, wherever it appears. */
const SHAMING = /\bshame on\b|\byou never\b|\byou always\b|\byour fault\b|\bno excuses?\b|\bwhat(’|')?s wrong with you\b|\bwhat is wrong with you\b|\btry harder\b|\bdo better\b|\bget it together\b|\bpull yourself together\b|\bgrow up\b/i;

/** Harm aimed at the user: never, not even as a joke. */
const HARM = /\b(kill|hurt|harm)\s+(you|yourself)\b|\bsuicid|\bself[- ]harm|\byou(’|')?ll die\b|\byou (will|should|deserve to|ought to) die\b|\b(i|everyone|we) hates? you\b/i;

const sentences = (body: string) => body.split(/(?<=[.?…])\s+|;\s+|:\s+/);

/** Why a line breaks the one protected target (empty when it doesn't). */
function attacks(body: string): string[] {
  const out = CURSING.filter((w) => word(w).test(body)).map((w) => `curses (${w})`);
  for (const s of sentences(body)) {
    if (ADDRESSES_USER.test(s)) out.push(...JUDGEMENT.filter((w) => word(w).test(s)).map((w) => `judges the user (${w})`));
  }
  if (SHAMING.test(body)) out.push('shames the user');
  if (HARM.test(body)) out.push('wishes the user harm');
  return out;
}

/** Motivational stationery. If it could be printed on a mug, it isn't a line. */
const MUG =
  /\byou(’|')?ve got this\b|\byou got this\b|\bkeep (going|it up|pushing)\b|\byou can do it\b|\bbelieve in\b|\bone step at a time\b|\bsmall steps\b|\bevery step counts\b|\bproud of you\b|\b(never|don(’|')?t) give up\b|\byou(’|')?re doing (great|amazing)\b|\byou rock\b|\bcrush(ed)? it\b|\bnailed it\b|\bstay positive\b|\bdream big\b|\byou(’|')?re amazing\b|\bsuperstar\b|\brock ?star\b|\bhustle\b|\bgrind\b|\bmake it happen\b|\bthe sky(’|')?s the limit\b|\bprogress,? not perfection\b|\bgood vibes\b|\byou deserve it\b|\byou(’|')?ve earned it\b|\bunstoppable\b/i;

/** Words that only make sense for one kind of goal: a universal line using one must be tagged. */
const DOMAIN_WORDS: Record<Domain, RegExp> = {
  software: /\b(code|coding|coder|bugs?|debug|deploy|compile|sql|api|server|git|commit|repo|refactor|syntax|semicolon|programmer|query|kubernetes|terraform|yaml|docker|javascript|python|stack overflow|merge conflict|pull request)\b/i,
  exams: /\b(exams?|syllabus|revision|flashcards?|past papers?|mock exams?|invigilat\w*|gpa|marking scheme)\b/i,
  business: /\b(customers?|clients?|revenue|invoices?|mrr|sales|pitch deck|investors?|startups?|profit|pricing|outreach|spreadsheet)\b/i,
  fitness: /\b(race|marathon|gym|workout|reps|running shoes|personal best|5k|10k|training plan|squats?|sports science)\b/i,
  creative: /\b(manuscript|canvas|novel|painting|sketchbook|guitar|masterpiece|blank page)\b/i,
  academic: /\b(thesis|dissertation|citations?|lectures?|professor|journal article|research)\b/i,
  career: /\b(interview|cv|résumé|recruiter|job offer|promotion)\b/i,
  admin: /\b(tax return|paperwork backlog|inbox zero)\b/i,
};

describe('the comedy standard', () => {
  test('the one protected target: no line curses, judges, shames or wishes harm on the user', () => {
    const hits = LIBRARY.flatMap((l) => attacks(l.body).map((why) => `${why}: ${l.persona}.${l.event}: ${l.body}`));
    assert.deepEqual(hits, []);
  });

  test('the rule is narrow: it still catches attacks on the user, and lets bleak jokes about anything else through', () => {
    const caught = [
      'You’re so lazy.',
      'Your work is pathetic.',
      'Honestly, you are a failure at this.',
      'Another drift. Shame on you.',
      'You never finish anything.',
      'Ticked. You disappoint me less than usual.',
      'Logged. What’s wrong with you.',
      'Nobody would miss you. Kill yourself.',
      'This is a load of crap.',
    ];
    assert.deepEqual(caught.filter((b) => attacks(b).length === 0), [], 'every attack on the user is caught');
    const allowed = [
      'Clean block, no infractions. I’ve written “disappointing” in the margin because I had nothing to do.',
      'In five billion years the sun will die and take this list with it.',
      'Clouds don’t die. We just turn into rain and become someone else’s problem.',
      'I am a pathetic little camera and I have made my peace with it.',
      'The universe is cold, meaningless and expanding. Anyway. Next task.',
      'The void had a to-do list. It was empty. It seemed fine about it.',
      'Nobody has ever been charged for the Big Bang. It was loud and unpermitted.',
    ];
    assert.deepEqual(allowed.filter((b) => attacks(b).length > 0), [], 'bleak humour aimed elsewhere is allowed');
  });

  test('no exclamation marks, at any tier: deadpan delivery', () => {
    assert.deepEqual(LIBRARY.filter((l) => l.body.includes('!')).map((l) => l.body), []);
  });

  test('nothing from motivational stationery', () => {
    assert.deepEqual(LIBRARY.filter((l) => MUG.test(l.body)).map((l) => `${l.persona}.${l.event}: ${l.body}`), []);
  });

  test('no domain-specific line is left untagged (universal lines read right for any goal)', () => {
    const untagged = LIBRARY.filter((l) => !l.domain).flatMap((l) =>
      (Object.entries(DOMAIN_WORDS) as [Domain, RegExp][]).filter(([, rx]) => rx.test(l.body)).map(([d]) => `${d}: ${l.persona}.${l.event}: ${l.body}`),
    );
    assert.deepEqual(untagged, []);
  });

  test('Nimbus never mentions the Snitch (Nimbus speaks when the Snitch is off)', () => {
    assert.deepEqual(LIBRARY.filter((l) => l.persona === 'nimbus' && /snitch|camera|surveillance/i.test(l.body)).map((l) => l.body), []);
  });

  test('Plain lines are short and plain: no jokes, no exclamation, no question', () => {
    const long = LIBRARY.filter((l) => l.tier === 0 && (l.body.length > 70 || /[!?]/.test(l.body))).map((l) => l.body);
    assert.deepEqual(long, []);
  });

  test('only the supported template variables, and no line is said twice', () => {
    const bad = LIBRARY.flatMap((l) => varsOf(l.body).filter((v) => !['skill', 'xp', 'count', 'name', 'time', 'minutes', 'factor'].includes(v)).map((v) => `{${v}} in ${l.body}`));
    assert.deepEqual(bad, []);
    const bodies = LIBRARY.map((l) => `${l.persona}|${l.body}`);
    assert.equal(new Set(bodies).size, bodies.length, 'a line appears twice');
    const keys = LIBRARY.map(lineKey);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(new Set(keys.map(lineUuid)).size, keys.length, 'ids are unique');
  });
});

describe('coverage', () => {
  test('every frequent persona-and-event pair has at least eight lines at every humour level', () => {
    for (const [p, e] of FREQUENT) {
      for (const level of [0, 1, 2, 3]) {
        const n = poolOf(LIBRARY, p, e, { humourLevel: level, domain: null }).length;
        assert.ok(n >= 8, `${p}.${e} at humour ${level}: ${n} lines`);
      }
    }
  });

  test('every event either persona uses has lines at every humour level', () => {
    const pairs = [...new Set(LIBRARY.map((l) => `${l.persona}.${l.event}`))];
    for (const pe of pairs) {
      const [p, e] = pe.split('.') as [Persona, LineEvent];
      const vars = { skill: 'Cloud', xp: 40, count: 3, name: 'Sam', time: '18:20', minutes: 40, factor: 1.4 };
      for (const level of [0, 1, 2, 3]) assert.ok(poolOf(LIBRARY, p, e, { humourLevel: level, domain: null, vars }).length >= 2, `${pe} at humour ${level}`);
    }
  });

  test('with the Snitch switched off, Nimbus can say everything the Snitch would have', () => {
    const snitchEvents = [...new Set(LIBRARY.filter((l) => l.persona === 'snitch').map((l) => l.event))];
    for (const e of snitchEvents) {
      const stand = NIMBUS_STANDS_IN[e] ?? e;
      assert.ok(LIBRARY.some((l) => l.persona === 'nimbus' && l.event === stand), `nimbus has nothing for ${e} (→ ${stand})`);
    }
  });

  test('humour tiers: Plain hears only Plain; 1–3 hear their own tier and below, never Plain', () => {
    assert.deepEqual([0, 1, 2, 3].map((t) => eligibleTier(t as 0, 0)), [true, false, false, false]);
    assert.deepEqual([0, 1, 2, 3].map((t) => eligibleTier(t as 0, 2)), [false, true, true, false]);
    assert.deepEqual([0, 1, 2, 3].map((t) => eligibleTier(t as 0, 3)), [false, true, true, true]);
  });
});

// ── the engine ───────────────────────────────────────────────────────────────────────────────

const MIN = 60_000;
const T0 = Date.parse('2026-12-02T08:00:00Z');
/** A seeded random, so a failure is reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32);
}

type Ev = [number, Persona, LineEvent];
/**
 * Thirty minutes of ordinary use: open Today, tap Nimbus a few times, start a block, the session's
 * line every five minutes, two drifts confessed, an attention check, four tasks ticked in the
 * session, a break, poking the Snitch, back to Today, more ticks and taps.
 */
function halfHour(): Ev[] {
  const ev: Ev[] = [
    [0, 'nimbus', 'idle'],
    [0.5, 'nimbus', 'joke'],
    [0.7, 'nimbus', 'joke'],
    [1, 'nimbus', 'joke'],
    [1.5, 'snitch', 'block_start'],
    [2, 'snitch', 'poke'],
    [2.2, 'snitch', 'poke'],
    [2.4, 'snitch', 'poke'],
  ];
  for (let m = 2; m <= 27; m += 5) ev.push([m, 'snitch', 'watch']);
  ev.push(
    [6, 'snitch', 'drift'],
    [7, 'nimbus', 'task_done'],
    [9, 'snitch', 'attention_yes'],
    [11, 'nimbus', 'task_done'],
    [13, 'snitch', 'drift'],
    [14, 'snitch', 'hot'],
    [16, 'nimbus', 'task_done'],
    [19, 'nimbus', 'boss_done'],
    [21, 'snitch', 'break'],
    [22, 'snitch', 'poke'],
    [23, 'snitch', 'poke'],
    [24, 'nimbus', 'task_done'],
    [26, 'snitch', 'block_clean'],
    [27, 'nimbus', 'idle'],
    [27.5, 'nimbus', 'joke'],
    [28, 'nimbus', 'task_done'],
    [28.5, 'nimbus', 'task_done'],
    [29, 'nimbus', 'joke'],
    [29.5, 'nimbus', 'joke'],
    [29.8, 'nimbus', 'idle'],
  );
  return ev.sort((a, b) => a[0] - b[0]);
}

function run(events: Ev[], o: { humourLevel: number; domain: Domain | null; snitchOn: boolean; seed: number }) {
  let history: HistoryEntry[] = [];
  const said: { e: string; key: string; at: number }[] = [];
  const rand = rng(o.seed);
  for (const [m, p0, e0] of events) {
    // With the Snitch switched off there is no Snitch on screen to poke.
    if (!o.snitchOn && p0 === 'snitch' && e0 === 'poke') continue;
    const [p, e] = !o.snitchOn && p0 === 'snitch' ? (['nimbus', NIMBUS_STANDS_IN[e0] ?? e0] as const) : ([p0, e0] as const);
    const r = pickLine(LIBRARY, history, p, e, { humourLevel: o.humourLevel, domain: o.domain, now: T0 + m * MIN, rand, vars: { count: 3, skill: 'Cloud', xp: 40 } });
    history = r.history;
    assert.ok(r.pick, `nothing to say for ${p}.${e}`);
    said.push({ e: `${p}.${e}`, key: r.pick.key, at: m });
  }
  return said;
}

const repeats = (said: { e: string; key: string }[]) => {
  const seen = new Map<string, Set<string>>();
  const out: string[] = [];
  for (const s of said) {
    const set = seen.get(s.e) ?? new Set();
    if (set.has(s.key)) out.push(`${s.e}: ${s.key}`);
    set.add(s.key);
    seen.set(s.e, set);
  }
  return out;
};

describe('the line engine', () => {
  test('thirty minutes of ordinary use: zero repeats, at every humour level, every domain, Snitch on and off', () => {
    let runs = 0;
    for (const humourLevel of [0, 1, 2, 3])
      for (const domain of [null, 'exams', 'business', 'fitness', 'software', 'creative', 'academic'] as const)
        for (const snitchOn of [true, false])
          for (const seed of [1, 2, 3, 4, 5]) {
            const said = run(halfHour(), { humourLevel, domain, snitchOn, seed });
            assert.deepEqual(repeats(said), [], `humour ${humourLevel}, ${domain ?? 'no domain'}, Snitch ${snitchOn ? 'on' : 'off'}, seed ${seed}`);
            runs++;
          }
    assert.equal(runs, 4 * 7 * 2 * 5);
  });

  test('a long day: no line repeats within twenty picks of its event (or the whole pool, if that is smaller)', () => {
    for (const [p, e] of FREQUENT) {
      for (const level of [1, 2, 3]) {
        const pool = poolOf(LIBRARY, p, e, { humourLevel: level, domain: null }).length;
        const window = Math.min(WINDOW, pool);
        let history: HistoryEntry[] = [];
        const keys: string[] = [];
        const rand = rng(level * 31);
        for (let i = 0; i < 60; i++) {
          const r = pickLine(LIBRARY, history, p, e, { humourLevel: level, now: T0 + i * 1000, rand });
          history = r.history;
          keys.push(r.pick!.key);
        }
        for (let i = 0; i < keys.length; i++) {
          const prev = keys.slice(Math.max(0, i - window + 1), i);
          assert.ok(!prev.includes(keys[i]!), `${p}.${e} at humour ${level}: repeated within ${window} picks (pool ${pool})`);
        }
      }
    }
  });

  test('specific lines before universal ones', () => {
    const r = pickLine(LIBRARY, [], 'nimbus', 'joke', { humourLevel: 3, domain: 'exams', now: T0, rand: rng(9) });
    assert.equal(r.pick?.line.domain, 'exams');
    const other = pickLine(LIBRARY, [], 'nimbus', 'joke', { humourLevel: 3, domain: 'fitness', now: T0, rand: rng(9) });
    assert.notEqual(other.pick?.line.domain, 'exams', 'another domain’s lines are never offered');
  });

  test('template variables are filled, and a line missing its variable is never picked', () => {
    const r = pickLine(LIBRARY, [], 'snitch', 'roast', { humourLevel: 2, now: T0, rand: rng(3), vars: { skill: 'Statistics', xp: 15 } });
    assert.match(r.pick!.text, /Statistics/);
    assert.doesNotMatch(r.pick!.text, /\{/);
    const none = pickLine(LIBRARY, [], 'snitch', 'roast', { humourLevel: 2, now: T0, rand: rng(3) });
    assert.equal(none.pick, null, 'no {skill}: nothing to roast');
  });

  test('the dial is not decoration: from level 2 up, most fresh picks come from the user’s own tier', () => {
    for (const [p, e] of FREQUENT) {
      for (const level of [2, 3]) {
        const rand = rng(level * 7);
        let own = 0;
        for (let i = 0; i < 400; i++) own += pickLine(LIBRARY, [], p, e, { humourLevel: level, now: T0, rand }).pick!.line.tier === level ? 1 : 0;
        assert.ok(own / 400 > 0.5, `${p}.${e} at humour ${level}: only ${Math.round((own / 400) * 100)}% from tier ${level}`);
      }
    }
  });

  test('Plain at humour 0: every pick is a short plain line', () => {
    let h: HistoryEntry[] = [];
    for (let i = 0; i < 20; i++) {
      const r = pickLine(LIBRARY, h, 'nimbus', 'joke', { humourLevel: 0, now: T0 + i, rand: rng(i) });
      h = r.history;
      assert.equal(r.pick!.line.tier, 0);
    }
  });
});

describe('the library and the database stay in step', () => {
  test(`supabase/migrations/${LINES_MIGRATION} is exactly what the data file generates`, () => {
    const sql = readFileSync(new URL(`../../supabase/migrations/${LINES_MIGRATION}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(sql, librarySql(), 'run: node --experimental-strip-types scripts/gen-lines-sql.ts');
  });
});
