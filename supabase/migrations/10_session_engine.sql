-- WP3b — the session engine.
--
-- 1. fn_complete_block works. It failed on the first clean block: no user_stats row ever existed
--    (nothing created one), it read a whole row into an int, and `set combo = combo` was an
--    ambiguous column reference. handle_new_user now seeds user_stats and existing accounts are
--    backfilled.
-- 2. Every client-writable table with a parent foreign key checks that the parent is yours. WP3a
--    closed this for tasks → blocks and blocks → day_plans; the same hole was open on plans, tracks,
--    stages, milestones, quest_items, quest_coverage, day_plans, tasks (quest, parent),
--    focus_sessions, interruptions, receipts, tangents, line_history and commute_legs.
-- 3. The session RPCs are the clock. Remaining time is always round_ends_at minus now. Every call is
--    replay-safe (the outbox may send it twice, or hours late): a round ends once, only when its time
--    is up, and the next stretch starts from the moment the last one was due — so a phone that was
--    locked, backgrounded, killed or offline lands where the session should be, not where it was
--    left. User actions (start, pause, resume, stop) carry p_at, the moment the user acted as the
--    device estimated server time; it is clamped to the last 12 hours and never the future, so an
--    action queued in airplane mode replays at the right moment and a wrong device clock can't
--    move the server's.
-- 4. Interruptions and receipts take client-minted ids, so a replayed drift, snap-out or receipt
--    lands (and pays) once. Suspicion moves only on recorded events: pre-flight, drifts, attention
--    checks, snap-outs, receipts. No timer touches it.
-- 5. focus_sessions joins the Realtime publication: the running session on every device.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. user_stats and fn_complete_block
-- ─────────────────────────────────────────────────────────────────────────────
insert into user_stats (user_id) select id from auth.users on conflict (user_id) do nothing;

create or replace function _ensure_stats(p_user uuid)
returns void language sql security definer set search_path = public as $$
  insert into user_stats (user_id) values (p_user) on conflict (user_id) do nothing;
$$;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)));
  insert into user_settings (user_id) values (new.id);
  insert into user_stats (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into rewards (user_id, label) values
    (new.id,'A proper coffee, the expensive one'),
    (new.id,'20 guilt-free minutes of whatever you scroll'),
    (new.id,'One episode tonight'),
    (new.id,'A walk outside with music'),
    (new.id,'Order the good lunch'),
    (new.id,'A 20-minute nap, fully horizontal');
  return new;
end $$;

create or replace function fn_complete_block(p_block uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b blocks; s focus_sessions; clean boolean; v_combo int;
        xp int; mult numeric := 1; day_done boolean;
begin
  select * into b from blocks where id = p_block and user_id = uid;
  if b.id is null then raise exception 'block not found'; end if;
  if b.completed_at is not null then return jsonb_build_object('xp', 0, 'already', true); end if;
  perform _ensure_stats(uid);

  select * into s from focus_sessions where block_id = p_block and user_id = uid order by started_at desc limit 1;
  clean := s.id is not null and s.drift_count = 0;

  -- finishing a block early closes whatever session is still open on it
  update focus_sessions set state = 'completed', ended_at = now()
   where block_id = p_block and user_id = uid and state in ('running', 'paused', 'break');

  select us.combo into v_combo from user_stats us where us.user_id = uid;
  v_combo := coalesce(v_combo, 0);

  if b.kind = 'break' then
    xp := 20;
  else
    if clean then
      v_combo := v_combo + 1;
      mult := least(2.0, 1 + 0.25 * (v_combo - 1));   -- the combo multiplier: x1, x1.25 … x2
      update user_stats us set combo = v_combo, max_combo = greatest(us.max_combo, v_combo), updated_at = now()
       where us.user_id = uid;
    else
      v_combo := 0;
      update user_stats us set combo = 0, updated_at = now() where us.user_id = uid;
    end if;
    xp := round(50 * mult);
  end if;

  update blocks set completed_at = now() where id = p_block;
  perform _award_xp(uid, xp, 'block', b.skill, 'block:' || p_block::text, jsonb_build_object('clean', clean, 'combo', v_combo));
  if clean and b.kind <> 'break' then
    perform _award_xp(uid, 25, 'clean_block', null, 'clean:' || p_block::text);
    perform _award_tokens(uid, 1, 'block cleared', 'block:' || p_block::text);
  end if;

  select not exists (select 1 from blocks where day_plan_id = b.day_plan_id and completed_at is null and skipped_at is null)
    into day_done;
  if day_done then
    perform _award_xp(uid, 100, 'day', null, 'day:' || b.day_plan_id::text);
    perform _award_tokens(uid, 3, 'whole day cleared', 'day:' || b.day_plan_id::text);
  end if;

  return jsonb_build_object('xp', xp, 'clean', clean, 'combo', v_combo, 'multiplier', mult,
                            'day_complete', day_done, 'badges', fn_check_badges(uid));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. ownership of parent rows
-- ─────────────────────────────────────────────────────────────────────────────
-- SECURITY DEFINER so a policy can look at a parent (or, for tasks, its own table) without
-- recursing into that table's RLS. Each answers one question: is this row the caller's?
create or replace function _owns_goal(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from goals where id = p and user_id = auth.uid()) $$;
create or replace function _owns_plan(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from plans where id = p and user_id = auth.uid()) $$;
create or replace function _owns_track(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from tracks where id = p and user_id = auth.uid()) $$;
create or replace function _owns_quest(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from quest_items where id = p and user_id = auth.uid()) $$;
create or replace function _owns_day(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from day_plans where id = p and user_id = auth.uid()) $$;
create or replace function _owns_block(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from blocks where id = p and user_id = auth.uid()) $$;
create or replace function _owns_task(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from tasks where id = p and user_id = auth.uid()) $$;
create or replace function _owns_session(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from focus_sessions where id = p and user_id = auth.uid()) $$;
create or replace function _owns_place(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from places where id = p and user_id = auth.uid()) $$;
-- a line you may see: the approved global library, or your own
create or replace function _can_see_line(p uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from character_lines where id = p and approved and (user_id is null or user_id = auth.uid())) $$;

drop policy if exists "own plans" on plans;
create policy "own plans" on plans for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_goal(goal_id));

drop policy if exists "own tracks" on tracks;
create policy "own tracks" on tracks for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_plan(plan_id));

