-- WP9 — the day that includes your life, part 5: commute-check moves to Google's Routes API
-- (computeRoutes, traffic-aware). The Directions API is Legacy and a new Cloud project cannot enable
-- it: the first live run with a new key was refused on every call, and the log could not say why.
-- travel_lookups.detail now records Google's answer when it says no ("403 PERMISSION_DENIED: …"),
-- so a refused lookup is diagnosable from the table, not guessed at.
alter table travel_lookups add column if not exists detail text;
