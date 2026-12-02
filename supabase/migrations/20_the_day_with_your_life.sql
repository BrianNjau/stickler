-- WP9 — the day that includes your life, part 2.
--
-- The day holds real-world obligations, and study time is whatever is left once they are honoured.
--
-- 1. Commitments (block kind 'commitment', migration 19) are fixed-time blocks with an optional place
--    (blocks.place_id) and an optional duration ("home by 18:30" is a commitment with no length). They
--    hold no tasks, earn no XP, start no session (so no Snitch, no REC bar, no infractions), never
--    count toward pace or the sweep. They consume capacity, and that is all.
-- 2. Travel is derived, not declared: between consecutive placed items that sit at different places
--    (the day starts at the user's default origin), the gap holds a commute_legs row and a 'commute'
--    block that arrives in time. Its length is, in order: a traffic-aware figure from commute-check
--    (only with commute_assist_on), the user's own time for that route (travel_times), or their
--    default travel time (user_settings.default_travel_minutes). All free except the first.
-- 3. The study blocks are fitted around them (_reflow_day): a commitment added at 19:00 moves study
--    to end before the travel that gets you there, and the day says how much was lost.
-- 4. fn_feasibility is rewritten for this day and actually runs: the 03 version was declared stable
--    and wrote to day_plans, which Postgres refuses. It compares the unfinished work (estimates ×
--    the learned pace) with the study time left (minus the ramp-up per block), and reports the
--    learned numbers with the weekly review's data rule (a factor only from 20 timed tasks).
-- 5. day_plans.usable_end: when the last leg home leaves before the workday window ends, the day
--    really ends when you leave. The sweep (WP8) follows it.

-- ─────────────────────────────────────────────────────────────────────────────
-- columns and tables
-- ─────────────────────────────────────────────────────────────────────────────
alter table blocks add column if not exists place_id uuid references places on delete set null;
-- a commitment may be a moment ("home by 18:30"); everything else has a length
alter table blocks drop constraint if exists blocks_check;
alter table blocks drop constraint if exists blocks_time_order;
alter table blocks add constraint blocks_time_order
  check (end_local > start_local or (kind = 'commitment' and end_local = start_local));

alter table user_settings add column if not exists default_travel_minutes int not null default 30
  check (default_travel_minutes between 1 and 240);

alter table day_plans add column if not exists usable_end time;

alter table commute_legs add column if not exists arrive_local time;
alter table commute_legs add column if not exists block_id uuid references blocks on delete cascade;
-- where the duration came from: 'default' (the user's default), 'route' (their own time for this
-- route), 'traffic' (Google, traffic-aware), 'static' (Google free-flow plus the stated buffer)
alter table commute_legs add column if not exists source text not null default 'default';
alter table commute_legs drop constraint if exists commute_legs_source;
alter table commute_legs add constraint commute_legs_source check (source in ('default', 'route', 'traffic', 'static'));
alter table commute_legs add column if not exists static_s int;
alter table commute_legs add column if not exists buffer_s int;
alter table commute_legs add column if not exists checked_at timestamptz;

-- The user's own travel time between two of their places, either way round.
create table if not exists travel_times (
  user_id       uuid not null references auth.users on delete cascade,
  from_place_id uuid not null references places on delete cascade,
  to_place_id   uuid not null references places on delete cascade,
  minutes       int not null check (minutes between 1 and 480),
  updated_at    timestamptz not null default now(),
  primary key (user_id, from_place_id, to_place_id)
);
alter table travel_times enable row level security;
drop policy if exists "own travel times" on travel_times;
create policy "own travel times" on travel_times for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_place(from_place_id) and _owns_place(to_place_id));

-- Every Directions lookup commute-check makes or avoids: the cache proof, the quota and the audit.
-- outcome: 'live' (a billed call), 'cache' (served from travel_cache), 'quota' (the daily cap was
-- spent), 'no_key', 'failed' (the call or its answer). Written by the Edge Function only.
create table if not exists travel_lookups (
  id            bigserial primary key,
  user_id       uuid not null references auth.users on delete cascade,
  leg_id        uuid references commute_legs on delete set null,
  outcome       text not null check (outcome in ('live', 'cache', 'quota', 'no_key', 'failed')),
  origin_cell   text,
  dest_cell     text,
  mode          text,
  depart_bucket timestamptz,
  duration_s    int,
  duration_traffic_s int,
  created_at    timestamptz not null default now()
);
create index if not exists travel_lookups_user_day on travel_lookups (user_id, created_at);
alter table travel_lookups enable row level security;
drop policy if exists "own lookups" on travel_lookups;
create policy "own lookups" on travel_lookups for select using (user_id = auth.uid());

-- Blocks: a place must be your own. Tasks: only ever in a block you can do work in.
create or replace function _work_block(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from blocks where id = p and user_id = auth.uid() and kind::text not in ('commitment', 'commute')) $$;

drop policy if exists "own blocks" on blocks;
create policy "own blocks" on blocks for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_day(day_plan_id) and (place_id is null or _owns_place(place_id)));

drop policy if exists "own tasks" on tasks;
create policy "own tasks" on tasks for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_block(block_id) and _work_block(block_id)
              and (quest_item_id is null or _owns_quest(quest_item_id))
              and (parent_task_id is null or _owns_task(parent_task_id))
              and (carried_from is null or _owns_task(carried_from)));

