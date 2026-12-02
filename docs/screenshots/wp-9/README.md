# WP9 evidence

The UI screenshots come from a **release** web build (`expo export --platform web`) running against the hosted project. The browser's timezone was set so the local time was about 09:00.

| File | What it shows |
|---|---|
| `01-today-around-your-work.png` | Today with the day's fixed points. "At the office" by 10:30 has its drive derived from home: 40 min, "your time for this route". The verdict sits below. |
| `02-add-dinner.png` | Adding "Cooking", 19:00–19:45, at Home. |
| `03-what-it-costs.png` | **The assistant moment.** Study now wraps up at 18:20, and 55 minutes are gone. The drive home from the office leaves at 18:20. Both one-tap options are offered: drop the lowest-priority task, or move it to tomorrow. |
| `04-today-with-dinner.png` | The day after "move it to tomorrow": the drive home is derived 18:20–19:00 from the user's own route time, then dinner. |
| `05-doesnt-fit.png` | A day loaded past what it can hold. The verdict is red, with the cuts behind one button. |
| `06-after-the-cuts.png` | One tap later, the day fits. |
| `07-settings-places.png` | Places and travel: saved places, the usual travel time, and the Google opt-in, which is off by default. |
| `walkthrough.log` | Every check in the UI walk. |
| `commitments-rls.log` | `tests/rls/commitments.test.ts` on hosted. It includes **the 45-minute drive plus three hours of tasks in a three-hour window**: not possible (180 needed, 120 available), then the cuts, then it fits (80 of 120). It also covers the Snitch's lack of jurisdiction, enforced by the server. |
| `commute-check.log` | The deployed `commute-check`:<br>• off by default, it looks nothing up;<br>• with no key, it falls back to the user's own time;<br>• **a cached route is served twice with no API call**;<br>• **with the day's quota spent, it falls back cleanly**, and the day keeps its leg and verdict. |

The live Nairobi route (07:30 vs 17:30) needs `GOOGLE_MAPS_API_KEY` set in the project's Edge Function secrets. See the PR.

These are web captures. Device behaviour is covered by the checklist in the PR.
