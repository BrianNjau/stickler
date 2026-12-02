# Work packages for the coding agent

Read `PROJECT_BRIEF.md` first, then open `prototype/focus-strip.html` in a browser and use it for
ten minutes. That prototype is the behavioural spec; this file is the build order.

**Ground rules**
- TypeScript strict. No `any` crossing a module boundary.
- Nothing writes to `xp_ledger`, `token_ledger`, `user_badges` or `reward_claims` except the RPCs.
- Never trust `setInterval` for elapsed time. Timers derive from `focus_sessions.round_ends_at`.
- Every screen must work offline for the current day.
- Each package ends with: tests passing, `supabase db reset` clean, and a 60-second demo video/gif.

---

## WP0 — Repo and environment (half a day)
Expo SDK 54+ app with Expo Router, `react-native-web` enabled, TypeScript strict.

```
/app                     expo-router routes
/src/features/{today,path,character,rewards,onboarding,settings}
/src/lib/{supabase,timer,outbox,notifications,mascot}
/src/ui                  design system: tokens, Text, Button, Card, Pill, Sheet
/shared/types.ts         (provided)
/supabase/migrations     (provided)
/supabase/functions      (provided)
```
- `supabase init`, link a free project, run the four migrations, `supabase gen types typescript`.
- EAS build profiles for dev/preview/prod; web build to Vercel or Netlify.
- Env: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Service role keys live only in
  Edge Function secrets — if a service key ever appears in app code, the build should fail.

**Done when:** a signed-in user sees an empty Today screen on iOS, Android and web from one codebase.

---

## WP1 — Auth, profile, settings (1 day)
- Email magic link + Sign in with Apple + Google. Anonymous "try it" session that can upgrade later.
- On first launch capture: timezone (auto-detect, confirm), daily capacity, workday window, rest days.
- Settings screen writes `user_settings` (including `snitch_intensity` and `humour_level`).

**Done when:** deleting the app and signing back in restores everything; `handle_new_user` seeds
default rewards.

---

## WP2 — Goal intake → plan generation (2–3 days)
Wizard: (1) "What do you want, in your own words?" free text, (2) why it matters, (3) horizon,
(4) hours available and constraints, (5) generating screen with mascot banter, (6) review screen.

- Calls `generate-plan`. Show a skeleton path while it runs (8–20 s is normal).
- Review screen is **editable**: rename stages, delete or retime milestones, edit quest estimates,
  add their own quest items. Nothing is final until they tap "Start this plan".
- Handle `rate_limited` and `generation_failed` politely, with a retry and a "build it myself" path.
- Empty-goal fallback: three starter templates (exam, business, fitness) that write the same tables.

**Done when:** three testers with unrelated goals each get a plan they say they could follow this week.

---

## WP3 — Today screen and the timer — *the heart of the app*
Split into two packages, one PR each.

### WP3a — the live day ✅ (PR #7)
- Day generator (migration 09): blocks from `daily_capacity_minutes` and the workday window; the
  review block is filled first and is never empty; rescue only after a week of history, at most
  one a day. `fn_start_plan` makes "Start this plan" one transaction.
- Today on real data: tick/untick (`fn_complete_task` / `fn_uncomplete_task`) with the polish
  treatment; add, rename, reprioritise (long-press opens the task sheet), swipe to delete, split
  tasks ≥25 min into three steps (`fn_split_task`). The FAB adds a task to the current block or
  parks a tangent.
- Every write goes through a per-user outbox (persisted, replayed in order): optimistic, survives
  offline and restarts, rolls back when the server refuses. This is the *only* offline work in v1
  until WP5 (see below).
- Day strip: past read-only, tomorrow generated on demand.
- Not built: pull-to-refresh reroll — lint bans `RefreshControl` as a spinner (WP2.7). The forced
  regeneration path exists and is tested; it has no button yet.

### WP3b — the session engine (branch `wp/3b-session-engine`)
1. **The clock is server truth.** Remaining time is always `focus_sessions.round_ends_at` minus the
   server's now (measured from `fn_server_time` against the monotonic clock, so a changed device
   clock moves nothing). Intervals only re-render. Backgrounded, locked, killed or offline, the app
   lands where the session *should* be: each due round end / break end is replayed with the moment
   it was due (migration 10 anchors breaks and rounds to that moment, and every call is replay-safe).
