// supabase/functions/commute-check/index.ts
// The day's travel, checked: once on day open and on demand, never polled. Google's Routes API
// (computeRoutes, traffic-aware): the Directions API is Legacy and new projects cannot enable it.
//
// Free by default: the day's legs already have the user's own travel times (fn_replan_travel). This
// only asks Google when the user has turned commute_assist_on on, and then only for a leg the
// shared cache can't answer, under MAX_CALLS_PER_USER_PER_DAY. Without a key, with the quota spent
// or with a failed call, the leg keeps the user's default and the day carries on: a lookup never
// stops a day generating or a block starting.
//
// Every lookup made or avoided is logged to travel_lookups (live, cache, quota, no_key, failed).
//
// secrets: GOOGLE_MAPS_API_KEY (optional), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY

import { createClient } from 'jsr:@supabase/supabase-js@2';

import { bucketFor, cacheKey, CACHE_TTL_MS, errorOf, figureFrom, lookupDeparture, mayCall, queryDeparture, routeOf, routesRequest, type Figure, type Outcome } from '../_shared/travel.ts';

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? '';
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const {
    data: { user },
  } = await asUser.auth.getUser();
  if (!user) return json({ error: 'unauthorized' }, 401);

  let body: { local_date?: string } = {};
  try {
    body = await req.json();
  } catch {
    // no body: today
  }
  const { data: today } = await asUser.rpc('fn_local_date', { p_user: user.id });
  const localDate = body.local_date ?? (today as string);

  const { data: settings } = await asUser.from('user_settings').select('commute_assist_on').eq('user_id', user.id).single();
  const { data: day } = await asUser.from('day_plans').select('id, local_date, timezone').eq('user_id', user.id).eq('local_date', localDate).maybeSingle();

  const lookups: { leg: string; outcome: Outcome; source?: string; detail?: string }[] = [];
  let liveCalls = 0;

  if (day) {
    const { data: legs } = await asUser
      .from('commute_legs')
      .select('*, from_place:places!commute_legs_from_place_id_fkey(lat, lng), to_place:places!commute_legs_to_place_id_fkey(lat, lng)')
      .eq('day_plan_id', day.id);
    const key = Deno.env.get('GOOGLE_MAPS_API_KEY') ?? '';
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    const { count } = await admin.from('travel_lookups').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('outcome', 'live').gte('created_at', since.toISOString());
    let liveToday = count ?? 0;

    for (const leg of legs ?? []) {
      if (!leg.from_place || !leg.to_place) continue;
      // Off: the user's own times stand, and nothing is looked up (or logged) at all.
      if (!settings?.commute_assist_on) continue;
      // keyed on the departure the user's own time implies: stable, whatever Google said last time
      const depart = leg.own_s && leg.arrive_local ? lookupDeparture(String(leg.arrive_local).slice(0, 5), leg.own_s) : String(leg.depart_local).slice(0, 5);
      const bucket = bucketFor(day.local_date, depart, day.timezone);
      const k = cacheKey(leg.from_place, leg.to_place, leg.mode, bucket);
      const log = (outcome: Outcome, f?: Figure | null, detail?: string) => {
        lookups.push({ leg: leg.id, outcome, source: f?.source, ...(detail ? { detail } : {}) });
        return admin.from('travel_lookups').insert({
          user_id: user.id,
          leg_id: leg.id,
          outcome,
          ...k,
          duration_s: f?.static_s ?? null,
          duration_traffic_s: f?.traffic_s ?? null,
          detail: detail ?? null,
        });
      };

      let figure: Figure | null = null;
      const { data: hit } = await admin.from('travel_cache').select('duration_s, duration_traffic_s').match(k).gte('fetched_at', new Date(Date.now() - CACHE_TTL_MS).toISOString()).maybeSingle();
      if (hit) {
        figure = figureFrom(hit.duration_s, hit.duration_traffic_s);
        await log('cache', figure);
      } else {
        const may = mayCall({ assistOn: true, hasKey: !!key, liveToday });
        if (may !== 'go') {
          await log(may as Outcome);
        } else {
          try {
            liveToday++;
            liveCalls++;
            const rq = routesRequest(leg.from_place, leg.to_place, leg.mode, queryDeparture(bucket, Date.now()));
            const res = await fetch(rq.url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': rq.fieldMask },
              body: JSON.stringify(rq.body),
            });
            const answer = await res.json().catch(() => null);
            const got = res.ok ? routeOf(answer) : null;
            figure = got ? figureFrom(got.duration, got.traffic) : null;
            if (!figure) {
              await log('failed', null, res.ok ? 'no route in the answer' : errorOf(res.status, answer));
              continue;
            }
            await admin
              .from('travel_cache')
              .upsert({ ...k, duration_s: got!.duration ?? figure.seconds, duration_traffic_s: got!.traffic, fetched_at: new Date().toISOString() }, { onConflict: 'origin_cell,dest_cell,mode,depart_bucket' });
            await log('live', figure);
          } catch (e) {
            await log('failed', null, `network: ${(e as Error).message}`.slice(0, 300));
          }
        }
      }
      if (figure) {
        await admin
          .from('commute_legs')
          .update({ duration_s: figure.seconds, source: figure.source, static_s: figure.static_s, buffer_s: figure.buffer_s, checked_at: new Date().toISOString() })
          .eq('id', leg.id);
      }
    }
  }

  // The travel laid out again with whatever figures stand, the study fitted round it, and the verdict.
  const { data: impact, error } = await asUser.rpc('fn_replan_travel', { p_date: localDate });
  if (error) return json({ error: error.message }, 400);
  const feasibility = (impact as { feasibility?: { verdict?: string } })?.feasibility;
  const { data: cuts } = feasibility?.verdict === 'not_possible' ? await asUser.rpc('fn_suggest_cuts', { p_date: localDate }) : { data: [] };

  await admin.from('events').insert({
    user_id: user.id,
    name: 'commute_checked',
    props: { local_date: localDate, live_calls: liveCalls, verdict: feasibility?.verdict ?? null, lookups: lookups.map((l) => l.outcome) },
  });

  return json({ ...(impact as object), cuts: cuts ?? [], lookups, live_calls: liveCalls });
});

function json(b: unknown, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
}
