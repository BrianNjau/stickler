// WP7: the mascots' voice, on the device. Lines come from the library (src/content/lines.ts), picked
// by the engine (./engine.ts) against this user's history, which is kept on the device (picks are
// instant and work offline in a session) and recorded in line_history (so a line cooled down on one
// device is cooled down on every device). snitch_intensity = 0 turns every Snitch line into the
// Nimbus line for the same moment: the Snitch never speaks, anywhere.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';

import { LIBRARY, NIMBUS_STANDS_IN, type Domain, type LineEvent, type Persona } from '../../content/lines';
import { getAccount } from '../account';
import { getAuth } from '../auth';
import { kv } from '../kv';
import { supabase } from '../supabase';
import { lineKey, lineUuid, pickLine, type HistoryEntry, type Vars } from './engine';

export type { LineEvent, Persona } from '../../content/lines';

const historyKey = (uid: string) => `stickler.lines.${uid}`;
const keyById = new Map(LIBRARY.map((l) => [lineUuid(lineKey(l)), lineKey(l)]));

let domain: Domain | null = null;

/** The active goal's domain: specific lines are preferred for it. Set by useMascotContext. */
export const setLineDomain = (d: Domain | null) => {
  domain = d;
};

/** Who actually speaks: the Snitch, unless the user has switched it off. */
export function speaker(persona: Persona, event: LineEvent): { persona: Persona; event: LineEvent } {
  const off = (getAccount()?.settings.snitch_intensity ?? 2) === 0;
  return persona === 'snitch' && off ? { persona: 'nimbus', event: NIMBUS_STANDS_IN[event] ?? event } : { persona, event };
}

/**
 * Say something now: a fresh pick, recorded. Null when there is nothing eligible (e.g. a {skill}
 * line with no skill). The returned persona is who said it (Nimbus when the Snitch is off).
 */
export function say(persona: Persona, event: LineEvent, vars?: Vars): { persona: Persona; text: string } | null {
  const uid = getAuth().user?.id ?? 'anon';
  const who = speaker(persona, event);
  const settings = getAccount()?.settings;
  const history = kv.getJSON<HistoryEntry[]>(historyKey(uid)) ?? [];
  const r = pickLine(LIBRARY, history, who.persona, who.event, {
    domain,
    humourLevel: settings?.humour_level ?? 2,
    vars: { name: getAccount()?.profile.display_name ?? undefined, ...vars },
    now: Date.now(),
  });
  if (!r.pick) return null;
  kv.setJSON(historyKey(uid), r.history);
  // line_history: fire and forget. The device copy already holds the pick; this only carries it to
  // the user's other devices.
  if (supabase && uid !== 'anon') {
    void supabase
      .from('line_history')
      .insert({ user_id: uid, line_id: lineUuid(r.pick.key) })
      .then(
        () => {},
        () => {},
      );
  }
  return { persona: who.persona, text: r.pick.text };
}

// One pick per moment: re-renders must not re-roll the line.
const memo = new Map<string, { persona: Persona; text: string } | null>();
const memoListeners = new Set<() => void>();
const subscribeMemo = (l: () => void) => {
  memoListeners.add(l);
  return () => memoListeners.delete(l);
};

/**
 * The line for a moment that lasts (a session slot, a result screen, a mood). `slot` names the moment:
 * the same slot keeps its line; a new slot picks again. The pick (which records history) happens in
 * an effect, never during render.
 */
export function useLine(persona: Persona, event: LineEvent, slot: string, vars?: Vars): { persona: Persona; text: string } | null {
  const uid = getAuth().user?.id ?? 'anon';
  const off = (getAccount()?.settings.snitch_intensity ?? 2) === 0;
  const id = `${uid}|${off ? 'off' : 'on'}|${persona}|${event}|${slot}`;
  const varsKey = JSON.stringify(vars ?? {});
  const line = useSyncExternalStore(
    subscribeMemo,
    () => memo.get(id) ?? null,
    () => memo.get(id) ?? null,
  );
  useEffect(() => {
    if (memo.has(id)) return;
    memo.set(id, say(persona, event, JSON.parse(varsKey) as Vars));
    if (memo.size > 200) memo.delete(memo.keys().next().value!);
    memoListeners.forEach((l) => l());
  }, [id, persona, event, varsKey]);
  return line;
}

/** The active goal's domain and the current combo, for picking and for Nimbus's sunglasses. */
export function useMascotContext(uid: string | null) {
  const q = useQuery({
    queryKey: ['mascot', uid ?? 'none'],
    enabled: !!uid && !!supabase,
    queryFn: async () => {
      const [plan, stats] = await Promise.all([
        supabase!.from('plans').select('goals(domain)').eq('user_id', uid!).eq('is_active', true).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase!.from('user_stats').select('combo').eq('user_id', uid!).maybeSingle(),
      ]);
      const d = (plan.data as { goals?: { domain?: string } | null } | null)?.goals?.domain ?? null;
      return { domain: d && d !== 'other' ? (d as Domain) : null, combo: stats.data?.combo ?? 0 };
    },
  });
  useEffect(() => setLineDomain(q.data?.domain ?? null), [q.data?.domain]);
  return q.data ?? { domain: null, combo: 0 };
}

/**
 * Seed the device's history from line_history (the last 300 picks), so cooldowns follow the user
 * across devices. Mounted once, at the root.
 */
export function useLineHistorySync(uid: string | null) {
  useEffect(() => {
    if (!uid || !supabase) return;
    void supabase
      .from('line_history')
      .select('line_id, shown_at')
      .eq('user_id', uid)
      .order('shown_at', { ascending: false })
      .limit(300)
      .then(({ data }) => {
        if (!data?.length) return;
        const local = kv.getJSON<HistoryEntry[]>(historyKey(uid)) ?? [];
        const known = new Set(local.map((h) => `${h.k}@${h.t}`));
        const remote: HistoryEntry[] = data.flatMap((r) => {
          const k = keyById.get(r.line_id);
          if (!k) return [];
          const t = Date.parse(r.shown_at);
          const [p, e] = k.split('.');
          return known.has(`${k}@${t}`) ? [] : [{ k, e: `${p}.${e}`, t }];
        });
        if (remote.length) kv.setJSON(historyKey(uid), [...local, ...remote].sort((a, b) => a.t - b.t).slice(-600));
      });
  }, [uid]);
}

/** Root helper: the history sync and the domain, for the signed-in user. Renders nothing. */
export function LineKeeper({ uid }: { uid: string | null }) {
  useLineHistorySync(uid);
  useMascotContext(uid);
  return null;
}
