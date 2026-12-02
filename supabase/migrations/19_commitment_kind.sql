-- WP9 — the day that includes your life, part 1: the commitment block kind.
--
-- A commitment is a fixed-time, non-study item ("home by 18:30", "cooking 19:00–19:45", "gym 17:30"),
-- with an optional place and duration. It consumes capacity and that is all: no XP, no tasks, no
-- pace, no sweep, no Snitch.
--
-- On its own, because Postgres will not use a new enum value in the transaction that adds it:
-- 20_the_day_with_your_life.sql builds on it.
alter type block_kind add value if not exists 'commitment';
