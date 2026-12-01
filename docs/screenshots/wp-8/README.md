# WP8 evidence

These were recorded from the web build against the hosted project, each with a fresh anonymous account. The account's timezone was chosen so that the default 08:00 day was already behind.

| File | What it shows |
|---|---|
| `banner-to-recovery-sprint.gif` | Behind pace by 4: the Snitch banner and the pace bar. One tap on **Run a 20-minute recovery sprint** opens the session screen as a real session: *Sprint · 20 min · one task*, with the most important unfinished task as the mission. |
| `banner.png`, `recovery-sprint.png` | The first and last frames. |
| `sweep-sheet.gif` | The workday ended more than 30 minutes ago, so the sweep sheet opens. The user moves one task to tomorrow, then calls it a day; Nimbus says so without guilt. |
| `sweep.png` | The sheet: the top three unfinished tasks, each with a 15-minute sprint or **Tomorrow**, then **Move all** and **Call it a day**. |

Each recording was checked against the server:
- the sprint is a `focus_sessions` row with `rounds_planned = 1`, `round_minutes = 20` and `sprint_task` set;
- the sweep closed today's `day_plans` row and moved exactly one task.

These are web captures. Device behaviour is covered by the checklist in the PR: the keyboard, the notch and home indicator, and Dynamic Type.
