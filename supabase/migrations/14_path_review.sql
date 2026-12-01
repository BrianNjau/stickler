-- WP10 — the Path screen and the weekly review.
--
-- 1. Stages: a stage finishes once (_finish_stage), pays 300 XP and 5 tokens, and records a 'stage'
--    celebration, a grade above a level-up. fn_autocomplete_stages finishes the stages whose rule is
--    met (their milestones are done, or the skill has the XP). fn_complete_stage is for the stages a
--    machine can't judge (no rule): the user says so. fn_complete_milestone is idempotent and says
--    which stages it ticked.
-- 2. fn_path: everything the Path screen shows, in one read. Each track feeds one of the two Endgame
--    destinations: 'role' (the job that pays like a founder) or 'build' (no employer needed).
-- 3. The weekly review: fn_weekly_review (hours, tasks done against planned, neglected skills,
--    milestones done and slipped, and the pace offer). The learned pace counts only tasks timed in a
--    session since the last rescale, and only once there are 20 of them; fn_apply_rescale applies it
--    to the library once per week and starts the count again.
-- 4. Grants: fn_function_grants lists every function with who may execute it, for the permanent
--    grants test; the remaining internal helpers are revoked from clients.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. stages
-- ─────────────────────────────────────────────────────────────────────────────
alter table celebrations drop constraint if exists celebrations_kind_check;
alter table celebrations add constraint celebrations_kind_check check (kind in ('level', 'badge', 'stage'));

-- Which Endgame destination a track feeds.
create or replace function _destination(p_key text) returns text language sql immutable as $$
  select case when lower(coalesce(p_key, '')) in ('independence', 'indie', 'revenue', 'business', 'build', 'product', 'customers', 'income')
              then 'build' else 'role' end;
$$;

-- The one place a stage is finished. False: it already was.
create or replace function _finish_stage(p_user uuid, p_stage uuid, p_how text) returns boolean
language plpgsql security definer set search_path = public as $$
declare st stages; tr tracks; done int; total int;
begin
  update stages set completed_at = now() where id = p_stage and user_id = p_user and completed_at is null returning * into st;
  if st.id is null then return false; end if;
  select * into tr from tracks where id = st.track_id;
  select count(*) filter (where completed_at is not null), count(*) into done, total from stages where track_id = st.track_id;
  perform _award_xp(p_user, 300, 'stage', null, 'stage:' || st.id::text);
  perform _award_tokens(p_user, 5, 'endgame stage', 'stage:' || st.id::text);
  insert into celebrations (user_id, kind, key, payload)
  values (p_user, 'stage', 'stage:' || st.id::text,
          jsonb_build_object('stage', st.title, 'track', tr.title, 'destination', _destination(tr.key),
                             'how', p_how, 'xp', 300, 'tokens', 5, 'done', done, 'of', total))
  on conflict (user_id, key) do nothing;
  return true;
end $$;

