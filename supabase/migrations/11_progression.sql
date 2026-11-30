-- WP4 + WP6 — the payoff loop.
--
-- Every figure is derived from the ledgers, never stored: XP, level, XP to the next level,
-- per-skill totals, streak, trophy eligibility and the token balance are all sums over xp_ledger /
-- token_ledger, read through security-invoker views and RPCs. No counter columns are added.
--
-- 1. The progression views run as the caller (security_invoker), so RLS applies to them. They ran
--    as their owner, which bypassed RLS: any signed-in user could read every user's totals.
-- 2. Trophy rules are evaluated over the ledger only. Focus time comes from round awards (each now
--    records its minutes); the best combo from block awards (each records its combo). The
--    user_stats counters are no longer consulted for any trophy.
-- 3. Celebrations: a level crossed by an award, and each trophy unlocked, is recorded once as an
--    event (not a figure) at the moment it happens. The app shows each and acknowledges it, so a
--    reopened screen — or a second device — never replays it.
-- 4. fn_player: everything the You screen shows, in one derived read.
-- 5. fn_open_crate is idempotent on a client-minted claim id and serialised per user, so a
--    double-tapped claim spends one token and the balance can never go negative.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. views obey RLS
-- ─────────────────────────────────────────────────────────────────────────────
alter view v_xp_totals set (security_invoker = true);
alter view v_skill_xp set (security_invoker = true);
alter view v_token_balance set (security_invoker = true);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. celebrations (events, written only by the functions below)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists celebrations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  kind        text not null check (kind in ('level', 'badge')),
  key         text not null,                     -- 'level:5' | 'badge:first_block' — once per user, ever
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  unique (user_id, key)
);
create index if not exists celebrations_unseen on celebrations (user_id, created_at) where seen_at is null;
alter table celebrations enable row level security;
drop policy if exists "read own celebrations" on celebrations;
create policy "read own celebrations" on celebrations for select using (user_id = auth.uid());
-- no insert/update/delete policies: only the SECURITY DEFINER functions here write it.

create or replace function _xp_for_level(p_level int) returns int language sql immutable as $$
  select (100 * (greatest(p_level, 1) - 1) * greatest(p_level, 1) / 2)::int;
$$;

-- The one place XP is granted. A grant that carries the total across a level boundary records the
-- level-up, there and then, from the award itself.
create or replace function _award_xp(p_user uuid, p_amount int, p_reason xp_reason, p_skill text, p_key text, p_meta jsonb default '{}')
returns int language plpgsql security definer set search_path = public as $$
declare before int; lv_before int; lv_after int;
begin
  perform pg_advisory_xact_lock(hashtext('xp:' || p_user::text));
  select coalesce(sum(amount), 0) into before from xp_ledger where user_id = p_user;
  insert into xp_ledger (user_id, amount, reason, skill, local_date, idempotency_key, meta)
  values (p_user, p_amount, p_reason, p_skill, fn_local_date(p_user), p_key, p_meta)
  on conflict (user_id, idempotency_key) do nothing;
  if not found then return 0; end if;
  perform _ensure_stats(p_user);
  update user_stats set last_active_on = fn_local_date(p_user), updated_at = now() where user_id = p_user;

  lv_before := fn_level(before);
  lv_after := fn_level(before + p_amount);
  if lv_after > lv_before then
    insert into celebrations (user_id, kind, key, payload)
    values (p_user, 'level', 'level:' || lv_after,
            jsonb_build_object('from', lv_before, 'to', lv_after, 'xp', before + p_amount, 'reason', p_reason))
    on conflict (user_id, key) do nothing;
  end if;
  return p_amount;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. trophies, from the ledger
-- ─────────────────────────────────────────────────────────────────────────────
-- Focus minutes: the minutes recorded on each round award (older rounds: the session's round length).
create or replace function _focus_minutes(p_user uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(coalesce((x.meta->>'minutes')::int, fs.round_minutes, 0)), 0)::int
    from xp_ledger x
    left join focus_sessions fs on fs.id::text = split_part(x.idempotency_key, ':', 2) and fs.user_id = x.user_id
   where x.user_id = p_user and x.reason = 'round';
$$;

-- The best combo any block has paid at.
create or replace function _max_combo(p_user uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce(max((meta->>'combo')::int), 0) from xp_ledger where user_id = p_user and reason = 'block';
$$;

create or replace function fn_check_badges(p_user uuid default auth.uid())
returns text[] language plpgsql security definer set search_path = public as $$
declare b badges; got text[] := '{}'; ok boolean; v int;
begin
  for b in select * from badges order by position loop
    if exists (select 1 from user_badges ub where ub.user_id = p_user and ub.badge_key = b.key) then continue; end if;
    case b.rule->>'type'
      when 'count' then
        select count(*) into v from xp_ledger where user_id = p_user and reason = (b.rule->>'reason')::xp_reason;
      when 'streak' then
        v := fn_streak(p_user);
      when 'focus_hours' then
        v := _focus_minutes(p_user) / 60;
      when 'combo' then
        v := _max_combo(p_user);
      when 'milestones' then
        select count(*) into v
          from xp_ledger x
          join milestones m on m.id::text = split_part(x.idempotency_key, ':', 2) and m.user_id = x.user_id
         where x.user_id = p_user and x.reason = 'milestone'
           and (not coalesce((b.rule->>'keystone')::boolean, false) or m.is_keystone);
      else v := 0;
    end case;
    ok := v >= coalesce((b.rule->>'gte')::int, 1);
    if ok then
      insert into user_badges (user_id, badge_key) values (p_user, b.key) on conflict do nothing;
      if found then
        insert into celebrations (user_id, kind, key, payload)
        values (p_user, 'badge', 'badge:' || b.key,
                jsonb_build_object('key', b.key, 'title', b.title, 'description', b.description, 'xp', b.xp_bonus))
        on conflict (user_id, key) do nothing;
        perform _award_xp(p_user, b.xp_bonus, 'badge', null, 'badge:' || b.key);
        got := got || b.key;
      end if;
    end if;
  end loop;
  return got;
end $$;

-- Round awards now record their minutes (otherwise identical to 10_session_engine.sql).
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

  perform _award_xp(uid, 15, 'round', b.skill, 'round:' || p_session::text || ':' || s.round_index::text,
                    jsonb_build_object('minutes', s.round_minutes));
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

-- What the app has not shown yet, oldest first; and "shown" — never shown again, on any device.
create or replace function fn_pending_celebrations()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'payload', payload, 'created_at', created_at)
                            order by created_at, kind desc), '[]'::jsonb)
    from celebrations where user_id = auth.uid() and seen_at is null;
