-- WP11 — the ready state. A new account holds only what the user and their own plan put there.
--
-- 1. handle_new_user no longer seeds six rewards the user never chose. The Vault starts empty, with
--    an honest empty state and the same ideas offered as one-tap suggestions the user adds themselves.
--    (Existing accounts keep the rewards they have.)
-- 2. fn_delete_account: a signed-in user deletes their own account and everything in it (every table
--    that references auth.users cascades). The test suites call it in their teardown, so a test run
--    no longer leaves anonymous accounts behind in a hosted project; it is also what an in-app
--    "delete my account" needs.

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)));
  insert into user_settings (user_id) values (new.id);
  insert into user_stats (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;

-- Only ever the caller's own account.
create or replace function fn_delete_account() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = uid;
end $$;
revoke execute on function fn_delete_account() from public, anon;
grant execute on function fn_delete_account() to authenticated;