-- ─────────────────────────────────────────────────────────────────────────────
-- small helpers
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function _mins(t time) returns int language sql immutable as
  $$ select (extract(hour from t)::int * 60 + extract(minute from t)::int) $$;
create or replace function _at(m int) returns time language sql immutable as
  $$ select time '00:00' + make_interval(mins => greatest(0, least(m, 24 * 60 - 1))) $$;

-- The window's end in minutes (a window that ends at or after midnight stops at 23:59).
create or replace function _window(p_user uuid) returns int[] language sql stable security definer set search_path = public as $$
  select array[s, case when e <= s or e > 24 * 60 - 1 then 24 * 60 - 1 else e end]
    from (select _mins(workday_start) s, _mins(workday_end) e from user_settings where user_id = p_user) w;
$$;

-- The first minute of the day that can still be planned: now, if the day is today; else midnight.
create or replace function _floor_min(p_day uuid) returns int language sql stable security definer set search_path = public as $$
  select case when d.local_date = (now() at time zone d.timezone)::date
              then _mins((now() at time zone d.timezone)::time) else 0 end
    from day_plans d where d.id = p_day;
$$;

-- Study blocks: the kinds a session and tasks happen in.
create or replace function _is_work(k block_kind) returns boolean language sql immutable as
  $$ select k::text in ('study', 'lab', 'review', 'admin', 'buffer') $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. travel, derived
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function _derive_travel(p_day uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d day_plans; st user_settings; home uuid; old jsonb; c record; prev_place uuid; first boolean := true;
        o jsonb; pair int; dur int; src text; arrive int; dep int; bid uuid; label text; win int[]; leave int;
begin
  select * into d from day_plans where id = p_day;
  if d.id is null then return; end if;
  select * into st from user_settings where user_id = d.user_id;
  select id into home from places where user_id = d.user_id and is_default_origin order by created_at limit 1;
  win := _window(d.user_id);

  -- a figure commute-check fetched is kept while its leg still exists
  select coalesce(jsonb_agg(jsonb_build_object('f', from_place_id, 't', to_place_id, 'a', arrive_local::text,
                                               's', duration_s, 'src', source, 'st', static_s, 'b', buffer_s, 'at', checked_at)), '[]')
    into old from commute_legs where day_plan_id = p_day and source in ('traffic', 'static');
  delete from commute_legs where day_plan_id = p_day;
  delete from blocks where day_plan_id = p_day and kind = 'commute';

  prev_place := home;
  for c in select b.*, p.label from blocks b left join places p on p.id = b.place_id
            where b.day_plan_id = p_day and b.kind = 'commitment' and b.place_id is not null
            order by b.start_local, b.created_at loop
    if (first and prev_place is null) or prev_place is distinct from c.place_id then
      arrive := _mins(c.start_local);
      select x into o from jsonb_array_elements(old) x
       where (x->>'f') is not distinct from prev_place::text and x->>'t' = c.place_id::text and x->>'a' = c.start_local::text limit 1;
      if o is not null then
        dur := ceil((o->>'s')::numeric / 60)::int; src := o->>'src';
      else
        select minutes into pair from travel_times
         where user_id = d.user_id and ((from_place_id = prev_place and to_place_id = c.place_id) or (from_place_id = c.place_id and to_place_id = prev_place))
         order by (from_place_id = prev_place) desc limit 1;
        dur := coalesce(pair, st.default_travel_minutes); src := case when pair is not null then 'route' else 'default' end;
      end if;
      dep := greatest(0, arrive - dur);
      if arrive > dep then
        insert into blocks (day_plan_id, user_id, title, kind, start_local, end_local, position, place_id)
        values (p_day, d.user_id, 'Travel to ' || coalesce(c.label, 'your next place'), 'commute', _at(dep), _at(arrive), 900, c.place_id)
        returning id into bid;
        insert into commute_legs (user_id, day_plan_id, from_place_id, to_place_id, depart_local, arrive_local, mode, duration_s, source,
                                  static_s, buffer_s, checked_at, block_id)
        values (d.user_id, p_day, prev_place, c.place_id, _at(dep), _at(arrive), 'driving', dur * 60, src,
                (o->>'st')::int, (o->>'b')::int, (o->>'at')::timestamptz, bid);
      end if;
      o := null; pair := null;
    end if;
    prev_place := c.place_id; first := false;
  end loop;

  -- the real end of the day: leaving for the last leg of the day before the window closes, when it
  -- only arrives once the window is over (going home is the usual one)
  select _mins(l.depart_local) into leave from commute_legs l
   where l.day_plan_id = p_day and _mins(l.depart_local) < win[2] and _mins(l.arrive_local) >= win[2]
     and (l.to_place_id = home or not exists (select 1 from commute_legs l2 where l2.day_plan_id = p_day and l2.arrive_local > l.arrive_local))
   order by l.depart_local limit 1;
  update day_plans set usable_end = _at(coalesce(leave, win[2])) where id = p_day;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. the study blocks, fitted around what is fixed
-- ─────────────────────────────────────────────────────────────────────────────
-- What the day holds for study: when the last study block ends, and how many study minutes are left.
create or replace function _day_shape(p_day uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'study_end', to_char(max(b.end_local) filter (where _is_work(b.kind)), 'HH24:MI'),
    'study_minutes', coalesce(sum(greatest(0, _mins(b.end_local) - greatest(_mins(b.start_local), _floor_min(p_day))))
                       filter (where _is_work(b.kind) and b.completed_at is null), 0))
    from blocks b where b.day_plan_id = p_day;
$$;

create or replace function _reflow_day(p_day uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d day_plans; win int[]; lo int; hi int; gs int[] := '{}'; ge int[] := '{}'; g int; m record;
        cur int[]; used boolean[]; mb record; len int; placed boolean; brk int; at_ int; best int; room int;
        last_placed uuid; orphan uuid[] := '{}'; mv uuid[];
begin
  select * into d from day_plans where id = p_day;
  if d.id is null then return; end if;
  win := _window(d.user_id);
  lo := greatest(win[1], _floor_min(p_day));
  hi := coalesce(_mins(d.usable_end), win[2]);

  -- movable: future study blocks nobody has touched, and the breaks between them
  select coalesce(array_agg(b.id), '{}') into mv from blocks b
   where b.day_plan_id = p_day and _is_work(b.kind) and b.completed_at is null and b.skipped_at is null
     and _mins(b.start_local) >= lo
     and not exists (select 1 from focus_sessions fs where fs.block_id = b.id);
  delete from blocks b where b.day_plan_id = p_day and b.kind = 'break' and b.completed_at is null and _mins(b.start_local) >= lo;

  -- free time: [lo, hi) minus everything that stays where it is
  for m in
    select z.s, z.e from (
      with fixed as (
        select _mins(b.start_local) s, _mins(b.end_local) e from blocks b
         where b.day_plan_id = p_day and not (b.id = any(mv)) and b.end_local > b.start_local),
      minutes as (
        select x from generate_series(lo, hi - 1) x
         where not exists (select 1 from fixed f where x >= f.s and x < f.e)),
      islands as (select x, x - row_number() over (order by x) grp from minutes)
      select min(x) s, max(x) + 1 e from islands group by grp) z
    order by z.s
  loop
    if m.e - m.s >= 15 then gs := gs || m.s; ge := ge || m.e; end if;
  end loop;
  cur := gs;
  used := array_fill(false, array[greatest(1, coalesce(array_length(gs, 1), 0))]);

  for mb in select bl.id, _mins(bl.end_local) - _mins(bl.start_local) as len from blocks bl where bl.id = any(mv) order by bl.position, bl.start_local loop
    len := mb.len; placed := false;
    -- the first gap it fits in whole (after a break, if the gap already holds a block)
    if array_length(gs, 1) is not null then
      for g in 1 .. array_length(gs, 1) loop
        brk := case when used[g] then (case when cur[g] + 15 + len <= ge[g] then 15 when cur[g] + 5 + len <= ge[g] then 5 else 0 end) else 0 end;
        if cur[g] + brk + len <= ge[g] then
          if brk > 0 then
            insert into blocks (day_plan_id, user_id, title, kind, start_local, end_local, position, rounds_planned)
            values (p_day, d.user_id, 'Break', 'break', _at(cur[g]), _at(cur[g] + brk), 0, 1);
          end if;
          at_ := cur[g] + brk;
          update blocks set start_local = _at(at_), end_local = _at(at_ + len) where id = mb.id;
          cur[g] := at_ + len; used[g] := true; placed := true; last_placed := mb.id;
          exit;
        end if;
      end loop;
      -- no gap holds it whole: the roomiest gap left takes as much of it as fits (at least 15 minutes)
      if not placed then
        best := null; room := 0;
        for g in 1 .. array_length(gs, 1) loop
          brk := case when used[g] then 5 else 0 end;
          if ge[g] - cur[g] - brk > room then
            room := ge[g] - cur[g] - brk; best := g;
          end if;
        end loop;
        if best is not null and room >= 15 then
          brk := case when used[best] then 5 else 0 end;
          if brk > 0 then
            insert into blocks (day_plan_id, user_id, title, kind, start_local, end_local, position, rounds_planned)
            values (p_day, d.user_id, 'Break', 'break', _at(cur[best]), _at(cur[best] + brk), 0, 1);
          end if;
          at_ := cur[best] + brk;
          update blocks set start_local = _at(at_), end_local = _at(at_ + room) where id = mb.id;
          cur[best] := at_ + room; used[best] := true; placed := true; last_placed := mb.id;
        end if;
      end if;
    end if;
    if not placed then orphan := orphan || mb.id; end if;
  end loop;

  -- a block with no time left at all: its tasks move to the last study block that has some, and the
  -- day reports them as more than it can hold (fn_feasibility offers the cuts). Nothing is lost.
  if array_length(orphan, 1) is not null then
    if last_placed is null then
      select id into last_placed from blocks where day_plan_id = p_day and _is_work(kind) and not (id = any(orphan))
       order by completed_at nulls first, end_local desc limit 1;
    end if;
    if last_placed is not null then
      update tasks set block_id = last_placed where block_id = any(orphan);
      delete from blocks where id = any(orphan);
    end if;
  end if;

  -- positions follow the clock
  update blocks bl set position = o.rn - 1
    from (select id, row_number() over (order by start_local, end_local, kind::text) rn from blocks where day_plan_id = p_day) o
   where bl.id = o.id;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. feasibility
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function _feasibility(p_user uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st user_settings; d day_plans; lo int; available int := 0; nblocks int := 0; required numeric := 0;
        travel int := 0; commit_min int := 0; ramp int; verdict text; hist jsonb; shape jsonb;
begin
  select * into st from user_settings where user_id = p_user;
  select * into d from day_plans where user_id = p_user and local_date = p_date;
  hist := _pace_history(p_user);
  if d.id is null then
    return jsonb_build_object('verdict', 'fits', 'available_minutes', 0, 'required_minutes', 0, 'overflow_minutes', 0, 'spare_minutes', 0,
                              'travel_minutes', 0, 'commitment_minutes', 0, 'ramp_minutes', 0, 'pace_factor', st.pace_factor,
                              'learned', hist || jsonb_build_object('pace_factor', st.pace_factor, 'ramp_up_minutes', st.ramp_up_minutes));
  end if;
  lo := _floor_min(d.id);

  select coalesce(sum(_mins(b.end_local) - greatest(_mins(b.start_local), lo)), 0), count(*)
    into available, nblocks
    from blocks b where b.day_plan_id = d.id and _is_work(b.kind) and b.completed_at is null and _mins(b.end_local) > lo;
  ramp := nblocks * st.ramp_up_minutes;
  available := greatest(0, available - ramp);

  select coalesce(sum(coalesce(t.estimate_minutes, 20)), 0) * st.pace_factor into required
    from tasks t join blocks b on b.id = t.block_id
   where b.day_plan_id = d.id and _is_work(b.kind) and t.completed_at is null and t.deferred_to is null;

  select coalesce(sum(duration_s), 0) / 60 into travel from commute_legs where day_plan_id = d.id;
  select coalesce(sum(_mins(end_local) - _mins(start_local)), 0) into commit_min from blocks where day_plan_id = d.id and kind = 'commitment';
  shape := _day_shape(d.id);

  verdict := case when required = 0 or required <= available * 0.85 then 'fits'
                  when required <= available then 'tight'
                  else 'not_possible' end;
  return jsonb_build_object(
    'verdict', verdict,
    'available_minutes', available,
    'required_minutes', round(required),
    'overflow_minutes', greatest(0, ceil(required - available)::int),
    'spare_minutes', greatest(0, floor(available - required)::int),
    'travel_minutes', travel,
    'commitment_minutes', commit_min,
    'ramp_minutes', ramp,
    'pace_factor', st.pace_factor,
    'study_end', shape->>'study_end',
    'usable_end', to_char(d.usable_end, 'HH24:MI'),
    -- the weekly review's rule: a factor is only quoted from 20 timed tasks
    'learned', hist || jsonb_build_object('pace_factor', st.pace_factor, 'ramp_up_minutes', st.ramp_up_minutes));
end $$;

drop function if exists fn_feasibility(date);
create or replace function fn_feasibility(p_date date default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare uid uuid := auth.uid(); the_date date := coalesce(p_date, fn_local_date(auth.uid())); f jsonb;
begin
  f := _feasibility(uid, the_date);
  update day_plans set feasibility = f || jsonb_build_object('computed_at', now()) where user_id = uid and local_date = the_date;
  return f;
end $$;

-- What to cut when the day does not fit: lowest priority first, then the latest in the day, until
-- what is left fits. Cutting them moves them to tomorrow (fn_defer_tasks); nothing is deleted.
drop function if exists fn_suggest_cuts(date);
create or replace function fn_suggest_cuts(p_date date default null)
returns table (task_id uuid, title text, minutes int, reason text)
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); the_date date := coalesce(p_date, fn_local_date(auth.uid())); f jsonb; over int; pf numeric;
begin
  f := _feasibility(uid, the_date);
  over := (f->>'overflow_minutes')::int;
  pf := (f->>'pace_factor')::numeric;
  if over <= 0 then return; end if;
  return query
  with ranked as (
    select t.id, t.title, coalesce(t.estimate_minutes, 20) as m,
           sum(coalesce(t.estimate_minutes, 20)) over (order by case t.priority when 'side' then 0 when 'main' then 1 else 2 end,
                                                      t.is_rescue, b.start_local desc, t.position desc
                                              rows between unbounded preceding and current row) as running
      from tasks t join blocks b on b.id = t.block_id join day_plans d on d.id = b.day_plan_id
     where d.user_id = uid and d.local_date = the_date and _is_work(b.kind)
       and t.completed_at is null and t.deferred_to is null)
  select r.id, r.title, r.m, 'the lowest-priority work, latest in the day: without it, the rest fits'::text
    from ranked r where (r.running - r.m) * pf < over
   order by r.running;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- the commitment RPCs
-- ─────────────────────────────────────────────────────────────────────────────
-- The lowest-priority unfinished task of the day: what "drop it, or move it to tomorrow" offers.
create or replace function _lowest_task(p_day uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('task_id', t.id, 'title', t.title, 'minutes', coalesce(t.estimate_minutes, 20), 'priority', t.priority)
    from tasks t join blocks b on b.id = t.block_id
   where b.day_plan_id = p_day and _is_work(b.kind) and t.completed_at is null and t.deferred_to is null
   order by case t.priority when 'side' then 0 when 'main' then 1 else 2 end, t.is_rescue, b.start_local desc, t.position desc
   limit 1;
$$;

create or replace function _impact(p_day uuid, p_before jsonb, p_block uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d day_plans; after jsonb; f jsonb;
begin
  select * into d from day_plans where id = p_day;
  after := _day_shape(p_day);
  f := fn_feasibility(d.local_date);
  return jsonb_build_object(
    'block_id', p_block,
    'study_end_before', p_before->>'study_end',
    'study_end_after', after->>'study_end',
    'minutes_lost', greatest(0, (p_before->>'study_minutes')::int - (after->>'study_minutes')::int),
    'travel_minutes', f->'travel_minutes',
    'legs', (select coalesce(jsonb_agg(jsonb_build_object('to', p.label, 'depart', to_char(l.depart_local, 'HH24:MI'),
                                                          'arrive', to_char(l.arrive_local, 'HH24:MI'), 'minutes', l.duration_s / 60,
                                                          'source', l.source) order by l.depart_local), '[]')
               from commute_legs l left join places p on p.id = l.to_place_id where l.day_plan_id = p_day),
    'feasibility', f,
    'lowest', _lowest_task(p_day));
end $$;

-- Add a commitment to a day: it is placed, the travel around it is derived, the study blocks make
-- room, and the answer says what it cost (and what to do about it). p_end null: a moment, not a span.
create or replace function fn_add_commitment(p_date date, p_title text, p_start time, p_end time default null, p_place uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d day_plans; before jsonb; bid uuid; t text := btrim(coalesce(p_title, ''));
begin
  if uid is null then raise exception 'not signed in'; end if;
  if t = '' or char_length(t) > 80 then raise exception 'a commitment needs a name (up to 80 characters)'; end if;
  if p_start is null then raise exception 'a commitment needs a time'; end if;
  if p_end is not null and p_end < p_start then raise exception 'a commitment ends after it starts'; end if;
  if p_place is not null and not exists (select 1 from places where id = p_place and user_id = uid) then raise exception 'place not found'; end if;
  d := fn_generate_day(p_date);
  before := _day_shape(d.id);
  insert into blocks (day_plan_id, user_id, title, kind, start_local, end_local, position, place_id)
  values (d.id, uid, t, 'commitment', p_start, coalesce(p_end, p_start), 950, p_place)
  returning id into bid;
  perform _derive_travel(d.id);
  perform _reflow_day(d.id);
  return _impact(d.id, before, bid);
end $$;

create or replace function fn_remove_commitment(p_block uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b blocks; before jsonb;
begin
  select * into b from blocks where id = p_block and user_id = uid and kind = 'commitment';
  if b.id is null then raise exception 'commitment not found'; end if;
  before := _day_shape(b.day_plan_id);
  delete from blocks where id = p_block;
  perform _derive_travel(b.day_plan_id);
  perform _reflow_day(b.day_plan_id);
  return _impact(b.day_plan_id, before, null);
end $$;

-- Lay the day's travel out again (a place, a route time or the default travel time changed, or
-- commute-check brought traffic-aware figures) and fit the study around it.
create or replace function fn_replan_travel(p_date date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d day_plans; before jsonb;
begin
  select * into d from day_plans where user_id = uid and local_date = coalesce(p_date, fn_local_date(uid));
  if d.id is null then return jsonb_build_object('feasibility', _feasibility(uid, coalesce(p_date, fn_local_date(uid)))); end if;
  before := _day_shape(d.id);
  perform _derive_travel(d.id);
  perform _reflow_day(d.id);
  return _impact(d.id, before, null);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. no session, no XP, on a commitment or a journey
-- ─────────────────────────────────────────────────────────────────────────────
-- The originals keep their bodies; the public names check the block first.
alter function fn_start_session(uuid, boolean, text, boolean, uuid, timestamptz, int, uuid) rename to _start_session_inner;
revoke execute on function _start_session_inner(uuid, boolean, text, boolean, uuid, timestamptz, int, uuid) from public, anon, authenticated;
create or replace function fn_start_session(p_block uuid, p_preflight boolean default false, p_intent text default null,
                                            p_skipped boolean default false, p_id uuid default null, p_at timestamptz default null,
                                            p_minutes int default null, p_task uuid default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from blocks where id = p_block and user_id = auth.uid() and kind::text in ('commitment', 'commute', 'break')) then
    raise exception 'not a focus block: commitments and travel are not timed or watched';
  end if;
  return _start_session_inner(p_block, p_preflight, p_intent, p_skipped, p_id, p_at, p_minutes, p_task);
end $$;

alter function fn_complete_block(uuid) rename to _complete_block_inner;
revoke execute on function _complete_block_inner(uuid) from public, anon, authenticated;
create or replace function fn_complete_block(p_block uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from blocks where id = p_block and user_id = auth.uid() and kind::text in ('commitment', 'commute')) then
    raise exception 'a commitment earns no XP: it is not work you are behind on';
  end if;
  return _complete_block_inner(p_block);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- deferred tasks land in a study block, never in a commitment or a journey (13_pace.sql, plus that)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function _land_deferred(p_day uuid) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid; the_date date; target uuid; o record; n int := 0; base int;
begin
  select user_id, local_date into uid, the_date from day_plans where id = p_day;
  if uid is null then return 0; end if;
  select id into target from blocks where day_plan_id = p_day and kind::text in ('study', 'lab', 'admin', 'buffer') order by position limit 1;
  if target is null then select id into target from blocks where day_plan_id = p_day and _is_work(kind) order by position limit 1; end if;
  if target is null then return 0; end if;
  select coalesce(max(position) + 1, 0) into base from tasks where block_id = target;
  base := greatest(base, 200);

  for o in
    select t.* from tasks t
      join blocks b on b.id = t.block_id
      join day_plans d on d.id = b.day_plan_id
     where t.user_id = uid and t.deferred_to is not null and t.deferred_to <= the_date
       and d.local_date < the_date and t.completed_at is null
       and not exists (select 1 from tasks c where c.carried_from = t.id)
     order by d.local_date, b.position, t.position
  loop
    if o.quest_item_id is not null then
      delete from tasks x using blocks xb
       where xb.id = x.block_id and xb.day_plan_id = p_day
         and x.quest_item_id = o.quest_item_id and x.completed_at is null and x.carried_from is null
         and not exists (select 1 from tasks k where k.parent_task_id = x.id);
    end if;
    insert into tasks (block_id, user_id, quest_item_id, title, priority, estimate_minutes, skill, is_review, position, carried_from)
    values (target, uid, o.quest_item_id, o.title, o.priority, o.estimate_minutes, o.skill, o.is_review, base + n, o.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _land_deferred(uuid) from public, anon, authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- fn_generate_day (18_destination_and_day_start.sql), plus: a day laid out again keeps its
-- commitments and fits the study around them and the travel between them; tasks only ever go into
-- study blocks.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_generate_day(p_date date default null, p_force boolean default false)
returns day_plans language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st user_settings; pl plans; d day_plans; the_date date;
        neglected text; rescued boolean := false; used uuid[]; kept jsonb := '[]'; progress boolean;
        -- layout
        start_min int; end_min int; win int; cap int; review int; work int; n int; k int; gap int; base int; rem int;
        len int; at_min int; i int; bpos int := 0; now_local time; now_min int; v_pace_from time; lay boolean;
        study_titles text[] := array['Deep work: new material', 'Practice and application', 'Deep work: the hard part',
                                     'Practice: make it stick', 'Deep work: push further', 'Practice: one more pass'];
        -- filling
        b record; q record; budget int; mins int; pos int; first_pos int; has_boss boolean; is_rev boolean;
        target uuid;
begin
  select * into st from user_settings where user_id = uid;
  if st.user_id is null then raise exception 'settings not found'; end if;
  the_date := coalesce(p_date, fn_local_date(uid));
  select * into pl from plans where user_id = uid and is_active order by created_at desc limit 1;

  -- The window, and how much of it is left. Today, once the window has begun, the layout begins at
  -- the next five-minute mark and pace counts from now; a window that has closed leaves no room.
  start_min := extract(hour from st.workday_start)::int * 60 + extract(minute from st.workday_start)::int;
  win := extract(hour from st.workday_end)::int * 60 + extract(minute from st.workday_end)::int - start_min;
  -- a window that ends at or after midnight stops at 23:59 (a block cannot cross into tomorrow)
  if win <= 0 or start_min + win > 24 * 60 - 1 then win := 24 * 60 - 1 - start_min; end if;
  end_min := start_min + win;
  if the_date = fn_local_date(uid) then
    now_local := date_trunc('minute', (now() at time zone coalesce((select timezone from profiles where id = uid), 'UTC'))::time);
    now_min := extract(hour from now_local)::int * 60 + extract(minute from now_local)::int;
    if now_min > start_min then
      v_pace_from := now_local;
      start_min := least(end_min, ((now_min + 4) / 5) * 5);
      win := end_min - start_min;
    end if;
  end if;
  -- less than a quarter of an hour left is no room for a block
  lay := win >= 15;

  select * into d from day_plans where user_id = uid and local_date = the_date;
  if d.id is not null and not p_force then return d; end if;

  if d.id is null then
    insert into day_plans (user_id, plan_id, local_date, timezone, pace_from)
    values (uid, pl.id, the_date, coalesce((select timezone from profiles where id = uid), 'UTC'), v_pace_from)
    returning * into d;
  else
    select exists (select 1 from blocks bl where bl.day_plan_id = d.id and (bl.completed_at is not null or bl.skipped_at is not null))
        or exists (select 1 from tasks t join blocks bl on bl.id = t.block_id where bl.day_plan_id = d.id and t.completed_at is not null)
        or exists (select 1 from focus_sessions fs join blocks bl on bl.id = fs.block_id where bl.day_plan_id = d.id)
      into progress;
    if progress then
      -- keep the day's shape; redraw only unfinished quests (a quest with a ticked part, or one the
      -- user carried over, stays)
      delete from tasks t using blocks bl
       where bl.id = t.block_id and bl.day_plan_id = d.id
         and t.completed_at is null and t.quest_item_id is not null and t.carried_from is null
         and not exists (select 1 from tasks c where c.parent_task_id = t.id and c.completed_at is not null);
    elsif lay then
      -- an untouched day is laid out again (from now, if its window is underway); tasks the user
      -- wrote themselves, and tasks they carried over, are kept
      select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'priority', t.priority,
                                                   'minutes', t.estimate_minutes, 'skill', t.skill,
                                                   'quest', t.quest_item_id, 'review', t.is_review,
                                                   'carried', t.carried_from) order by bl.position, t.position), '[]')
        into kept
        from tasks t join blocks bl on bl.id = t.block_id
       where bl.day_plan_id = d.id and t.parent_task_id is null
         and (t.quest_item_id is null or t.carried_from is not null);
      delete from blocks where day_plan_id = d.id and kind::text not in ('commitment', 'commute');
      update day_plans set pace_from = v_pace_from where id = d.id;
    else
      -- the window has closed: nothing is laid out again, and nothing already there counts as late
      update day_plans set pace_from = v_pace_from where id = d.id;
    end if;
  end if;

  -- 1. lay out blocks from capacity and the time left in the window
  if lay and not exists (select 1 from blocks where day_plan_id = d.id and kind::text not in ('commitment', 'commute')) then
    cap := least(greatest(st.daily_capacity_minutes, 15), win);
    review := case when cap >= 45 then least(45, greatest(15, (round(cap * 0.2 / 5) * 5)::int)) else 0 end;
    work := cap - review;
    n := greatest(1, ceil(work / 75.0)::int);                          -- study blocks of at most ~75 minutes
    k := n + case when review > 0 then 1 else 0 end;
    gap := 15;                                                          -- a break between blocks…
    if cap + gap * (k - 1) > win then gap := 5; end if;                -- …shorter when the window is tight…
    if cap + gap * (k - 1) > win then gap := 0; end if;                -- …and none when it is full
    base := (floor(work::numeric / n / 5) * 5)::int;
    rem := work - base * n;
    at_min := start_min;

    for i in 0 .. k - 1 loop
      if i < n then
        len := base + case when i < rem / 5 then 5 else 0 end + case when i = 0 then rem % 5 else 0 end;
      else
        len := review;
      end if;
      if i > 0 and gap > 0 then
        insert into blocks (day_plan_id, user_id, title, kind, start_local, end_local, position, rounds_planned)
        values (d.id, uid, 'Break', 'break', time '00:00' + make_interval(mins => at_min),
                time '00:00' + make_interval(mins => at_min + gap), bpos, 1);
        at_min := at_min + gap; bpos := bpos + 1;
      end if;
      insert into blocks (day_plan_id, user_id, title, kind, start_local, end_local, position, rounds_planned)
      values (d.id, uid,
              case when i < n then study_titles[1 + (i % array_length(study_titles, 1))] else 'Lock it in' end,
              (case when i < n then 'study' else 'review' end)::block_kind,
              time '00:00' + make_interval(mins => at_min),
              time '00:00' + make_interval(mins => at_min + len),
              bpos,
              greatest(1, ceil(len::numeric / (st.round_minutes + st.break_minutes))::int));
      at_min := at_min + len; bpos := bpos + 1;
    end loop;
  end if;

  -- the day's commitments, and the travel between them: the study blocks make room
  if exists (select 1 from blocks where day_plan_id = d.id and kind::text = 'commitment') then
    perform _derive_travel(d.id);
    perform _reflow_day(d.id);
  end if;

  -- 3. at most one rescue a day, and only for a skill that is genuinely behind
  neglected := case when pl.id is null then null else fn_neglected_skill(uid, pl.id, the_date) end;
  select coalesce(array_agg(t.quest_item_id) filter (where t.quest_item_id is not null), '{}'),
         coalesce(bool_or(t.is_rescue), false)
    into used, rescued
    from tasks t join blocks bl on bl.id = t.block_id where bl.day_plan_id = d.id;
  -- quests already on their way into this day (kept carried tasks, and tasks due to land) are not dealt again
  used := used
       || coalesce((select array_agg((e->>'quest')::uuid) from jsonb_array_elements(kept) e where e->>'quest' is not null), '{}')
       || coalesce((select array_agg(t.quest_item_id) from tasks t join blocks bl on bl.id = t.block_id join day_plans dp on dp.id = bl.day_plan_id
                     where t.user_id = uid and t.deferred_to is not null and t.deferred_to <= the_date and dp.local_date < the_date
                       and t.completed_at is null and t.quest_item_id is not null
                       and not exists (select 1 from tasks c where c.carried_from = t.id)), '{}');

  -- 2. fill: the review block first, so review and practice quests go where they are needed most
  for b in select * from blocks where day_plan_id = d.id and _is_work(kind)
            order by (kind = 'review') desc, position loop
    select coalesce(sum(coalesce(t.estimate_minutes, 0)), 0), coalesce(max(t.position) + 1, 0), coalesce(bool_or(t.priority = 'boss'), false)
      into mins, first_pos, has_boss
      from tasks t where t.block_id = b.id;
    budget := greatest(5, extract(epoch from (b.end_local - b.start_local))::int / 60 - 5);
    pos := 0;
    for q in
      select qi.*, qc.last_done_on as done_on
        from quest_items qi
        left join quest_coverage qc on qc.quest_item_id = qi.id and qc.user_id = uid
       where qi.user_id = uid and qi.retired_at is null
         and not (qi.id = any(used))
         and (b.kind <> 'review' or qi.kind in ('review', 'practice'))
       order by ( (the_date - coalesce(qc.last_done_on, the_date - 20)) * 10
                + case when qi.skill = neglected then 35 else 0 end
                + case when qc.last_done_on is null then 20 else 0 end
                - case when coalesce(qc.last_done_on, the_date - 20) > the_date - 2 then 25 else 0 end
                + case when b.kind = 'review' and qi.kind = 'review' then 50 else 0 end
                + random() * 8 ) desc
       limit 12
    loop
      exit when pos >= 4 or mins >= budget;
      if mins + q.estimate_minutes > budget and (pos > 0 or mins > 0) then continue; end if;
      is_rev := q.done_on is not null and the_date - q.done_on between q.review_after_days and 21;
      insert into tasks (block_id, user_id, quest_item_id, title, priority, estimate_minutes, skill, is_review, is_rescue, position)
      values (b.id, uid, q.id,
              case when is_rev then 'Recall check: ' || q.title else q.title end,
              (case when pos = 0 and not has_boss then 'boss' when q.estimate_minutes >= 25 then 'main' else 'side' end)::task_priority,
              q.estimate_minutes, q.skill, is_rev,
              neglected is not null and q.skill = neglected and not rescued,
              first_pos + pos);
      if neglected is not null and q.skill = neglected then rescued := true; end if;
      used := used || q.id; mins := mins + q.estimate_minutes; pos := pos + 1;
    end loop;

    -- no block is ever empty. The review block borrows a practice quest when there is nothing to
    -- review; a study block on a long day with a small library takes a quest a second time.
    if not exists (select 1 from tasks where block_id = b.id) then
      select qi.* into q from quest_items qi
       where qi.user_id = uid and qi.retired_at is null
       order by (b.kind = 'review' and qi.kind = 'practice') desc, (qi.id = any(used)), qi.estimate_minutes <= budget desc, random()
       limit 1;
      if found then
        insert into tasks (block_id, user_id, quest_item_id, title, priority, estimate_minutes, skill, position)
        values (b.id, uid, q.id, q.title, 'main', least(q.estimate_minutes, budget), q.skill, 0);
        used := used || q.id;
      elsif b.kind = 'review' then
        insert into tasks (block_id, user_id, title, priority, estimate_minutes, position)
        values (b.id, uid, 'Close the book: write down the three things you learned today', 'main', least(10, budget), 0);
      end if;
    end if;
  end loop;

  -- 4. kept tasks go into the first study block, after the quests
  if jsonb_array_length(kept) > 0 then
    select id into target from blocks where day_plan_id = d.id and kind::text in ('study', 'lab', 'admin', 'buffer') order by position limit 1;
    if target is null then select id into target from blocks where day_plan_id = d.id and _is_work(kind) order by position limit 1; end if;
    if target is not null then
      insert into tasks (block_id, user_id, title, priority, estimate_minutes, skill, quest_item_id, is_review, carried_from, position)
      select target, uid, e->>'title', (e->>'priority')::task_priority, (e->>'minutes')::int, e->>'skill',
             (e->>'quest')::uuid, coalesce((e->>'review')::boolean, false),
             case when exists (select 1 from tasks o where o.id = (e->>'carried')::uuid) then (e->>'carried')::uuid end,
             100 + (ord)::int
        from jsonb_array_elements(kept) with ordinality as x(e, ord);
    end if;
  end if;

  -- 5. tasks moved here from an earlier day
  perform _land_deferred(d.id);

  update day_plans set generated_at = now(), generator = 'rotation', plan_id = coalesce(pl.id, plan_id)
   where id = d.id returning * into d;
  return d;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- grants: the helpers are the server's own
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on function _mins(time) from public, anon, authenticated;
revoke execute on function _at(int) from public, anon, authenticated;
revoke execute on function _window(uuid) from public, anon, authenticated;
revoke execute on function _floor_min(uuid) from public, anon, authenticated;
revoke execute on function _is_work(block_kind) from public, anon, authenticated;
revoke execute on function _derive_travel(uuid) from public, anon, authenticated;
revoke execute on function _day_shape(uuid) from public, anon, authenticated;
revoke execute on function _reflow_day(uuid) from public, anon, authenticated;
revoke execute on function _feasibility(uuid, date) from public, anon, authenticated;
revoke execute on function _lowest_task(uuid) from public, anon, authenticated;
revoke execute on function _impact(uuid, jsonb, uuid) from public, anon, authenticated;
-- the client RPCs: signed-in users only
revoke execute on function fn_add_commitment(date, text, time, time, uuid) from public, anon;
revoke execute on function fn_remove_commitment(uuid) from public, anon;
revoke execute on function fn_replan_travel(date) from public, anon;
grant execute on function fn_add_commitment(date, text, time, time, uuid) to authenticated;
grant execute on function fn_remove_commitment(uuid) to authenticated;
grant execute on function fn_replan_travel(date) to authenticated;