2. Block run: pre-flight inspection into `fn_start_session` (+10 XP passed; skipping is allowed,
   logged, and starts the Snitch at 10% suspicion), rounds with breaks and auto-resume
   (`fn_end_round` / `fn_resume_round`), pause/resume (`fn_pause_session` / `fn_resume_round`),
   completion through `fn_complete_block` with the combo multiplier. Round-end chime and haptic
   respect the iOS silent switch and Settings → Sounds.
3. Local notifications for every round end and break end still to come, so they fire with the app
   closed; rescheduled on every change and cancelled when a round ends early (pause, stop, finish).
4. Accountability, as the prototype behaves: drift guard on `AppState` (≥5 s away while a round
   runs → asked on return; logged through `fn_log_interruption`); study-trip launchpad (a sanctioned
   resource is not a drift; ≥3 min asks for a recall receipt through `fn_log_receipt`); attention
   checks every 18–30 min (`attention_checks_on`); the snap-out protocol; urge surfing; tunnel
   vision. The Snitch's suspicion, REC bar and vignette move only on recorded events.
5. Session writes share the WP3a outbox: a round completed in airplane mode syncs on reconnect.
6. RLS: every client-writable table with a parent foreign key checks the parent is yours.

**Done when:** one full block from pre-flight to completion on a device, including backgrounding
mid-round, killing and reopening the app mid-round, and a notification firing with the app closed;
a round completed in airplane mode syncs on reconnect; `pnpm test:rls` is green on the hosted
project. (The same session on web within 2 seconds rides on Realtime on `focus_sessions`.)

---

## WP4 — Progression: XP, levels, skills, trophies (1–2 days)
- Player bar with level hex, rank names and XP bar; count-up animation on gain.
- Character screen: skill radar from `v_skill_xp`, lifetime stats, trophy cabinet from `badges` +
  `user_badges`, streak from `fn_streak`.
- Rank names are data (`ranks.ts`), one set per domain: software, exams, business, fitness, generic.
- Level-up modal with rays, confetti, chime. Respect `prefers-reduced-motion` / Reduce Motion.

**Done when:** XP shown in the app always equals `sum(xp_ledger.amount)`; completing the same task
twice offline then syncing grants XP once.

---

## WP5 — Offline and sync (2 days) — ⏸ deferred until after a week of real use
> Deferred. The WP3a outbox already keeps the current day's ticks, task edits, parks and every
> session write safe offline and replays them on reconnect. The full SQLite mirror below waits until
> a week of real use shows where the outbox falls short.

- `expo-sqlite` mirror of today's day plan, blocks, tasks, session, tangents.
- Outbox table (`OutboxItem` in shared/types) with exponential backoff; RPC calls carry their own
  idempotency via the ledger, so replaying is safe.
- Conflict rule: server wins for plan structure, client wins for completion timestamps.
- Banner: "Offline — your work is saved and will sync." Never block the timer on network.

**Done when:** airplane mode for a full day, then reconnect: every tick, drift and receipt lands
exactly once.

---

## WP6 — Rewards (1 day)
- Token balance from `v_token_balance`; crate button; `fn_open_crate`.
- Crate animation: shake → lid flies → prize card flips in, with haptics (`expo-haptics`) and sound.
- Reward editor. Defaults are seeded; users add their own.
- Nimbus insists they actually take the reward, and the app asks next session whether they did.

**Done when:** a crate open is a 4-second sequence that testers voluntarily repeat.

---

## WP7 — Mascot engine (1–2 days)
- `pickLine(persona, event, { domain, humourLevel })`: filter by domain (specific first, then
  universal), exclude anything in `line_history` inside its cooldown, weight-random the rest, then
  record it. Template variables: `{skill}`, `{xp}`, `{count}`, `{name}`.
- Nimbus: idle, focus, happy, sad (rain), cool (sunglasses at combo ≥3), sleep (10 min idle).
  Tap for a joke and a squish animation.
- Snitch: asleep / watch / angry, pupil tracks touch or pointer, suspicion meter, REC bar with
  hazard stripes while a session runs, "INFRACTION LOGGED" stamp on a confessed drift.
- `snitch_intensity = 0` mutes the Snitch entirely for users who find it stressful. Ship this.
- Animations: **react-native-svg + Reanimated for the characters, never Skia.** Expo Go doesn't bundle Skia. All motion goes through `useMotion()`, so each character resolves to a still frame under Reduce Motion. Lottie only if a designer supplies files.

**Done when:** 30 minutes of use produces no repeated line, and every line passes the PG rule.

