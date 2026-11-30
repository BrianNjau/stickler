-- WP8 — the pace keeper, catch-up and the end-of-day sweep.
--
-- 1. Sprints are real sessions. fn_start_session takes p_minutes (one round of that length) and
--    p_task (the task the sprint is for, recorded as focus_sessions.sprint_task). The recovery sprint
--    (20 min) and the sweep's sprint (15 min) run through the same clock, notifications and drift
--    guard as any block. A sprint ending does not complete its block: the app knows by sprint_task.
-- 2. "Move to tomorrow". fn_defer_tasks marks unfinished tasks with deferred_to (the next working
--    day, skipping rest days). They land in that day as copies (carried_from = the original): at
--    once if the day already exists, otherwise when fn_generate_day lays it out. The rotation never
--    buries them: a regeneration keeps them, and the quest they carry is not dealt twice. A moved
--    task leaves today's lists and today's pace.
-- 3. "Call it a day". fn_close_day stamps day_plans.closed_at (the column was already there for
--    this). No XP is taken, nothing is penalised; the app goes quiet for the rest of the day.
-- 4. fn_pace ignores moved tasks and says whether the day is closed or a rest day. The app computes
--    pace itself from the day it already has; fn_pace is its cross-check on foreground, block start
--    and end, and task completion. It is never polled.

-- ─────────────────────────────────────────────────────────────────────────────
-- columns
-- ─────────────────────────────────────────────────────────────────────────────
alter table tasks add column if not exists deferred_to date;
alter table tasks add column if not exists carried_from uuid references tasks on delete set null;
create index if not exists tasks_deferred on tasks (user_id, deferred_to) where deferred_to is not null;
create index if not exists tasks_carried on tasks (carried_from) where carried_from is not null;

alter table focus_sessions add column if not exists sprint_task uuid references tasks on delete set null;

-- the new references point at your own rows only (as every parent reference does since migration 10)
drop policy if exists "own tasks" on tasks;
create policy "own tasks" on tasks for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_block(block_id)
              and (quest_item_id is null or _owns_quest(quest_item_id))
              and (parent_task_id is null or _owns_task(parent_task_id))
              and (carried_from is null or _owns_task(carried_from)));

drop policy if exists "own sessions" on focus_sessions;
create policy "own sessions" on focus_sessions for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and _owns_block(block_id) and (sprint_task is null or _owns_task(sprint_task)));

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. sprints
-- ─────────────────────────────────────────────────────────────────────────────
drop function if exists fn_start_session(uuid, boolean, text, boolean, uuid, timestamptz);
create or replace function fn_start_session(p_block uuid, p_preflight boolean default false, p_intent text default null,
                                            p_skipped boolean default false, p_id uuid default null, p_at timestamptz default null,
                                            p_minutes int default null, p_task uuid default null)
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
  if p_task is not null and not exists (select 1 from tasks where id = p_task and user_id = uid and block_id = p_block) then
    raise exception 'task not found in this block';
  end if;
  select * into st from user_settings where user_id = uid;
  if p_minutes is not null then
    -- a sprint: one round of exactly this long
    rounds := 1;
    mins   := least(60, greatest(5, p_minutes));
  else
    total  := extract(epoch from (b.end_local - b.start_local)) / 60;
    rounds := greatest(1, ceil(total::numeric / (st.round_minutes + st.break_minutes))::int);
    mins   := greatest(5, floor((total - (rounds - 1) * st.break_minutes)::numeric / rounds)::int);
  end if;

  update focus_sessions set state = 'abandoned', ended_at = v_at
   where user_id = uid and state in ('running', 'paused', 'break');

  if coalesce(trim(p_intent), '') <> '' then update blocks set intent = left(trim(p_intent), 300) where id = p_block; end if;

  insert into focus_sessions (id, user_id, block_id, rounds_planned, round_minutes, started_at, round_ends_at, preflight_passed, suspicion, sprint_task)
  values (coalesce(p_id, gen_random_uuid()), uid, p_block, rounds, mins, v_at, v_at + make_interval(mins => mins), p_preflight,
          case when p_preflight then 0 when p_skipped then 10 else 5 end,
          case when p_minutes is not null then p_task end)
  returning * into s;

  if p_preflight then perform _award_xp(uid, 10, 'preflight', null, 'preflight:' || p_block::text); end if;
  return s;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. move to tomorrow