create or replace function fn_autocomplete_stages(p_user uuid default auth.uid())
returns int language plpgsql security definer set search_path = public as $$
declare st stages; n int := 0; ok boolean;
begin
  for st in select * from stages where user_id = p_user and completed_at is null order by track_id, position loop
    ok := false;
    if coalesce(array_length(st.requires_milestones, 1), 0) > 0 then
      select not exists (select 1 from milestones m where m.id = any(st.requires_milestones) and m.completed_at is null) into ok;
    elsif st.requires_skill is not null then
      select coalesce((select sum(amount) from xp_ledger where user_id = p_user and skill = st.requires_skill), 0) >= coalesce(st.requires_skill_xp, 0)
        into ok;
    end if;
    if ok and _finish_stage(p_user, st.id, 'auto') then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function fn_complete_milestone(p_milestone uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m milestones; uid uuid := auth.uid(); open_before uuid[];
begin
  select * into m from milestones where id = p_milestone and user_id = uid for update;
  if m.id is null then raise exception 'milestone not found'; end if;
  if m.completed_at is not null then return jsonb_build_object('xp', 0, 'already', true, 'stages', '[]'::jsonb); end if;
  update milestones set completed_at = now() where id = p_milestone;
  perform _award_xp(uid, m.xp_value, 'milestone', m.skill, 'milestone:' || p_milestone::text);
  perform _award_tokens(uid, m.token_value, 'milestone', 'milestone:' || p_milestone::text);
  select coalesce(array_agg(id), '{}') into open_before from stages where user_id = uid and completed_at is null;
  perform fn_autocomplete_stages(uid);
  return jsonb_build_object(
    'xp', m.xp_value, 'keystone', m.is_keystone,
    'stages', (select coalesce(jsonb_agg(title order by position), '[]') from stages where id = any(open_before) and completed_at is not null),
    'badges', fn_check_badges(uid));
end $$;

-- A stage no rule can judge ("Offer in hand"): the user ticks it. A stage with a rule ticks itself.
create or replace function fn_complete_stage(p_stage uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st stages;
begin
  select * into st from stages where id = p_stage and user_id = uid;
  if st.id is null then raise exception 'stage not found'; end if;
  if coalesce(array_length(st.requires_milestones, 1), 0) > 0 or st.requires_skill is not null then
    raise exception 'this stage ticks itself';
  end if;
  if not _finish_stage(uid, p_stage, 'manual') then return jsonb_build_object('xp', 0, 'already', true); end if;
  return jsonb_build_object('xp', 300, 'tokens', 5, 'badges', fn_check_badges(uid));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. the Path
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_path()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl plans; g goals; today date := fn_local_date(uid);
begin
  select * into pl from plans where user_id = uid and is_active order by created_at desc limit 1;
  if pl.id is null then return jsonb_build_object('plan', null); end if;
  select * into g from goals where id = pl.goal_id;
  return jsonb_build_object(
    'goal', jsonb_build_object('title', g.title, 'why', g.why),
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. the weekly review and the learned pace
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists pace_adjustments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  week_start  date not null,                          -- the ISO week (Monday) it was applied in
  factor      numeric(4,2) not null,
  quests      int not null default 0,
  applied_at  timestamptz not null default now(),
  unique (user_id, week_start)
);
alter table pace_adjustments enable row level security;
drop policy if exists "own adjustments" on pace_adjustments;
create policy "own adjustments" on pace_adjustments for select using (user_id = auth.uid());   -- written by fn_apply_rescale only

-- What the timed history supports: tasks timed in a session (actual and estimate both known) since
-- the last rescale, at most the last 30. A factor only from 20 of them: fewer is guessing.
create or replace function _pace_history(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with since as (select coalesce(max(applied_at), '-infinity'::timestamptz) as t from pace_adjustments where user_id = p_user),
  timed as (
    select actual_minutes::numeric / estimate_minutes as r
      from tasks, since
     where user_id = p_user and completed_at is not null and completed_at > since.t
       and actual_minutes is not null and estimate_minutes is not null and estimate_minutes > 0
     order by completed_at desc limit 30)
  select jsonb_build_object(
    'timed', (select count(*) from timed),
    'needed', 20,
    'factor', case when (select count(*) from timed) >= 20
                   then (select least(3.0, greatest(0.5, round(percentile_cont(0.5) within group (order by r)::numeric, 2))) from timed) end);
$$;

-- The learned pace_factor (used by feasibility) moves only once the history supports it.
create or replace function fn_learn_pace(p_user uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare f numeric := (_pace_history(p_user)->>'factor')::numeric;
begin
  if f is not null then update user_settings set pace_factor = f where user_id = p_user; end if;
  return f;
end $$;

create or replace function fn_weekly_review(p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); d date; first date; pl plans; rest int[]; hist jsonb; skills jsonb; avg_xp numeric; n_skills int;
begin
  d := coalesce(p_date, fn_local_date(uid));
  first := d - 6;
  select rest_days into rest from user_settings where user_id = uid;
  select * into pl from plans where user_id = uid and is_active order by created_at desc limit 1;
  hist := _pace_history(uid);

  -- the plan's skills, with this week's XP; "neglected" is under half the average (two or more skills)
  with ps as (select e->>'key' as key, coalesce(e->>'label', e->>'key') as label from jsonb_array_elements(coalesce(pl.skills, '[]'::jsonb)) e),
  wk as (select skill, sum(amount)::int as xp from xp_ledger where user_id = uid and skill is not null and local_date between first and d group by skill)
  select jsonb_agg(jsonb_build_object('key', ps.key, 'label', ps.label, 'xp', coalesce(wk.xp, 0)) order by coalesce(wk.xp, 0), ps.label),
         avg(coalesce(wk.xp, 0)), count(*)
    into skills, avg_xp, n_skills
    from ps left join wk on wk.skill = ps.key;

  return jsonb_build_object(
    'from', first, 'to', d,
    'rest_day', extract(dow from d)::int = any(coalesce(rest, '{0}')),
    'focus_minutes', (select coalesce(sum((meta->>'minutes')::int), 0) from xp_ledger
                       where user_id = uid and reason = 'round' and local_date between first and d),
    'tasks_planned', (select count(*) from tasks t join blocks b on b.id = t.block_id join day_plans dp on dp.id = b.day_plan_id
                       where dp.user_id = uid and dp.local_date between first and d and t.deferred_to is null),
    'tasks_done', (select count(*) from tasks t join blocks b on b.id = t.block_id join day_plans dp on dp.id = b.day_plan_id
                    where dp.user_id = uid and dp.local_date between first and d and t.deferred_to is null and t.completed_at is not null),
    'skills', coalesce(skills, '[]'::jsonb),
    'neglected', case when n_skills >= 2 and avg_xp > 0
                      then (select coalesce(jsonb_agg(s->'label'), '[]'::jsonb) from jsonb_array_elements(skills) s where (s->>'xp')::numeric < 0.5 * avg_xp)
                      else '[]'::jsonb end,
    'milestones_done', (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'keystone', is_keystone) order by completed_at), '[]'::jsonb)
                          from milestones where user_id = uid and plan_id = pl.id and completed_at is not null
                           and (completed_at at time zone coalesce((select timezone from profiles where id = uid), 'UTC'))::date between first and d),
    'milestones_slipped', (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'target', target_date) order by target_date), '[]'::jsonb)
                             from milestones where user_id = uid and plan_id = pl.id and completed_at is null and target_date is not null and target_date < d),
    'pace', hist || jsonb_build_object(
      'applied', exists (select 1 from pace_adjustments where user_id = uid and week_start = date_trunc('week', d)::date))
  );
