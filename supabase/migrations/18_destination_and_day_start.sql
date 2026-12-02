-- WP11.1 — the destination, and a day that begins when it is made.
--
-- 1. goals.destination: what finishing this actually gets the user, in their own words. Asked once at
--    intake (and once in place on the Path for goals made before it existed). One per goal; never
--    invented. fn_path returns it with the goal.
-- 2. A day laid out for today after its workday window has begun starts now (the next five-minute
--    mark), not at workday_start, and fits the user's capacity into the time actually left. Once the
--    window has closed, today gets no blocks at all: the plan's first real day is tomorrow.
-- 3. day_plans.pace_from: the local time this day's layout was made, when that was inside its window.
--    Pace (fn_pace here, and the app's own copy in src/lib/pace) never counts what was already past at
--    that moment, so a day is never "behind" for time that went by before the plan existed.
--    Existing days take it from their plan's start, where the plan was made that same day.

-- ─────────────────────────────────────────────────────────────────────────────
-- columns
-- ─────────────────────────────────────────────────────────────────────────────
alter table goals add column if not exists destination text;
alter table goals drop constraint if exists goals_destination_length;
alter table goals add constraint goals_destination_length
  check (destination is null or char_length(btrim(destination)) between 1 and 300);

alter table day_plans add column if not exists pace_from time;

update day_plans d
   set pace_from = (p.created_at at time zone d.timezone)::time
  from plans p
 where p.id = d.plan_id and d.pace_from is null
   and (p.created_at at time zone d.timezone)::date = d.local_date;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. fn_generate_day (13_pace.sql), plus: today's layout begins now when the window is underway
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
      delete from blocks where day_plan_id = d.id;
      update day_plans set pace_from = v_pace_from where id = d.id;
    else
      -- the window has closed: nothing is laid out again, and nothing already there counts as late
      update day_plans set pace_from = v_pace_from where id = d.id;
    end if;
  end if;

  -- 1. lay out blocks from capacity and the time left in the window
  if lay and not exists (select 1 from blocks where day_plan_id = d.id) then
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
-- 3. pace (13_pace.sql), never against time that had passed before the day was laid out
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_pace(p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); the_date date; tz text; now_local time; rest int[];
        total int := 0; done int := 0; expected numeric := 0; b record; closed timestamptz; pf time; st time;
begin
  select timezone into tz from profiles where id = uid;
  select rest_days into rest from user_settings where user_id = uid;
  the_date := coalesce(p_date, fn_local_date(uid));
  now_local := (now() at time zone coalesce(tz, 'UTC'))::time;
  select closed_at, pace_from into closed, pf from day_plans where user_id = uid and local_date = the_date;

  for b in
    select bl.id, bl.start_local, bl.end_local,
           count(t.id) as n, count(t.completed_at) as n_done
    from blocks bl
    join day_plans dp on dp.id = bl.day_plan_id and dp.local_date = the_date and dp.user_id = uid
    left join tasks t on t.block_id = bl.id and t.deferred_to is null
    where bl.kind <> 'break'
    group by bl.id, bl.start_local, bl.end_local
  loop
    -- a block that was over before the day was laid out never counts
    continue when pf is not null and b.end_local <= pf;
    st := greatest(b.start_local, coalesce(pf, b.start_local));
    total := total + b.n; done := done + b.n_done;
    expected := expected + b.n * case
      when now_local >= b.end_local then 1
      when now_local <= st then 0
      else extract(epoch from (now_local - st)) / nullif(extract(epoch from (b.end_local - st)),0)
    end;
  end loop;

  return jsonb_build_object('total', total, 'done', done, 'expected', round(expected),
                            'behind', greatest(0, round(expected)::int - done), 'as_of', now_local,
                            'closed', closed is not null,
                            'rest_day', extract(dow from the_date)::int = any(coalesce(rest, '{}')));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. fn_path (14_path_review.sql), plus the goal's id and destination
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_path()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl plans; g goals; today date := fn_local_date(uid);
begin
  select * into pl from plans where user_id = uid and is_active order by created_at desc limit 1;
  if pl.id is null then return jsonb_build_object('plan', null); end if;
  select * into g from goals where id = pl.goal_id;
  return jsonb_build_object(
    'goal', jsonb_build_object('id', g.id, 'title', g.title, 'why', g.why, 'destination', g.destination),
    'plan', jsonb_build_object('id', pl.id, 'summary', pl.summary, 'north_star', pl.north_star),
    'skills', pl.skills,
    'tracks', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'key', t.key, 'title', t.title, 'goal_line', t.goal_line, 'destination', _destination(t.key),
        'stages', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id, 'title', s.title, 'description', s.description, 'completed_at', s.completed_at,
            'rule', case when coalesce(array_length(s.requires_milestones, 1), 0) > 0 then 'milestones'
                         when s.requires_skill is not null then 'skill' else 'manual' end,
            'milestones', to_jsonb(coalesce(s.requires_milestones, '{}')),
            'skill', s.requires_skill,
            'skill_need', s.requires_skill_xp,
            'skill_have', case when s.requires_skill is not null
                               then (select coalesce(sum(amount), 0) from xp_ledger x where x.user_id = uid and x.skill = s.requires_skill) end
          ) order by s.position), '[]'::jsonb)
          from stages s where s.track_id = t.id)
      ) order by t.position), '[]'::jsonb)
      from tracks t where t.plan_id = pl.id),
    'milestones', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'title', m.title, 'detail', m.detail, 'skill', m.skill, 'target_label', m.target_label,
        'target_date', m.target_date, 'keystone', m.is_keystone, 'completed_at', m.completed_at,
        'xp', m.xp_value, 'tokens', m.token_value
      ) order by m.position), '[]'::jsonb)
      from milestones m where m.plan_id = pl.id),
    'week', (
      select coalesce(jsonb_object_agg(skill, xp), '{}'::jsonb)
      from (select skill, sum(amount)::int as xp from xp_ledger
             where user_id = uid and skill is not null and local_date > today - 7 group by skill) w)
  );
end $$;
