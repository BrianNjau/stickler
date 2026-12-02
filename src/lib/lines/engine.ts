// The line engine. Pure: the library and the history come in, a pick and the new history go out
// (unit-tested under Node, including a simulated half hour of use).
//
// pickLine(persona, event, { domain, humourLevel, vars }):
//   1. the lines for this persona and event, at the user's humour tier, whose template variables are
//      all supplied;
//   2. minus any line inside its cooldown: among the last 20 picks for this event, or shown within its
//      own cooldown minutes (line_history);
//   3. lines for the user's own domain first; universal lines when none of those is free;
//   4. a weighted random pick, recorded in the history. From level 2 up, lines at the user's own tier
//      weigh OWN_TIER_LEAN times more, so level 3 sounds unhinged, not occasionally unhinged.
// When every line is cooling down (a small pool, a long day), the least recently shown one is used,
// so a line never repeats sooner than the pool allows and the engine never goes quiet.
import type { Domain, LineDef, LineEvent, Persona, Tier } from '../../content/lines';

export type VarName = 'skill' | 'xp' | 'count' | 'name' | 'time' | 'minutes' | 'factor';
export type Vars = Partial<Record<VarName, string | number>>;

export interface HistoryEntry {
  /** Line key. */
  k: string;
  /** persona.event */
  e: string;
  /** When (epoch ms). */
  t: number;
}

export interface PickOptions {
  domain?: Domain | null;
  /** user_settings.humour_level, 0–3. */
  humourLevel: number;
  vars?: Vars;
  now: number;
  rand?: () => number;
}

export interface Picked {
  key: string;
  line: LineDef;
  /** The body with its variables filled in. */
  text: string;
}

/**
 * Where the Snitch has no jurisdiction: a commitment (cooking, going home, an errand, the gym) and
 * whether the day fits around it. He has no lines for these, the engine never picks one for him,
 * and none of his machinery (suspicion, the REC bar, infractions) runs on a commitment: no session
 * can start on one (fn_start_session refuses). tests/unit/snitchJurisdiction.test.ts holds all of it.
 */
export const SNITCH_HAS_NO_SAY: readonly LineEvent[] = [
  'commitment_added',
  'commitment_cost',
  'feasibility_fits',
  'feasibility_tight',
  'feasibility_not_possible',
  'learned_known',
  'learned_unknown',
];

/** A line may not repeat within this many picks of the same event (when the pool is big enough). */
export const WINDOW = 20;
export const DEFAULT_COOLDOWN_MINUTES = 120;
/** From level 2 up, a line at the user's own tier is this many times likelier than a milder one. */
export const OWN_TIER_LEAN = 4;
const HISTORY_CAP = 600;

/** Level 0 hears only Plain lines; levels 1–3 hear every tier from 1 up to their own. */
export const eligibleTier = (tier: Tier, level: number): boolean => (level <= 0 ? tier === 0 : tier >= 1 && tier <= Math.min(3, level));

function fnv(s: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
const hex = (n: number) => n.toString(16).padStart(8, '0');

/** Stable while the line's words don't change: persona.event.domain.hash. */
export const lineKey = (l: Pick<LineDef, 'persona' | 'event' | 'domain' | 'body'>): string => `${l.persona}.${l.event}.${l.domain ?? 'all'}.${hex(fnv(l.body, 0x811c9dc5))}`;

/** The line's character_lines id, derived from its key (the same on the device and in the migration). */
export function lineUuid(key: string): string {
  const h = [fnv(key, 0x811c9dc5), fnv(key, 0x050c5d1f), fnv(key, 0x1b873593), fnv(key, 0xcc9e2d51)].map(hex).join('');
  // RFC 4122 shape (version 4 bits, variant 10xx), so Postgres and every client accept it.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const VAR = /\{(\w+)\}/g;
export const varsOf = (body: string): string[] => [...body.matchAll(VAR)].map((m) => m[1]!);
export const fill = (body: string, vars: Vars = {}): string => body.replace(VAR, (_, v: string) => String(vars[v as VarName] ?? ''));

const hasVars = (l: LineDef, vars: Vars) => varsOf(l.body).every((v) => vars[v as VarName] !== undefined && vars[v as VarName] !== '');

/** The lines that could be said, before cooldowns. */
export function poolOf(library: readonly LineDef[], persona: Persona, event: LineEvent, o: Pick<PickOptions, 'domain' | 'humourLevel' | 'vars'>): LineDef[] {
  return library.filter(
    (l) => l.persona === persona && l.event === event && eligibleTier(l.tier, o.humourLevel) && (!l.domain || l.domain === o.domain) && hasVars(l, o.vars ?? {}),
  );
}

/** A line's chance among the free ones: its own weight, leaning towards the user's own tier from level 2 up. */
export const weightOf = (l: LineDef, level: number): number => Math.max(0, l.weight ?? 1) * (level >= 2 && l.tier === Math.min(3, level) ? OWN_TIER_LEAN : 1);

function weighted<T extends { line: LineDef }>(items: readonly T[], level: number, rand: () => number): T {
  const total = items.reduce((s, x) => s + weightOf(x.line, level), 0);
  let r = rand() * total;
  for (const x of items) {
    r -= weightOf(x.line, level);
    if (r < 0) return x;
  }
  return items[items.length - 1]!;
}

export function pickLine(
  library: readonly LineDef[],
  history: readonly HistoryEntry[],
  persona: Persona,
  event: LineEvent,
  o: PickOptions,
): { pick: Picked | null; history: HistoryEntry[] } {
  // A commitment is outside the Snitch's jurisdiction: whatever the library holds, he says nothing.
  if (persona === 'snitch' && SNITCH_HAS_NO_SAY.includes(event)) return { pick: null, history: [...history] };
  const pool = poolOf(library, persona, event, o).map((line) => ({ line, key: lineKey(line) }));
  if (pool.length === 0) return { pick: null, history: [...history] };

  const e = `${persona}.${event}`;
  const recent = new Set(history.filter((h) => h.e === e).slice(-WINDOW).map((h) => h.k));
  const lastShown = new Map<string, number>();
  for (const h of history) lastShown.set(h.k, h.t);
  const cool = (x: { line: LineDef; key: string }) => {
    const at = lastShown.get(x.key);
    return recent.has(x.key) || (at !== undefined && o.now - at < (x.line.cooldownMinutes ?? DEFAULT_COOLDOWN_MINUTES) * 60_000);
  };

  const free = pool.filter((x) => !cool(x));
  const own = free.filter((x) => x.line.domain && x.line.domain === o.domain);
  const choice =
    own.length > 0
      ? weighted(own, o.humourLevel, o.rand ?? Math.random)
      : free.length > 0
        ? weighted(free, o.humourLevel, o.rand ?? Math.random)
        : // Everything is cooling down: the one shown longest ago.
          [...pool].sort((a, b) => (lastShown.get(a.key) ?? -Infinity) - (lastShown.get(b.key) ?? -Infinity))[0]!;

  const next = [...history, { k: choice.key, e, t: o.now }].slice(-HISTORY_CAP);
  return { pick: { key: choice.key, line: choice.line, text: fill(choice.line.body, o.vars) }, history: next };
}
