-- WP9 — the day that includes your life, part 3.
--
-- 1. A break block can still be timed (it always could, for its 20 XP): only a commitment or a
--    journey is refused a session.
-- 2. Traffic-aware travel times are opt-in all the way down. With commute_assist_on turned off, the next time the day's travel is laid out every leg
-- goes back to the user's own times (their route time, or their default): a Google figure never
-- outlives the setting that allowed it.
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

  -- a figure commute-check fetched is kept while its leg still exists, and while traffic-aware
  -- lookups are on: turned off, every leg goes back to the user's own times
  select coalesce(jsonb_agg(jsonb_build_object('f', from_place_id, 't', to_place_id, 'a', arrive_local::text,
                                               's', duration_s, 'src', source, 'st', static_s, 'b', buffer_s, 'at', checked_at)), '[]')
    into old from commute_legs where day_plan_id = p_day and source in ('traffic', 'static') and st.commute_assist_on;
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
revoke execute on function _derive_travel(uuid) from public, anon, authenticated;

create or replace function fn_start_session(p_block uuid, p_preflight boolean default false, p_intent text default null,
                                            p_skipped boolean default false, p_id uuid default null, p_at timestamptz default null,
                                            p_minutes int default null, p_task uuid default null)
returns focus_sessions language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from blocks where id = p_block and user_id = auth.uid() and kind::text in ('commitment', 'commute')) then
    raise exception 'not a focus block: commitments and travel are not timed or watched';
  end if;
  return _start_session_inner(p_block, p_preflight, p_intent, p_skipped, p_id, p_at, p_minutes, p_task);
end $$;