*As built (WP7):*
- **One data file.** Every line lives in `src/content/lines.ts`, which is the one place to review the comedy. `supabase/migrations/15_mascot_lines.sql` is generated from it by `scripts/gen-lines-sql.ts`, and a test fails if the two drift apart.
- **The engine** (`src/lib/lines/engine.ts`) picks on the device. It records each pick locally and in `line_history`, which seeds the device history so cooldowns follow the user across devices.
- **Cooldowns:** a line can't repeat within the last 20 picks of its event, nor inside its own `cooldown_minutes`. When every line is cooling down, the engine uses the one shown longest ago.
- **Humour tiers:**
  - level 0 (Plain) hears only short, plain lines;
  - levels 1–3 add Light, Silly and Absurd in turn.
- **Snitch off:** every Snitch event is spoken by Nimbus instead, in Nimbus's own words. No Nimbus line mentions the Snitch.
- **Tests** (`tests/unit/lines.test.ts`) cover:
  - banned language;
  - domain words in untagged lines;
  - coverage: at least 8 lines for each frequent pair at every humour level;
  - 30 simulated minutes with zero repeats, across 280 runs.

---

## WP8 — Pace keeper, catch-up and end-of-day (1–2 days)
- **Pace is computed on the client** from the day already loaded (`src/lib/pace/model.ts`, the same
  sum as `fn_pace`). `fn_pace` is **not polled**: it is a cross-check, called only on app
  foreground, on block (or sprint) start and end, and on task completion. *(Changed in WP8: the
  original 60-second poll burned battery and calls for a number that barely moves.)*
- `behind >= 3` → Snitch banner (Nimbus when the Snitch is off) with the pace bar and a 20-minute
  recovery sprint on the highest-priority unfinished task. One tap starts it as a **real session**
  through the WP3b engine (`fn_start_session` with `p_minutes` / `p_task`), not a separate timer.
- Local notifications, planned ahead so they fire with the app closed:
  - "behind pace": at most 2 a day, edge-triggered (a second only after catching back up), and only
    inside the workday window;
  - end-of-day sweep: exactly one, 30 minutes after the user's workday ends, capped at 21:00 local;
  - nothing on a rest day, nothing once the day is complete or called, nothing with notifications off.
  - Round-end alerts are WP3b's. **Block-start reminders were dropped**: on an abandoned day they would
    be a stream, which this package exists to prevent.
- Sweep sheet: top three unfinished tasks, a 15-minute sprint (a real session), "move to tomorrow"
  (each, or all; they land in the next working day ahead of the rotation: `fn_defer_tasks`), or
  "call it a day" (`fn_close_day`) without guilt and without penalty.
- Server-side backup nudge (P3): pg_cron hourly → Edge Function → Expo Push for users who have not
  opened the app and are behind. Only build this after retention data says it is needed.

**Done when:** a deliberately abandoned day produces exactly one catch-up nudge and one sweep, never
a stream of them, and a rest day produces none (`tests/unit/pace.test.ts` simulates both).

---

## WP9 — The day that includes your life (2–3 days)
**Not a commute calculator.** It is a personal assistant that knows the day holds real-world obligations: getting home, cooking, the gym, an errand, collecting someone. Study time is whatever is left once those are honoured. Its job is to show that arithmetic before the user commits to something impossible, and to offer a way out rather than a verdict.

- **Commitments are first-class.**
  - A commitment is a fixed-time, non-study block (`block_kind` 'commitment'): "home by 18:30", "cooking 19:00–19:45", "gym 17:30".
  - It has an optional place (`blocks.place_id`) and an optional duration; a moment like "home by" has none.
  - It earns no XP, holds no tasks and starts no session.
  - It never counts as unfinished work, never appears in the sweep, and is never something the user is behind on.
  - It consumes capacity, and that is all.
- **Travel is derived, not declared.**
  - Between consecutive placed items at different places, the gap holds a `commute_legs` row and a `commute` block that arrives in time. The day starts at the user's default origin.
  - "I need to be at X by 09:00" is a commitment at X: its leg is derived like any other.
  - A leg's length comes from, in order:
    1. a traffic-aware figure (opt-in);
    2. the user's own time for that route (`travel_times`, either way round);
    3. their default (`user_settings.default_travel_minutes`).
- **The assistant moment.** Adding a commitment refits the study blocks around it and its travel (`fn_add_commitment`), then says what it cost: "study now ends at 18:20, forty minutes are gone". Adding a task says whether the day still holds it. Either way, two one-tap options follow: drop the lowest-priority task, or move it to tomorrow.
- **Free by default, billable when asked.**
  - Commitments, derived legs and the user's own travel times are on by default, and free.
  - Only Google's traffic-aware lookups sit behind `commute_assist_on`, which is off until the user turns it on.
  - A missing key, a spent quota or a failed call falls back to the user's own time. Nothing stops a day generating or a block starting.