drop policy if exists "own stages" on stages;
create policy "own stages" on stages for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_track(track_id));

drop policy if exists "own milestones" on milestones;
create policy "own milestones" on milestones for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_plan(plan_id));

drop policy if exists "own quests" on quest_items;
create policy "own quests" on quest_items for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (plan_id is null or _owns_plan(plan_id)));

drop policy if exists "own coverage" on quest_coverage;
create policy "own coverage" on quest_coverage for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_quest(quest_item_id));

drop policy if exists "own days" on day_plans;
create policy "own days" on day_plans for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (plan_id is null or _owns_plan(plan_id)));

drop policy if exists "own blocks" on blocks;
create policy "own blocks" on blocks for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_day(day_plan_id));

drop policy if exists "own tasks" on tasks;
create policy "own tasks" on tasks for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_block(block_id)
              and (quest_item_id is null or _owns_quest(quest_item_id))
              and (parent_task_id is null or _owns_task(parent_task_id)));

drop policy if exists "own sessions" on focus_sessions;
create policy "own sessions" on focus_sessions for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_block(block_id));

drop policy if exists "own interruptions" on interruptions;
create policy "own interruptions" on interruptions for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_session(session_id));

drop policy if exists "own receipts" on receipts;
create policy "own receipts" on receipts for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (session_id is null or _owns_session(session_id)));

drop policy if exists "own tangents" on tangents;
create policy "own tangents" on tangents for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (promoted_task_id is null or _owns_task(promoted_task_id)));

drop policy if exists "own line history" on line_history;
create policy "own line history" on line_history for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _can_see_line(line_id));

drop policy if exists "own legs" on commute_legs;
create policy "own legs" on commute_legs for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_day(day_plan_id)
              and (from_place_id is null or _owns_place(from_place_id))
              and (to_place_id is null or _owns_place(to_place_id)));

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. the clock
-- ─────────────────────────────────────────────────────────────────────────────
-- The server's now, so a device can measure its own clock's error.
create or replace function fn_server_time() returns timestamptz language sql stable as $$ select now() $$;

-- When the user acted: the device's estimate of server time, never the future, never > 12 h ago.
create or replace function _acted_at(p_at timestamptz) returns timestamptz language sql stable as $$
  select least(now(), greatest(coalesce(p_at, now()), now() - interval '12 hours'));
$$;

