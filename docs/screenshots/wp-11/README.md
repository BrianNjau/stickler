# WP11 evidence

These were captured from a **release** web build (`expo export --platform web`) against the hosted project.

| File | What it shows |
|---|---|
| `release-kit-not-found.png` | `/kit` in the release build: the designed not-found screen. The same is true of `/preview`, `/demo`, `/playground`, `/storybook`, `/gallery` and `/(tabs)/kit`. The old query switches (`/?state=populated`, `/?state=empty&roundSeconds=5`, `/path?state=preview`, `/path?state=late`, `/character?mascots=tour`, `/character?mascots=grid`, `/character?state=high`, `/rewards?state=high`) now do nothing: each shows the real screen, with no fixture content. |
| `walk-01-intro.png` … `walk-12-you.png` | **A fresh account, from the first launch to a generated day.** The steps: intro, sign-in ("Try a day without an account"), the goal (typed: *Pass my driving theory test in March*), why (skipped), horizon, hours, the starter-shape picker (the user picks one), the review, *Start this plan*, then Today, the Path, the Vault and You. Every step was scanned for demo content: preset tracks ("Track A", "Track B", "Two tracks, one destination"), fixture names and tasks, kit and preview text, "coming soon", "(dev)". **None found.** |
| `check-release-reintroduced.log` | **The release check failing** on a deliberately reintroduced `/kit` route and a `?state=` switch in the You screen. It fails on the source (2 problems) and on the release bundle (4: the route chunk and the route table as well), then passes again once they're reverted. |

After the walk, the account's own rows:
- **goals:** the one the user typed;
- **tracks:** only the chosen starter's;
- **rewards:** 0;
- **XP and token rows:** 0.

The account then deleted itself (`fn_delete_account`).

These are web captures. Device behaviour is covered by the checklist in the PR.