- **Google, when it is on.**
  - Google's Routes API (`computeRoutes`, `TRAFFIC_AWARE`), with no Places autocomplete. The Directions API is Legacy, and a new Cloud project cannot enable it. Places are saved by hand: a label, plus "use where I am" (expo-location) or a pasted pin.
  - The request carries a departure time. A past departure is asked at the same time a week on, because traffic is weekly.
  - The traffic-aware duration is used when there is one. Otherwise it is the free-flow time plus a stated 25% buffer, and the UI says which.
  - The cache is shared: 3-decimal cells, mode, a 15-minute departure bucket and a 24-hour TTL. The bucket is keyed on the departure implied by the user's own time, so a Google figure never moves its own key.
  - `MAX_CALLS_PER_USER_PER_DAY = 8`. Every lookup is logged in `travel_lookups`.
  - `commute-check` runs once on day open, and on demand.
- **The verdict** (`fn_feasibility`):
  - **fits:** green, one line.
  - **tight:** amber, "That holds, but with nothing spare. One interruption and the evening wins."
  - **not_possible:** red, with `fn_suggest_cuts` behind a single button that moves them to tomorrow.
- **The learned numbers, honestly.** The weekly review's rule applies: a factor only from 20 timed tasks. Below that, it says it doesn't know yet.
- **The voice.** All copy is line-engine data (`commitment_*`, `feasibility_*`, `learned_*`), Nimbus only. The Snitch has no jurisdiction over a commitment:
  - he has no lines for these events;
  - the engine never picks him one (`SNITCH_HAS_NO_SAY`);
  - no session, and so no suspicion, REC bar or infraction, can start on a commitment or a journey.
- **The real end of the day.** When the last leg home leaves before the workday window closes, `day_plans.usable_end` records it. The WP8 sweep and the nudges follow it.

**Done when:**
- a 45-minute drive plus three hours of tasks in a three-hour window is reported as not possible, with cuts that make it fit;
- adding an evening commitment to a full day shows the cost and both one-tap options;
- an identical second check is served from the cache with no API call;
- a quota-exhausted run falls back cleanly;
- a real Nairobi route at a morning and an evening departure shows different durations.

---

## WP10 — Path screen and weekly review (1–2 days)
- Path screen: tracks, stages, "You are here", milestone timeline, progress per track.
- Manual stage completion for the human ones; automatic via `fn_autocomplete_stages`.
- Weekly review (Sunday): hours logged, tasks done vs planned, skills neglected, milestones moved,
  and one adjustment offer ("your estimates were 40% optimistic — shall I rescale next week?").

**Done when:** a user who finishes a keystone milestone sees the stage tick itself and gets a
level-up-grade celebration.

*As built (WP10):*
- The Path opens on the two Endgame destinations: the role that pays like a founder, and the build that means you don't need one. Every plan track feeds one of them, by its key.
- Keystones tick their stages server-side (`fn_complete_milestone` → `fn_autocomplete_stages`). Stages that no rule can judge are ticked by hand (`fn_complete_stage`).
- A stage celebration (`StageComplete`) sits one grade above a level-up.
- The learned `pace_factor` counts only tasks ticked during a session on their block, since the last rescale. It offers a number only from 20 timed tasks.
- `fn_apply_rescale` applies the factor once a week and starts the count again.
- `tests/rls/grants.test.ts` requires every database function to be declared CLIENT, POLICY or INTERNAL.

---

## WP11 — The ready state (1 day)
A deletion package. The app stops looking like a work in progress.

- **No previews or demo surfaces exist in the app at all.** Gone: the `?state=` design previews (Today, Path, Vault, You), `?mascots=tour|grid`, `?roundSeconds`, the `/kit` screen, the Today dev panel and "Replay intro (dev)". Unknown addresses land on a designed not-found screen.
- **`scripts/check-release.mjs` keeps them out**, in CI before and after the web build. It fails on:
  - a preview, demo or kit route or file;
  - a search param outside the allowlist (`email`, `fallback`, `replan`);
  - `router.setParams`;
  - `__DEV__` in a route or screen;
  - placeholder copy.
  
  On the release bundle it also fails on preview route chunks, preview route-table entries and preview-only strings.