drop function if exists fn_start_session(uuid, boolean);
-- Pre-flight: p_preflight = every box ticked and a mission written (+10 XP); p_skipped = the user
-- skipped the inspection (allowed, logged, and the Snitch starts at 10% suspicion; 5% for a partial
-- one). p_id is minted by the client: starting the same session twice returns it.
create or replace function fn_start_session(p_block uuid, p_preflight boolean default false, p_intent text default null,
                                            p_skipped boolean default false, p_id uuid default null, p_at timestamptz default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b blocks; s focus_sessions; st user_settings; mins int; rounds int; total int;
        v_at timestamptz := _acted_at(p_at);
begin
  if p_id is not null then
    select * into s from focus_sessions where id = p_id and user_id = uid;
    if s.id is not null then return s; end if;
  end if;
  select * into b from blocks where id = p_block and user_id = uid;
  if b.id is null then raise exception 'block not found'; end if;
  select * into st from user_settings where user_id = uid;
  total  := extract(epoch from (b.end_local - b.start_local)) / 60;
  rounds := greatest(1, ceil(total::numeric / (st.round_minutes + st.break_minutes))::int);
  mins   := greatest(5, floor((total - (rounds - 1) * st.break_minutes)::numeric / rounds)::int);

  update focus_sessions set state = 'abandoned', ended_at = v_at
   where user_id = uid and state in ('running', 'paused', 'break');

  if coalesce(trim(p_intent), '') <> '' then update blocks set intent = left(trim(p_intent), 300) where id = p_block; end if;

  insert into focus_sessions (id, user_id, block_id, rounds_planned, round_minutes, started_at, round_ends_at, preflight_passed, suspicion)
  values (coalesce(p_id, gen_random_uuid()), uid, p_block, rounds, mins, v_at, v_at + make_interval(mins => mins), p_preflight,
          case when p_preflight then 0 when p_skipped then 10 else 5 end)
  returning * into s;

  if p_preflight then perform _award_xp(uid, 10, 'preflight', null, 'preflight:' || p_block::text); end if;
  return s;
end $$;

drop function if exists fn_end_round(uuid);
drop function if exists fn_end_round(uuid, int);
-- Only the round that is running ends, only once, and only when its time is up (5 s of slack for
-- clock skew). The break, or the session's end, is stamped when the round was due.
create or replace function fn_end_round(p_session uuid, p_round int default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s focus_sessions; b blocks; st user_settings; anchor timestamptz;
begin
  select * into s from focus_sessions where id = p_session and user_id = uid for update;
  if s.id is null then raise exception 'session not found'; end if;
  if s.state <> 'running' or s.round_ends_at is null or s.round_ends_at > now() + interval '5 seconds'
     or (p_round is not null and p_round <> s.round_index) then
    return s;
  end if;

  select * into b from blocks where id = s.block_id;
  select * into st from user_settings where user_id = uid;
  anchor := least(now(), s.round_ends_at);

  perform _award_xp(uid, 15, 'round', b.skill, 'round:' || p_session::text || ':' || s.round_index::text);
  perform _ensure_stats(uid);
  update user_stats set focus_ms_total = focus_ms_total + s.round_minutes * 60000, updated_at = now() where user_id = uid;

  if s.round_index >= s.rounds_planned then
    update focus_sessions set state = 'completed', ended_at = anchor, focus_ms = focus_ms + s.round_minutes * 60000
     where id = p_session returning * into s;
  else
    update focus_sessions set state = 'break', round_index = s.round_index + 1,
           round_ends_at = anchor + make_interval(mins => coalesce(st.break_minutes, 3)),
           focus_ms = focus_ms + s.round_minutes * 60000
     where id = p_session returning * into s;
  end if;
  return s;
end $$;

drop function if exists fn_resume_round(uuid);
-- From a break: the next round starts when the break was due to end, or when the user cut it short.
-- From a pause: the round gets back exactly the time it had left. Anything else: unchanged.
create or replace function fn_resume_round(p_session uuid, p_at timestamptz default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
declare s focus_sessions; v_at timestamptz := _acted_at(p_at);
begin
  select * into s from focus_sessions where id = p_session and user_id = auth.uid() for update;
  if s.id is null then raise exception 'session not found'; end if;
  if s.state = 'break' then
    update focus_sessions set state = 'running',
           round_ends_at = least(v_at, coalesce(s.round_ends_at, v_at)) + make_interval(mins => s.round_minutes)
     where id = p_session returning * into s;
  elsif s.state = 'paused' and s.paused_at is not null then
    v_at := greatest(v_at, s.paused_at);
    update focus_sessions set state = 'running',
           round_ends_at = v_at + (coalesce(s.round_ends_at, s.paused_at) - s.paused_at),
           paused_ms = paused_ms + (extract(epoch from (v_at - s.paused_at)) * 1000)::bigint,
           paused_at = null
     where id = p_session returning * into s;
  end if;
  return s;
end $$;

-- A running round with time left pauses; a round already over ends instead (fn_end_round).
create or replace function fn_pause_session(p_session uuid, p_at timestamptz default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
declare s focus_sessions; v_at timestamptz := _acted_at(p_at);
begin
  select * into s from focus_sessions where id = p_session and user_id = auth.uid() for update;
  if s.id is null then raise exception 'session not found'; end if;
  if s.state = 'running' and s.round_ends_at > v_at then
    update focus_sessions set state = 'paused', paused_at = v_at where id = p_session returning * into s;
    insert into interruptions (user_id, session_id, kind, created_at) values (auth.uid(), p_session, 'pause', v_at);
  end if;
  return s;
end $$;

-- Leave without completing the block: nothing is paid and nothing is taken back.
create or replace function fn_stop_session(p_session uuid, p_at timestamptz default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
declare s focus_sessions;
begin
  update focus_sessions set state = 'abandoned', ended_at = _acted_at(p_at)
   where id = p_session and user_id = auth.uid() and state in ('running', 'paused', 'break')
  returning * into s;
  if s.id is null then select * into s from focus_sessions where id = p_session and user_id = auth.uid(); end if;
  if s.id is null then raise exception 'session not found'; end if;
  return s;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. what happened during the session, safe to replay
-- ─────────────────────────────────────────────────────────────────────────────
drop function if exists fn_log_interruption(uuid, interruption_kind, bigint, text, text);
-- drift: suspicion +25, combo broken, the block can no longer be clean.
-- study_trip: time away on a sanctioned resource; not a drift.
-- snap_out: +10 XP (comeback), suspicion −5.
-- attention_check: p_source 'yes' → +5 XP, suspicion −5; 'no' → suspicion +3; 'timeout' → logged only.
create or replace function fn_log_interruption(p_session uuid, p_kind interruption_kind, p_away_ms bigint default 0,
                                               p_source text default null, p_note text default null, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); iid uuid := coalesce(p_id, gen_random_uuid()); xp int := 0;
begin
  if not exists (select 1 from focus_sessions where id = p_session and user_id = uid) then raise exception 'session not found'; end if;
  insert into interruptions (id, user_id, session_id, kind, away_ms, source, note)
  values (iid, uid, p_session, p_kind, greatest(0, coalesce(p_away_ms, 0)), left(p_source, 200), left(p_note, 500))
  on conflict (id) do nothing;
  if not found then
    if not exists (select 1 from interruptions where id = iid and user_id = uid) then raise exception 'interruption not found'; end if;
    return jsonb_build_object('xp', 0, 'already', true);
  end if;

  if p_kind = 'drift' then
    update focus_sessions set drift_count = drift_count + 1, away_ms = away_ms + greatest(0, coalesce(p_away_ms, 0)),
           suspicion = least(100, suspicion + 25) where id = p_session;
    perform _ensure_stats(uid);
    update user_stats set combo = 0, updated_at = now() where user_id = uid;
  elsif p_kind = 'study_trip' then
    update focus_sessions set trip_ms = trip_ms + greatest(0, coalesce(p_away_ms, 0)) where id = p_session;
  elsif p_kind = 'snap_out' then
    xp := _award_xp(uid, 10, 'comeback', null, 'comeback:' || iid::text);
    update focus_sessions set suspicion = greatest(0, suspicion - 5) where id = p_session;
  elsif p_kind = 'attention_check' then
    if p_source = 'yes' then
      xp := _award_xp(uid, 5, 'attention_check', null, 'ac:' || iid::text);
      update focus_sessions set suspicion = greatest(0, suspicion - 5) where id = p_session;
    elsif p_source = 'no' then
      update focus_sessions set suspicion = least(100, suspicion + 3) where id = p_session;
    end if;
  end if;
  return jsonb_build_object('xp', xp);
end $$;

drop function if exists fn_log_receipt(uuid, text, text, text);
-- A brain receipt: one thing learned on a study trip. +15 XP, suspicion −10. p_id makes it once-only.
create or replace function fn_log_receipt(p_session uuid, p_body text, p_skill text default null, p_source text default null,
                                          p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); rid uuid := coalesce(p_id, gen_random_uuid()); xp int;
begin
  if char_length(trim(coalesce(p_body, ''))) < 4 then raise exception 'receipt too short'; end if;
  if not exists (select 1 from focus_sessions where id = p_session and user_id = uid) then raise exception 'session not found'; end if;
  insert into receipts (id, user_id, session_id, body, skill, source)
  values (rid, uid, p_session, left(trim(p_body), 1000), p_skill, left(p_source, 200))
  on conflict (id) do nothing;
  if not found then
    if not exists (select 1 from receipts where id = rid and user_id = uid) then raise exception 'receipt not found'; end if;
    return jsonb_build_object('xp', 0, 'id', rid, 'already', true);
  end if;
  xp := _award_xp(uid, 15, 'receipt', p_skill, 'receipt:' || rid::text);
  update focus_sessions set suspicion = greatest(0, suspicion - 10) where id = p_session;
  return jsonb_build_object('xp', xp, 'id', rid);
end $$;

-- An urge held for ten minutes and let pass. p_key is minted by the client, one per hold.
create or replace function fn_urge_surfed(p_key uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('xp', _award_xp(auth.uid(), 5, 'urge_surfed', null, 'surf:' || p_key::text));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Realtime: the running session on every device the user has open
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'focus_sessions') then
    alter publication supabase_realtime add table focus_sessions;
  end if;
end $$;
