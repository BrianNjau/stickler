-- The internal helpers are not an API.
--
-- Supabase grants EXECUTE on every new public function to anon and authenticated, so each helper
-- below was callable straight from a client: any signed-in account (an anonymous one included)
-- could call _award_xp / _award_tokens with any amount and any user id, award badges and
-- celebrations to someone else, rewrite another user's learned pace, or tick another user's stages.
-- That broke the rule that only the SECURITY DEFINER RPCs ever write XP, tokens or badges.
--
-- Every caller of these helpers is itself SECURITY DEFINER (it runs as the function owner), so
-- revoking the client grants changes nothing for the RPCs the app uses. fn_streak stays callable:
-- it runs as the caller, so RLS already limits it to the caller's own ledger.

revoke execute on function _award_xp(uuid, int, xp_reason, text, text, jsonb) from public, anon, authenticated;
revoke execute on function _award_tokens(uuid, int, text, text)               from public, anon, authenticated;
revoke execute on function _ensure_stats(uuid)                                 from public, anon, authenticated;
revoke execute on function _focus_minutes(uuid)                                from public, anon, authenticated;
revoke execute on function _max_combo(uuid)                                    from public, anon, authenticated;
revoke execute on function fn_check_badges(uuid)                               from public, anon, authenticated;
revoke execute on function fn_learn_pace(uuid)                                 from public, anon, authenticated;
revoke execute on function fn_autocomplete_stages(uuid)                        from public, anon, authenticated;
revoke execute on function fn_neglected_skill(uuid, uuid, date)                from public, anon, authenticated;
