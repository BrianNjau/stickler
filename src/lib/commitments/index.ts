// WP9: the day that includes your life. Commitments and places are the user's; travel is derived;
// the verdict is the server's. Everything free runs through the RPCs. Only commute-check (when the
// user turns traffic-aware times on, MAPS_MODE=live) may ever call Google, and it is called once on
// day open and when the user asks: never polled.
import { useQuery } from '@tanstack/react-query';

import { RPC } from '@shared/types';

import { queryClient } from '../day';
import { env } from '../env';
import { track } from '../events';
import { kv } from '../kv';
import { requireSupabase } from '../supabase';
import { parseCuts, parseImpact, type Cut, type Feasibility, type Impact, type Leg } from './model';

export * from './model';

export type Write<T> = { ok: true; value: T } | { ok: false; reason: 'offline' | 'refused'; message?: string };
const failed = (e: { message?: string }): Write<never> => ({
  ok: false,
  reason: /fetch|network|Failed to send/i.test(e.message ?? '') ? 'offline' : 'refused',
  message: e.message,
});

/** After any change to the day's shape: the day, and its verdict. */
function refreshDay(uid: string, date: string, check?: DayCheck) {
  if (check) queryClient.setQueryData(['check', uid, date], check);
  void queryClient.invalidateQueries({ queryKey: ['day'] });
}

// ── commitments ───────────────────────────────────────────────────────────────────────────────

export interface NewCommitment {
  date: string;
  title: string;
  /** "HH:MM" */
  start: string;
  /** "HH:MM"; null: a moment ("home by 18:30"), not a span. */
  end: string | null;
  placeId: string | null;
}

/** Add it, let the day make room, and say what that cost. Needs a connection: the day is refitted server-side. */
export async function addCommitment(uid: string, c: NewCommitment): Promise<Write<Impact>> {
  const { data, error } = await requireSupabase().rpc(RPC.addCommitment, {
    p_date: c.date,
    p_title: c.title.trim(),
    p_start: c.start,
    p_end: c.end ?? undefined,
    p_place: c.placeId ?? undefined,
  });
  if (error) return failed(error);
  const impact = parseImpact(data);
  track('commitment_added', { placed: !!c.placeId, span: !!c.end, verdict: impact.feasibility.verdict, legs: impact.legs.length });
  refreshDay(uid, c.date, { feasibility: impact.feasibility, cuts: [], legs: impact.legs, lookups: [], checkedAt: Date.now() });
  if (impact.feasibility.verdict === 'not_possible') void refreshCheck(uid, c.date);
  return { ok: true, value: impact };
}

export async function removeCommitment(uid: string, date: string, blockId: string): Promise<Write<Impact>> {
  const { data, error } = await requireSupabase().rpc(RPC.removeCommitment, { p_block: blockId });
  if (error) return failed(error);
  const impact = parseImpact(data);
  refreshDay(uid, date, { feasibility: impact.feasibility, cuts: [], legs: impact.legs, lookups: [], checkedAt: Date.now() });
  return { ok: true, value: impact };
}

// ── the day's check: the verdict, the cuts, the travel ────────────────────────────────────────

export interface DayCheck {
  feasibility: Feasibility;
  cuts: Cut[];
  legs: Leg[];
  /** What commute-check did for each leg (live, cache, quota, no_key, failed): empty when it didn't run. */
  lookups: { outcome: string; source?: string }[];
  checkedAt: number;
}

/** The free check: the travel laid out with the user's own times, the day refitted, the verdict. */
async function freeCheck(date: string): Promise<DayCheck> {
  const supabase = requireSupabase();
  const r = await supabase.rpc(RPC.replanTravel, { p_date: date });
  if (r.error) throw r.error;
  const impact = parseImpact(r.data);
  const cuts = impact.feasibility.verdict === 'not_possible' ? await supabase.rpc(RPC.suggestCuts, { p_date: date }) : { data: [], error: null };
  if (cuts.error) throw cuts.error;
  return { feasibility: impact.feasibility, cuts: parseCuts(cuts.data), legs: impact.legs, lookups: [], checkedAt: Date.now() };
}

/**
 * commute-check: traffic-aware times where the user turned them on, then the same as the free check.
 * Any failure falls back to the free check: a lookup never stops the day.
 */
async function fullCheck(date: string): Promise<DayCheck> {
  try {
    const { data, error } = await requireSupabase().functions.invoke<Record<string, unknown>>('commute-check', { body: { local_date: date } });
    if (error || !data) throw error ?? new Error('no answer');
    const impact = parseImpact(data);
    const lookups = Array.isArray(data.lookups) ? (data.lookups as { outcome: string; source?: string }[]) : [];
    return { feasibility: impact.feasibility, cuts: parseCuts(data.cuts), legs: impact.legs, lookups, checkedAt: Date.now() };
  } catch {
    return freeCheck(date);
  }
}

