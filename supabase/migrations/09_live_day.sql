-- WP3a — the live day.
--
-- 1. fn_generate_day lays the day out from the user's capacity and workday window instead of a
--    fixed 170-minute template: daily_capacity_minutes of work (review included, breaks not),
--    starting at workday_start and never past workday_end.
-- 2. The review block is filled first and is never empty: it borrows a practice quest when there is
--    nothing to review, and falls back to a plain recall task when the library has neither.
-- 3. Rescue means something: a skill is "neglected" only once the account has a week of history and
--    that skill's 7-day XP is genuinely low (under half the in-play average). At most one rescue
--    task a day. A new account gets none.
-- 4. A forced regeneration (a new plan, or "deal again") re-lays an untouched day; a day with any
--    progress keeps its blocks and only redraws the unfinished quests. Tasks the user wrote stay.
-- 5. fn_start_plan: "Start this plan" as one transaction (it was a dozen writes that could half-fail).
-- 6. fn_split_task and fn_park_tangent, idempotent on client-minted ids so a queued write that is
--    replayed after a reconnect lands once.
-- 7. RLS: a task may only be written into one of your own blocks, and a block into one of your own
--    days. The old policies checked user_id alone, so A could file a row (as A) under B's block.

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. the neglected skill
-- ─────────────────────────────────────────────────────────────────────────────
drop function if exists fn_neglected_skill(uuid, uuid);

create or replace function fn_neglected_skill(p_user uuid, p_plan uuid, p_date date default null)
returns text language sql stable security definer set search_path = public as $$
  with d as (select coalesce(p_date, fn_local_date(p_user)) as today),
  history as (select min(local_date) as first_day from xp_ledger where user_id = p_user),
  -- skills in play: those of the next three unfinished milestones
  in_play as (
    select distinct m.skill from (
      select skill from milestones
       where user_id = p_user and plan_id = p_plan and completed_at is null and skill is not null
       order by position limit 3) m),
  scored as (
    select ip.skill, coalesce(sum(x.amount), 0)::numeric as xp7
      from in_play ip
      left join xp_ledger x on x.user_id = p_user and x.skill = ip.skill
                           and x.local_date > (select today from d) - 7
                           and x.local_date <= (select today from d)
     group by ip.skill)
  select s.skill
    from scored s, history h, d
   where h.first_day is not null and h.first_day <= d.today - 7      -- a week of history
     and (select count(*) from scored) >= 2                         -- something to compare with
     and s.xp7 < 0.5 * (select avg(xp7) from scored)                -- genuinely behind the others
   order by s.xp7, s.skill
   limit 1;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1, 2, 4. the day
-- ─────────────────────────────────────────────────────────────────────────────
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
      -- keep the day's shape; redraw only unfinished quests (a quest with a ticked part stays)
      delete from tasks t using blocks bl
       where bl.id = t.block_id and bl.day_plan_id = d.id
         and t.completed_at is null and t.quest_item_id is not null
         and not exists (select 1 from tasks c where c.parent_task_id = t.id and c.completed_at is not null);
    else
      -- an untouched day is laid out again; tasks the user wrote themselves are carried over
      select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'priority', t.priority,
                                                   'minutes', t.estimate_minutes, 'skill', t.skill) order by bl.position, t.position), '[]')
        into kept
        from tasks t join blocks bl on bl.id = t.block_id
       where bl.day_plan_id = d.id and t.quest_item_id is null and t.parent_task_id is null;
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

  -- 4. carried-over tasks the user wrote go into the first study block, after the quests
  if jsonb_array_length(kept) > 0 then
    select id into target from blocks where day_plan_id = d.id and kind not in ('break', 'review') order by position limit 1;
    if target is null then select id into target from blocks where day_plan_id = d.id order by position limit 1; end if;
    insert into tasks (block_id, user_id, title, priority, estimate_minutes, skill, position)
    select target, uid, e->>'title', (e->>'priority')::task_priority, (e->>'minutes')::int, e->>'skill',
           100 + (ord)::int
      from jsonb_array_elements(kept) with ordinality as x(e, ord);
  end if;

  update day_plans set generated_at = now(), generator = 'rotation', plan_id = coalesce(pl.id, plan_id)
   where id = d.id returning * into d;
  return d;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. "Start this plan", atomically