-- ─────────────────────────────────────────────────────────────────────────────
-- The next day after p_date that is not one of the user's rest days (or simply the next day).
create or replace function _next_working_day(p_user uuid, p_date date) returns date
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p_date + i from generate_series(1, 7) as i
      where extract(dow from p_date + i)::int <> all (coalesce((select rest_days from user_settings where user_id = p_user), '{}'))
      order by i limit 1),
    p_date + 1);
$$;
revoke execute on function _next_working_day(uuid, date) from public, anon, authenticated;

-- Copy every task that is due to land on p_date (or was due earlier and never landed) into that day.
-- The caller's own tasks only. A quest the rotation already dealt into the day is not dealt twice.
create or replace function _land_deferred(p_day uuid) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid; the_date date; target uuid; o record; n int := 0; base int;
begin
  select user_id, local_date into uid, the_date from day_plans where id = p_day;
  if uid is null then return 0; end if;
  select id into target from blocks where day_plan_id = p_day and kind not in ('break', 'review') order by position limit 1;
  if target is null then select id into target from blocks where day_plan_id = p_day and kind <> 'break' order by position limit 1; end if;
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

-- Move these unfinished tasks to the next working day after the day they are on. Safe to replay:
-- a task already on its way (or already landed) is left as it is.
create or replace function fn_defer_tasks(p_tasks uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t record; moved int := 0; dest date; landing uuid; first_dest date;
begin
  for t in
    select tk.id, d.local_date from tasks tk
      join blocks b on b.id = tk.block_id
      join day_plans d on d.id = b.day_plan_id
     where tk.id = any(p_tasks) and tk.user_id = uid and tk.completed_at is null and tk.deferred_to is null
  loop
    dest := _next_working_day(uid, t.local_date);
    update tasks set deferred_to = dest where id = t.id;
    moved := moved + 1;
    first_dest := least(coalesce(first_dest, dest), dest);
  end loop;

  -- days that already exist take theirs now; the rest land when fn_generate_day lays them out
  for landing in
    select distinct d.id from day_plans d
     where d.user_id = uid
       and d.local_date in (select tk.deferred_to from tasks tk where tk.id = any(p_tasks) and tk.user_id = uid and tk.deferred_to is not null)
  loop
    perform _land_deferred(landing);
  end loop;

  return jsonb_build_object('moved', moved, 'to', first_dest);
end $$;

-- fn_generate_day (09_live_day.sql), plus: a regeneration keeps carried tasks, the rotation does not
-- deal a quest that is already on its way into the day, and tasks due today land at the end.
create or replace function fn_generate_day(p_date date default null, p_force boolean default false)
returns day_plans language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st user_settings; pl plans; d day_plans; the_date date;
        neglected text; rescued boolean := false; used uuid[]; kept jsonb := '[]'; progress boolean;
        -- layout
        start_min int; win int; cap int; review int; work int; n int; k int; gap int; base int; rem int;
        len int; at_min int; i int; bpos int := 0;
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

  select * into d from day_plans where user_id = uid and local_date = the_date;
  if d.id is not null and not p_force then return d; end if;

  if d.id is null then
    insert into day_plans (user_id, plan_id, local_date, timezone)
    values (uid, pl.id, the_date, coalesce((select timezone from profiles where id = uid), 'UTC'))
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
    else
      -- an untouched day is laid out again; tasks the user wrote themselves, and tasks they carried
      -- over, are kept
      select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'priority', t.priority,
                                                   'minutes', t.estimate_minutes, 'skill', t.skill,
                                                   'quest', t.quest_item_id, 'review', t.is_review,
                                                   'carried', t.carried_from) order by bl.position, t.position), '[]')
        into kept
        from tasks t join blocks bl on bl.id = t.block_id
       where bl.day_plan_id = d.id and t.parent_task_id is null
         and (t.quest_item_id is null or t.carried_from is not null);
      delete from blocks where day_plan_id = d.id;
    end if;
  end if;

  -- 1. lay out blocks from capacity and the workday window
  if not exists (select 1 from blocks where day_plan_id = d.id) then
    start_min := extract(hour from st.workday_start)::int * 60 + extract(minute from st.workday_start)::int;
    win := extract(hour from st.workday_end)::int * 60 + extract(minute from st.workday_end)::int - start_min;
    -- a window that ends at or after midnight stops at 23:59 (a block cannot cross into tomorrow)
    if win <= 0 or start_min + win > 24 * 60 - 1 then win := 24 * 60 - 1 - start_min; end if;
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
  for b in select * from blocks where day_plan_id = d.id and kind <> 'break'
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
    select id into target from blocks where day_plan_id = d.id and kind not in ('break', 'review') order by position limit 1;
    if target is null then select id into target from blocks where day_plan_id = d.id order by position limit 1; end if;
    insert into tasks (block_id, user_id, title, priority, estimate_minutes, skill, quest_item_id, is_review, carried_from, position)
    select target, uid, e->>'title', (e->>'priority')::task_priority, (e->>'minutes')::int, e->>'skill',
           (e->>'quest')::uuid, coalesce((e->>'review')::boolean, false),
           case when exists (select 1 from tasks o where o.id = (e->>'carried')::uuid) then (e->>'carried')::uuid end,
           100 + (ord)::int
      from jsonb_array_elements(kept) with ordinality as x(e, ord);
  end if;

  -- 5. tasks moved here from an earlier day
  perform _land_deferred(d.id);

  update day_plans set generated_at = now(), generator = 'rotation', plan_id = coalesce(pl.id, plan_id)
   where id = d.id returning * into d;
  return d;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. call it a day
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_close_day(p_date date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d day_plans;
begin
  update day_plans set closed_at = coalesce(closed_at, now())
   where user_id = uid and local_date = coalesce(p_date, fn_local_date(uid))
  returning * into d;
  if d.id is null then raise exception 'day not found'; end if;
  return jsonb_build_object('local_date', d.local_date, 'closed_at', d.closed_at);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. pace
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_pace(p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); the_date date; tz text; now_local time; rest int[];
        total int := 0; done int := 0; expected numeric := 0; b record; closed timestamptz;
begin
  select timezone into tz from profiles where id = uid;
  select rest_days into rest from user_settings where user_id = uid;
  the_date := coalesce(p_date, fn_local_date(uid));
  now_local := (now() at time zone coalesce(tz, 'UTC'))::time;
  select closed_at into closed from day_plans where user_id = uid and local_date = the_date;

  for b in
    select bl.id, bl.start_local, bl.end_local,
           count(t.id) as n, count(t.completed_at) as n_done
    from blocks bl
    join day_plans dp on dp.id = bl.day_plan_id and dp.local_date = the_date and dp.user_id = uid
    left join tasks t on t.block_id = bl.id and t.deferred_to is null
    where bl.kind <> 'break'
    group by bl.id, bl.start_local, bl.end_local
  loop
    total := total + b.n; done := done + b.n_done;
    expected := expected + b.n * case
      when now_local >= b.end_local then 1
      when now_local <= b.start_local then 0
      else extract(epoch from (now_local - b.start_local)) / nullif(extract(epoch from (b.end_local - b.start_local)),0)
    end;
  end loop;

  return jsonb_build_object('total', total, 'done', done, 'expected', round(expected),
                            'behind', greatest(0, round(expected)::int - done), 'as_of', now_local,
                            'closed', closed is not null,
                            'rest_day', extract(dow from the_date)::int = any(coalesce(rest, '{}')));
end $$;