const checkedKey = (uid: string, date: string) => `stickler.check.${uid}.${date}`;

/** The check, as Today shows it. commute-check runs once per day open (this query's first fetch) and on demand. */
export function useDayCheck(uid: string | null, date: string | null) {
  return useQuery<DayCheck>({
    queryKey: ['check', uid ?? 'none', date ?? 'none'],
    queryFn: async () => {
      const r = env.mapsMode === 'live' ? await fullCheck(date!) : await freeCheck(date!);
      kv.setJSON(checkedKey(uid!, date!), r);
      return r;
    },
    enabled: !!uid && !!date,
    staleTime: Infinity,
    initialData: () => (uid && date ? (kv.getJSON<DayCheck>(checkedKey(uid, date)) ?? undefined) : undefined),
    initialDataUpdatedAt: 0,
  });
}

/** "Check again": the user asked, so commute-check may run. */
export async function recheckDay(uid: string, date: string): Promise<void> {
  const r = env.mapsMode === 'live' ? await fullCheck(date) : await freeCheck(date);
  kv.setJSON(checkedKey(uid, date), r);
  refreshDay(uid, date, r);
}

/** After the user changed the work (cuts moved, a task added or dropped): the verdict again, free. */
export async function refreshCheck(uid: string, date: string): Promise<void> {
  try {
    const r = await freeCheck(date);
    kv.setJSON(checkedKey(uid, date), r);
    queryClient.setQueryData(['check', uid, date], r);
  } catch {
    // offline: the last verdict stands until the next check
  }
}

// ── places and travel times ───────────────────────────────────────────────────────────────────

export interface Place {
  id: string;
  label: string;
  lat: number;
  lng: number;
  isHome: boolean;
}

export function usePlaces(uid: string | null) {
  return useQuery<Place[]>({
    queryKey: ['places', uid ?? 'none'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('places').select('id, label, lat, lng, is_default_origin').eq('user_id', uid!).order('created_at');
      if (error) throw error;
      return data.map((p) => ({ id: p.id, label: p.label, lat: Number(p.lat), lng: Number(p.lng), isHome: p.is_default_origin }));
    },
    enabled: !!uid,
  });
}

const refreshPlaces = () => {
  void queryClient.invalidateQueries({ queryKey: ['places'] });
  void queryClient.invalidateQueries({ queryKey: ['check'] });
};

/** A place: a label and a pin. The first one saved is where the day starts (home), until another is. */
export async function addPlace(uid: string, p: { label: string; lat: number; lng: number }): Promise<Write<null>> {
  const supabase = requireSupabase();
  const { count } = await supabase.from('places').select('id', { count: 'exact', head: true }).eq('user_id', uid);
  const { error } = await supabase.from('places').insert({ user_id: uid, label: p.label.trim(), lat: p.lat, lng: p.lng, is_default_origin: !count });
  if (error) return failed(error);
  track('place_saved', { first: !count });
  refreshPlaces();
  return { ok: true, value: null };
}

export async function removePlace(id: string): Promise<Write<null>> {
  const { error } = await requireSupabase().from('places').delete().eq('id', id);
  if (error) return failed(error);
  refreshPlaces();
  return { ok: true, value: null };
}

/** Where the day starts: the first leg of a day leaves from here. */
export async function setHome(uid: string, id: string): Promise<Write<null>> {
  const supabase = requireSupabase();
  const off = await supabase.from('places').update({ is_default_origin: false }).eq('user_id', uid).neq('id', id);
  if (off.error) return failed(off.error);
  const on = await supabase.from('places').update({ is_default_origin: true }).eq('id', id);
  if (on.error) return failed(on.error);
  refreshPlaces();
  return { ok: true, value: null };
}

/** "This one usually takes me 40 minutes": the user's own time for a route, either way round. */
export async function setRouteMinutes(uid: string, date: string, fromId: string, toId: string, minutes: number): Promise<Write<null>> {
  const { error } = await requireSupabase()
    .from('travel_times')
    .upsert({ user_id: uid, from_place_id: fromId, to_place_id: toId, minutes, updated_at: new Date().toISOString() }, { onConflict: 'user_id,from_place_id,to_place_id' });
  if (error) return failed(error);
  await refreshCheck(uid, date);
  void queryClient.invalidateQueries({ queryKey: ['day'] });
  return { ok: true, value: null };
}
