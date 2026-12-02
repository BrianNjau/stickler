# WP11.1 evidence

The screenshots and `walkthrough.log` come from a **release** web build (`expo export --platform web`) running against the hosted project. The browser's timezone was set to one where it was about 10:56 in the morning.

| File | What it shows |
|---|---|
| `01-intake-destination.png` | **Intake step 2 of 5:** "What does finishing this actually get you?", with free text and the example chips. The walk tapped an example, then replaced it with its own words. |
| `02-today-mid-morning.png` | **A fresh account that started its plan at 10:58.** Today begins at 11:00, not 08:00, and shows no behind-pace banner. `fn_pace` reports 0 behind. |
| `03-path-destination.png` | **The destination at the top of the Path,** in the user's words, with the track feeding into it and its progress. |
| `04-path-existing-asked.png` | **An existing account whose goal has no destination,** asked once, in place, at the top of the Path. Nothing is filled in for it. |
| `05-path-existing-answered.png` | The same account after answering: the question is gone, the destination card is there, and it stays after a reload. |
| `walkthrough.log` | Every check in the walk, with the day's blocks and pace as stored on hosted. |
| `check-generated-stale.log` | **The CI generated-files check failing** on deliberately stale files: one changed line in the types, the empty types file WP11 merged, a line library edited without regenerating, and missing credentials (it fails rather than skips). It passes once they are restored. |

`tests/rls/dayStart.test.ts` generates a day early morning, mid-morning, late afternoon and after the window closes. It does this by setting the account's timezone so the local time *now* is the hour under test.

`tests/unit/sessionLayout.test.ts` is the layout test at the largest text size with the longest line in the library.

These are web captures. Device behaviour, including Dynamic Type, is covered by the checklist in the PR.