$$;

create or replace function fn_ack_celebrations(p_ids uuid[])
returns int language sql security definer set search_path = public as $$
  with done as (
    update celebrations set seen_at = now()
     where user_id = auth.uid() and id = any(p_ids) and seen_at is null
    returning 1)
  select count(*)::int from done;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. the You screen, derived
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function fn_player()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); total int; lv int; pl plans;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select coalesce(sum(amount), 0)::int into total from xp_ledger where user_id = uid;
  lv := fn_level(total);
  select * into pl from plans where user_id = uid and is_active order by created_at desc limit 1;

  return jsonb_build_object(
    'xp', total,
    'xp_today', (select coalesce(sum(amount), 0)::int from xp_ledger where user_id = uid and local_date = fn_local_date(uid)),
    'level', lv,
    'level_floor', _xp_for_level(lv),
    'level_next', _xp_for_level(lv + 1),
    'streak', fn_streak(uid),
    'tokens', (select coalesce(sum(amount), 0)::int from token_ledger where user_id = uid),
    'focus_minutes', _focus_minutes(uid),
    'best_combo', _max_combo(uid),
    'blocks', (select count(*)::int from xp_ledger where user_id = uid and reason = 'block'),
    'clean_blocks', (select count(*)::int from xp_ledger where user_id = uid and reason = 'clean_block'),
    'receipts', (select count(*)::int from xp_ledger where user_id = uid and reason = 'receipt'),
    -- the plan's skills (0 XP included, so a neglected one shows) and any other skill the ledger knows
    'skills', (
      with plan_skills as (
        select s->>'key' as key, coalesce(s->>'label', s->>'key') as label, ord
          from jsonb_array_elements(coalesce(pl.skills, '[]'::jsonb)) with ordinality as t(s, ord)),
      ledger as (
        select skill as key, sum(amount)::int as xp,
               coalesce(sum(amount) filter (where local_date > fn_local_date(uid) - 7), 0)::int as xp_7d
          from xp_ledger where user_id = uid and skill is not null group by skill),
      merged as (
        select ps.key, ps.label, ps.ord, coalesce(l.xp, 0) as xp, coalesce(l.xp_7d, 0) as xp_7d
          from plan_skills ps left join ledger l on l.key = ps.key
        union all
        select l.key, l.key, 1000, l.xp, l.xp_7d from ledger l where not exists (select 1 from plan_skills ps where ps.key = l.key))
      select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'xp', xp, 'xp_7d', xp_7d) order by ord, key), '[]'::jsonb)
        from merged),
    'badges', (
      select coalesce(jsonb_agg(jsonb_build_object('key', b.key, 'title', b.title, 'description', b.description,
                                                   'xp', b.xp_bonus, 'earned_on', ub.earned_on) order by b.position), '[]'::jsonb)
        from badges b left join user_badges ub on ub.badge_key = b.key and ub.user_id = uid)
  );
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. the crate
-- ─────────────────────────────────────────────────────────────────────────────
drop function if exists fn_open_crate();
-- p_id is minted by the client per opening: a double tap, a retry, a replay all return the same
-- claim and spend one token. Openings are serialised per user, so the balance is checked and spent
-- atomically and can never go below zero.
create or replace function fn_open_crate(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); bal int; r rewards; c reward_claims;
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext('crate:' || uid::text));

  select * into c from reward_claims where id = p_id;
  if c.id is not null then
    if c.user_id <> uid then raise exception 'claim not found'; end if;
    return jsonb_build_object('id', c.id, 'reward', c.label, 'reward_id', c.reward_id, 'already', true,
                              'tokens_left', (select coalesce(sum(amount), 0)::int from token_ledger where user_id = uid));
  end if;

  select coalesce(sum(amount), 0)::int into bal from token_ledger where user_id = uid;
  if bal < 1 then raise exception 'no tokens'; end if;

  -- weighted draw: the smallest −ln(u)/w wins (an exponential race)
  select * into r from rewards where user_id = uid and is_active
   order by -ln(greatest(random(), 1e-12)) / greatest(weight, 1) limit 1;
  if r.id is null then raise exception 'no rewards configured'; end if;

  perform _award_tokens(uid, -1, 'crate opened', 'crate:' || p_id::text);
  insert into reward_claims (id, user_id, reward_id, label, tokens_spent) values (p_id, uid, r.id, r.label, 1);
  return jsonb_build_object('id', p_id, 'reward', r.label, 'reward_id', r.id, 'tokens_left', bal - 1);
end $$;

-- Rewards are the user's own to write (RLS "own rewards"); keep the labels sane.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rewards_label_length') then
    alter table rewards add constraint rewards_label_length check (char_length(trim(label)) between 1 and 120);
  end if;
end $$;