end $$;

-- One tap: scale the library's estimates by the learned factor, once a week, and start counting again.
create or replace function fn_apply_rescale(p_date date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d date; f numeric; pl plans; n int := 0; wk date;
begin
  d := coalesce(p_date, fn_local_date(uid));
  wk := date_trunc('week', d)::date;
  if exists (select 1 from pace_adjustments where user_id = uid and week_start = wk) then
    return (select jsonb_build_object('already', true, 'factor', factor, 'quests', quests) from pace_adjustments where user_id = uid and week_start = wk);
  end if;
  f := (_pace_history(uid)->>'factor')::numeric;
  if f is null then raise exception 'not enough history to rescale'; end if;
  if abs(f - 1) < 0.1 then raise exception 'estimates are already close enough'; end if;
  select * into pl from plans where user_id = uid and is_active order by created_at desc limit 1;
  perform pg_advisory_xact_lock(hashtext('rescale:' || uid::text));
  insert into pace_adjustments (user_id, week_start, factor) values (uid, wk, f) on conflict (user_id, week_start) do nothing;
  if not found then
    return (select jsonb_build_object('already', true, 'factor', factor, 'quests', quests) from pace_adjustments where user_id = uid and week_start = wk);
  end if;
  update quest_items set estimate_minutes = least(240, greatest(5, (round(estimate_minutes * f / 5) * 5)::int))
   where user_id = uid and plan_id = pl.id and retired_at is null;
  get diagnostics n = row_count;
  update pace_adjustments set quests = n where user_id = uid and week_start = wk;
  -- the estimates now carry the pace; feasibility starts from 1 again
  update user_settings set pace_factor = 1.00 where user_id = uid;
  return jsonb_build_object('factor', f, 'quests', n);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. grants
-- ─────────────────────────────────────────────────────────────────────────────
-- Every function in public, with who may execute it. For the permanent grants test (tests/rls).
create or replace function fn_function_grants()
returns table (name text, args text, anon boolean, authenticated boolean, definer boolean)
language sql stable set search_path = public as $$
  select p.proname::text, pg_get_function_identity_arguments(p.oid),
         has_function_privilege('anon', p.oid, 'EXECUTE'),
         has_function_privilege('authenticated', p.oid, 'EXECUTE'),
         p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend dep where dep.objid = p.oid and dep.deptype = 'e')
   order by 1, 2;
$$;
revoke execute on function fn_function_grants() from public, anon;
grant execute on function fn_function_grants() to authenticated;

-- Internal: called only by the RPCs (which run as the owner), by triggers, or by nothing a client
-- needs. A client must not be able to call any of them.
revoke execute on function _destination(text)                    from public, anon, authenticated;
revoke execute on function _finish_stage(uuid, uuid, text)       from public, anon, authenticated;
revoke execute on function _pace_history(uuid)                   from public, anon, authenticated;
revoke execute on function _acted_at(timestamptz)                from public, anon, authenticated;
revoke execute on function _xp_for_level(int)                    from public, anon, authenticated;
revoke execute on function fn_level(int)                         from public, anon, authenticated;
revoke execute on function handle_new_user()                     from public, anon, authenticated;
revoke execute on function set_updated_at()                      from public, anon, authenticated;
