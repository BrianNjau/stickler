// The mascot lines: the comedy standard (as far as a test can hold it), coverage, and the no-repeat
// guarantee over a simulated half hour of ordinary use.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { FREQUENT, LIBRARY, NIMBUS_STANDS_IN, type Domain, type LineEvent, type Persona } from '../../src/content/lines.ts';
import { eligibleTier, lineKey, lineUuid, pickLine, poolOf, varsOf, WINDOW, type HistoryEntry } from '../../src/lib/lines/engine.ts';
import { librarySql } from '../../scripts/gen-lines-sql.ts';

// ── the comedy standard ──────────────────────────────────────────────────────────────────────

/** Cursing, and anything that lands on the user as a person. Word stems, matched case-insensitively. */
const BANNED = [
  // cursing (Family Guy's absurdity, without the cursing)
  'damn', 'hell', 'crap', 'shit', 'fuck', 'bitch', 'bastard', 'piss', 'bloody', 'wtf', 'arse', 'sucks', 'screw you',
  // judgement of the human
  'lazy', 'stupid', 'dumb', 'idiot', 'moron', 'hopeless', 'failure', 'loser', 'pathetic', 'useless', 'worthless', 'incompetent',
  'disappoint', 'shame', 'ashamed', 'embarrass', 'pitiful', 'quitter', 'slacker', 'weak', 'ugly', 'fat', 'cry for help', 'give up',
  'you never', 'you always', 'your fault', 'excuse',
  // violence beyond cartoon
  'kill', 'die', 'dead', 'murder', 'hate', 'assault',
];
/** The word itself or a plain inflection of it (hell ≠ hello; disappoint → disappointed). */
const word = (w: string) => new RegExp(`\\b${w}(s|es|d|ed|ing|ment|ly|ness)?\\b`, 'i');
const ass = /\bass\b/i;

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
  test('no banned language anywhere: no cursing, nothing that lands on the user as a person', () => {
    const hits = LIBRARY.flatMap((l) => [...BANNED.filter((w) => word(w).test(l.body)), ...(ass.test(l.body) ? ['ass'] : [])].map((w) => `${w}: ${l.persona}.${l.event}: ${l.body}`));
    assert.deepEqual(hits, []);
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
    const bad = LIBRARY.flatMap((l) => varsOf(l.body).filter((v) => !['skill', 'xp', 'count', 'name'].includes(v)).map((v) => `{${v}} in ${l.body}`));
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
      const vars = { skill: 'Cloud', xp: 40, count: 3, name: 'Sam' };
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
  test('supabase/migrations/15_mascot_lines.sql is exactly what the data file generates', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/15_mascot_lines.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(sql, librarySql(), 'run: node --experimental-strip-types scripts/gen-lines-sql.ts');
  });
});