- **A new account holds only what the user and their plan make.**
  - The Path shows the plan's own tracks and north star, with no preset "Track A · Job / Track B · Business" and no fixed intro line.
  - No rewards are seeded; the Vault offers ideas the user adds themselves (migration 16).
  - Starter templates stay, because the user explicitly picks one.
- **Test hygiene:** test accounts delete themselves (`fn_delete_account`), so hosted runs leave nothing behind.

**Done when:** a release build has no reachable preview; a fresh account from sign-up to its first day shows no demo content; and the check fails on a reintroduced preview route.

## WP7.1 — The comedy rewrite (1 day)
The line library rewritten to the brief: Family Guy without the cursing, with some Rick and Morty.

- **The content rule protects one target: the user's worth.** No line may call the user lazy, stupid, hopeless, pathetic or a failure, shame them, wish them harm, or curse. Anything else may be as dark, nihilistic or unhinged as the joke needs: the universe, the task, the app, Nimbus, the Snitch.
  - The test bans judgement words only in a sentence that addresses the user, and tests itself on fixtures: attacks it must catch, and bleak lines it must let through.
- **Craft, enforced where a test can:**
  - no exclamation marks;
  - nothing from motivational stationery;
  - no task-name puns;
  - deadpan non-sequiturs, overcommitment, anticlimax, light fourth wall.
- **The dial is real.**
  - Plain is short status lines.
  - Silly is the default (`user_settings.humour_level` defaults to 2).
  - Unhinged is the multiverse and the tribunal.
  - From level 2 up, the engine leans towards the user's own tier (`OWN_TIER_LEAN`).
- **Unchanged:** the same line count in every situation, the same cooldowns, and the database copy generated from the file (`17_lines_comedy.sql`).

**Done when:** the no-repeat and content tests pass with the narrowed rule, and the PR shows twenty lines per mascot per tier.

## WP11.1 — Generated files, the session screen, the destination, a day that starts now (1 day)
- **Generated files are verified in CI.** `pnpm check:generated` (scripts/check-generated.ts) regenerates each file and fails if the committed copy differs by a single line:
  - `shared/database.types.ts`, from the linked project;
  - the line-library migration;
  - the root doc mirrors.
  
  It fails rather than skips when it cannot generate. CI needs the `SUPABASE_ACCESS_TOKEN` secret and the `SUPABASE_PROJECT_ID` variable.
- **A mascot line never squeezes the session screen.**
  - The ring, Pause and × have fixed sizes from the screen alone (`src/features/session/layout.ts`).
  - The line clamps to its box and expands on a tap.
  - Tested at the largest text size with the longest line in the library.
- **The destination.** `goals.destination` holds what finishing gets the user, in their own words.
  - It is asked at intake (step 2), with examples offered and free text accepted.
  - It is shown at the top of the Path, with each track's progress toward it.
  - Goals without one are asked once, in place, on the Path; nothing is invented.
- **A day generated after its window has started begins now** (migration 18).
  - The capacity is fitted into the time left; after the window closes, today has no blocks.
  - Pace (`fn_pace` and the app) never counts blocks that were past when the day was laid out (`day_plans.pace_from`).

**Done when:** the check fails on a stale file; the layout test passes at the largest text size; a fresh mid-morning account has a sane day with no behind-pace banner; and the destination is captured at intake, rendered on the Path, and asked in place on an existing account.

---

## Testing and quality gates
- **Unit:** level curve, rotation scoring, pace and feasibility maths, line picker cooldowns.
- **Database:** pgTAP or SQL fixtures for every RPC, including double-call idempotency and RLS
  (user A must never read user B — write the failing test first).
- **E2E:** Maestro flows — onboard → plan → start block → complete round → drift → receipt → crate.
- **Manual device matrix:** iOS + Android, low-end Android especially; background/kill/restore.
- **Accessibility:** dynamic type, VoiceOver labels on every control, contrast ≥4.5:1, honour Reduce
  Motion (the whole app must be usable with animations off).

## Analytics events to emit from day one
`signup`, `goal_created`, `plan_generated`, `plan_edited`, `day_generated`, `block_started`,
`round_completed`, `block_completed`, `drift_logged`, `receipt_logged`, `snap_out_used`,
`crate_opened`, `catchup_shown`, `catchup_accepted`, `sweep_shown`, `feasibility_verdict`,
`plan_regenerated`, `day_completed`, `streak_broken`.

The three numbers that decide whether this app works: **D7 retention**, **blocks started per active
day**, and **share of started blocks that finish clean**. Everything else is decoration.