-- ─────────────────────────────────────────────────────────────────────────────
-- p_edits (all optional):
--   { "milestones": [{ "id", "title", "target_label", "deleted" }],
--     "stages":     [{ "id", "title", "requires_milestones": [uuid], "deleted" }],
--     "quests":     [{ "id"?, "title", "skill", "kind", "estimate_minutes", "deleted" }] }   -- no id = new
-- Applies the review edits, makes this the one active plan (older plans stay as history with their
-- quests retired) and lays out today and tomorrow. One transaction: it all lands or none of it does.
create or replace function fn_start_plan(p_plan uuid, p_edits jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl plans; e jsonb; live uuid[]; today day_plans; tomorrow day_plans;
        added int := 0;
begin
  select * into pl from plans where id = p_plan and user_id = uid;
  if pl.id is null then raise exception 'plan not found'; end if;

  for e in select * from jsonb_array_elements(coalesce(p_edits->'milestones', '[]'::jsonb)) loop
    if coalesce((e->>'deleted')::boolean, false) then
      delete from milestones where id = (e->>'id')::uuid and plan_id = p_plan and user_id = uid;
    else
      update milestones
         set title = coalesce(nullif(trim(e->>'title'), ''), 'Untitled milestone'),
             target_label = nullif(trim(e->>'target_label'), '')
       where id = (e->>'id')::uuid and plan_id = p_plan and user_id = uid;
    end if;
  end loop;
  select coalesce(array_agg(id), '{}') into live from milestones where plan_id = p_plan and user_id = uid;

  for e in select * from jsonb_array_elements(coalesce(p_edits->'stages', '[]'::jsonb)) loop
    if coalesce((e->>'deleted')::boolean, false) then
      delete from stages s using tracks t
       where s.id = (e->>'id')::uuid and s.track_id = t.id and t.plan_id = p_plan and s.user_id = uid;
    else
      update stages s
         set title = coalesce(nullif(trim(e->>'title'), ''), 'Untitled stage'),
             requires_milestones = coalesce((select array_agg(m::uuid) from jsonb_array_elements_text(coalesce(e->'requires_milestones', '[]'::jsonb)) m
                                              where m::uuid = any(live)), '{}')
        from tracks t
       where s.id = (e->>'id')::uuid and s.track_id = t.id and t.plan_id = p_plan and s.user_id = uid;
    end if;
  end loop;

  for e in select * from jsonb_array_elements(coalesce(p_edits->'quests', '[]'::jsonb)) loop
    if e->>'id' is null then
      if not coalesce((e->>'deleted')::boolean, false) and coalesce(trim(e->>'title'), '') <> '' then
        insert into quest_items (user_id, plan_id, title, skill, kind, estimate_minutes, default_priority, source, retired_at)
        values (uid, p_plan, trim(e->>'title'), e->>'skill', (e->>'kind')::quest_kind,
                least(240, greatest(5, coalesce((e->>'estimate_minutes')::int, 20))),
                (case when least(240, greatest(5, coalesce((e->>'estimate_minutes')::int, 20))) >= 30 then 'main' else 'side' end)::task_priority,
                'user', null);
        added := added + 1;
      end if;
    elsif coalesce((e->>'deleted')::boolean, false) then
      delete from quest_items where id = (e->>'id')::uuid and plan_id = p_plan and user_id = uid;
    else
      update quest_items
         set title = coalesce(nullif(trim(e->>'title'), ''), title),
             estimate_minutes = least(240, greatest(5, coalesce((e->>'estimate_minutes')::int, estimate_minutes)))
       where id = (e->>'id')::uuid and plan_id = p_plan and user_id = uid;
    end if;
  end loop;

  -- drafts are created retired; starting the plan brings its library into rotation and retires the rest
  update quest_items set retired_at = null where plan_id = p_plan and user_id = uid;
  update quest_items set retired_at = now() where user_id = uid and plan_id <> p_plan and retired_at is null;
  update plans set is_active = (id = p_plan) where user_id = uid and is_active is distinct from (id = p_plan);

  today := fn_generate_day(null, true);
  tomorrow := fn_generate_day(today.local_date + 1, true);
  return jsonb_build_object('today', today.local_date, 'tomorrow', tomorrow.local_date, 'quests_added', added);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. split and park, safe to replay
-- ─────────────────────────────────────────────────────────────────────────────
-- p_parts: exactly three { id, title, minutes, priority }; ids are minted by the client. The original
-- row becomes the middle part (it keeps the quest link, so coverage still counts) and the other two
-- are inserted around it as its children. Replaying a split that already happened returns its parts.
create or replace function fn_split_task(p_task uuid, p_parts jsonb)
returns setof tasks language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t tasks; p0 jsonb; p1 jsonb; p2 jsonb;
begin
  if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) <> 3 then raise exception 'three parts expected'; end if;
  p0 := p_parts->0; p1 := p_parts->1; p2 := p_parts->2;

  select * into t from tasks where id = p_task and user_id = uid for update;
  if t.id is null then raise exception 'task not found'; end if;

  if exists (select 1 from tasks where id = (p0->>'id')::uuid and parent_task_id = t.id and user_id = uid) then
    return query select * from tasks where id = t.id or parent_task_id = t.id order by position;
    return;
  end if;
  if t.completed_at is not null or t.parent_task_id is not null
     or exists (select 1 from tasks c where c.parent_task_id = t.id) then
    raise exception 'task cannot be split';
  end if;

  update tasks set position = position + 2 where block_id = t.block_id and user_id = uid and position > t.position;

  insert into tasks (id, block_id, user_id, title, priority, estimate_minutes, skill, parent_task_id, position)
  values ((p0->>'id')::uuid, t.block_id, uid, left(p0->>'title', 200), (p0->>'priority')::task_priority,
          (p0->>'minutes')::int, t.skill, t.id, t.position);
  update tasks set title = left(p1->>'title', 200), priority = (p1->>'priority')::task_priority,
                   estimate_minutes = (p1->>'minutes')::int, position = t.position + 1
   where id = t.id;
  insert into tasks (id, block_id, user_id, title, priority, estimate_minutes, skill, parent_task_id, position)
  values ((p2->>'id')::uuid, t.block_id, uid, left(p2->>'title', 200), (p2->>'priority')::task_priority,
          (p2->>'minutes')::int, t.skill, t.id, t.position + 2);

  return query select * from tasks where id = t.id or parent_task_id = t.id order by position;
end $$;

-- p_id is minted by the client, so a replayed park lands (and pays its 2 XP) once.
create or replace function fn_park_tangent(p_body text, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tid uuid := coalesce(p_id, gen_random_uuid()); xp int;
begin
  if coalesce(trim(p_body), '') = '' then raise exception 'empty tangent'; end if;
  insert into tangents (id, user_id, body) values (tid, uid, left(trim(p_body), 500)) on conflict (id) do nothing;
  if not exists (select 1 from tangents where id = tid and user_id = uid) then raise exception 'tangent not found'; end if;
  xp := _award_xp(uid, 2, 'park', null, 'park:' || tid::text);
  return jsonb_build_object('xp', xp, 'id', tid);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. tasks and blocks hang off your own day only
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "own blocks" on blocks;
create policy "own blocks" on blocks for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid()
              and exists (select 1 from day_plans d where d.id = day_plan_id and d.user_id = auth.uid()));

drop policy if exists "own tasks" on tasks;
create policy "own tasks" on tasks for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid()
              and exists (select 1 from blocks b where b.id = block_id and b.user_id = auth.uid()));
