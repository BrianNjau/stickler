// supabase/functions/_shared/travel.ts
// The pure half of commute-check: the cache key, the departure bucket, the daily quota, what to ask
// Google, and which figure to believe. No Deno or network APIs, so Node unit tests import it
// directly (tests/unit/travel.test.ts).

/** A day has two or three legs; eight live lookups a day per user is plenty, and the hard stop. */
export const MAX_CALLS_PER_USER_PER_DAY = 8;
export const CACHE_TTL_MS = 24 * 3600 * 1000;
/** Without traffic data, Google's free-flow time is a floor, not a prediction: add this, and say so. */
export const STATIC_BUFFER = 0.25;
export const STATIC_BUFFER_MIN_S = 5 * 60;

export type Outcome = 'live' | 'cache' | 'quota' | 'no_key' | 'failed';
export type Source = 'traffic' | 'static';

/** A cache cell: coordinates rounded to 3 decimal places (about 110 m). */
export const cell = (lat: number | string, lng: number | string) => `${(+lat).toFixed(3)},${(+lng).toFixed(3)}`;

/** The minutes east of UTC that `tz` is at `at`. */
export function tzOffsetMinutes(at: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = Object.fromEntries(dtf.formatToParts(at).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour! % 24, +p.minute!, +p.second!);
  return Math.round((asUTC - at.getTime()) / 60000);
}

/** The departure instant for a local date and time in `tz`, rounded down to its 15-minute bucket. */
export function bucketFor(date: string, time: string, tz: string): Date {
  const [h, m] = time.split(':').map(Number);
  const wall = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h ?? 0, m ?? 0);
  // two passes, so a departure on a DST change lands on the right side of it
  const first = wall - tzOffsetMinutes(new Date(wall), tz) * 60000;
  const utc = new Date(wall - tzOffsetMinutes(new Date(first), tz) * 60000);
  utc.setUTCMinutes(Math.floor(utc.getUTCMinutes() / 15) * 15, 0, 0);
  return utc;
}

/**
 * The departure a leg is looked up at: its arrival minus the user's own time for it (their route
 * time, or their default). Not the leg's current departure: that moves with whatever figure Google
 * gave last, and would move the leg into another cache bucket on every re-check.
 */
export function lookupDeparture(arrive: string, ownSeconds: number): string {
  const [h, m] = arrive.split(':').map(Number);
  const at = Math.max(0, (h ?? 0) * 60 + (m ?? 0) - Math.round(ownSeconds / 60));
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
}

/**
 * What departure time to ask Google about. Traffic is a weekly pattern and Google refuses a time in
 * the past, so a departure that has already gone is asked about at the same time a week on: the
 * same weekday, the same hour. Nairobi at 17:30 on a Tuesday is like the next Tuesday at 17:30.
 */
export function queryDeparture(bucket: Date, now: number): Date {
  let t = bucket.getTime();
  while (t <= now + 60_000) t += 7 * 24 * 3600 * 1000;
  return new Date(t);
}

/** The cache key for a leg (shared across users: two people on one route pay for one call). */
export function cacheKey(from: { lat: number | string; lng: number | string }, to: { lat: number | string; lng: number | string }, mode: string, bucket: Date) {
  return { origin_cell: cell(from.lat, from.lng), dest_cell: cell(to.lat, to.lng), mode, depart_bucket: bucket.toISOString() };
}

/** Before any lookup: may this one be billed? (Only when the user turned it on, under the cap, with a key.) */
export function mayCall(o: { assistOn: boolean; hasKey: boolean; liveToday: number }): Outcome | 'off' | 'go' {
  if (!o.assistOn) return 'off';
  if (o.liveToday >= MAX_CALLS_PER_USER_PER_DAY) return 'quota';
  if (!o.hasKey) return 'no_key';
  return 'go';
}

export interface Figure {
  seconds: number;
  source: Source;
  static_s: number | null;
  buffer_s: number | null;
  traffic_s: number | null;
}

/**
 * Which figure to believe from a Directions leg (or a cached row): the traffic-aware duration when
 * there is one; otherwise the free-flow duration plus the stated buffer. Null: nothing usable.
 */
export function figureFrom(durationS: number | null | undefined, trafficS: number | null | undefined): Figure | null {
  if (trafficS && trafficS > 0) return { seconds: trafficS, source: 'traffic', static_s: durationS ?? null, buffer_s: null, traffic_s: trafficS };
  if (!durationS || durationS <= 0) return null;
  const buffer = Math.max(STATIC_BUFFER_MIN_S, Math.round(durationS * STATIC_BUFFER));
  return { seconds: durationS + buffer, source: 'static', static_s: durationS, buffer_s: buffer, traffic_s: null };
}

/** The Directions request for a leg. */
export function directionsUrl(from: { lat: number | string; lng: number | string }, to: { lat: number | string; lng: number | string }, mode: string, departure: Date, key: string): string {
  const url = new URL('https://maps.googleapis.com/maps/api/directions/json');
  url.searchParams.set('origin', `${from.lat},${from.lng}`);
  url.searchParams.set('destination', `${to.lat},${to.lng}`);
  url.searchParams.set('mode', mode);
  url.searchParams.set('departure_time', String(Math.floor(departure.getTime() / 1000)));
  // plans fail on optimism, not on traffic
  if (mode === 'driving') url.searchParams.set('traffic_model', 'pessimistic');
  url.searchParams.set('key', key);
  return url.toString();
}

/** The first leg of a Directions answer, or null with the reason (a status that isn't OK, no route). */
export function legOf(answer: unknown): { duration: number | null; traffic: number | null } | null {
  const a = answer as { status?: string; routes?: { legs?: { duration?: { value?: number }; duration_in_traffic?: { value?: number } }[] }[] };
  if (a?.status && a.status !== 'OK') return null;
  const leg = a?.routes?.[0]?.legs?.[0];
  if (!leg) return null;
  return { duration: leg.duration?.value ?? null, traffic: leg.duration_in_traffic?.value ?? null };
}
