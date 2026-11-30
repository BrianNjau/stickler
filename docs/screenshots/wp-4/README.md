# WP4 + WP6 evidence

Web build (SDK 58) against the hosted project, headless Edge, 390 px.

- **You and Vault, three states, light and dark**: `you-{new,mid,high}-{light,dark}.png`,
  `vault-{new,mid,high}-{light,dark}.png` (design states, `?state=`), and `you-live-seeded.png`
  (a real account, every figure from `fn_player`).
- **One level-up and one trophy unlock on a seeded account**: `celebrate-1-level-up.png`,
  `celebrate-2-trophy.png`; `celebrate-3-reopened-no-replay.png` is the same account reloaded:
  nothing replays, and `fn_pending_celebrations` is empty on the server.
- **The crate under Reduce Motion** (distinct visual frames sampled on every animation frame while a
  crate opens, as in WP2.7): motion on 74 frames; Reduce Motion
  4 frames — closed, opening, open with the prize: discrete steps, nothing
  animates between them. `crate-motion.png`, `crate-reduce-motion.png`.
- **Claims are idempotent and the balance never goes negative**: `tests/rls/progression.test.ts`
  (a double-tapped claim with one id spends one token; four claims racing for one token, one wins;
  the ledger's running balance never dips below zero).
- **Interface fixes**: `audit-session.png` (vignette inside the safe area, one Snitch tile,
  labelled side actions), `audit-preflight-sheet.png` / `audit-capture-sheet.png` /
  `audit-park-sheet.png` (sheets ride above the keyboard and scroll).
