# WP7 evidence

These were captured from the web build against the hosted project, each with a fresh anonymous account.

| File | What it shows |
|---|---|
| `mascots-every-mood.gif` | **Nimbus through all six moods** (idle, focus, happy, sad with falling rain, cool in sunglasses, asleep with drifting z's), then **the Snitch through all three** (asleep, watching, angry). The Snitch's eye follows the pointer, and a tap on Nimbus squishes it and brings a joke. The stage is `/character?mascots=tour`. |
| `mascots-grid.png`, `mascots-reduced-motion.png` | Every mood at once, plus the REC bar's hazard tape (`/character?mascots=grid`). **Distinct frames in 3 s: 24 with motion, 1 under Reduce Motion.** Rain, z's, hover, blinks, the LED, the angry shake and the crawling tape all resolve to one still frame. |
| `snitch-on-session.png` | The control: with the Snitch on, a running session has the REC bar, the hazard tape, the viewfinder vignette and the Snitch's tile. |
| `snitch-off-*.png` | **`snitch_intensity = 0`: no trace of the Snitch.** Covers Today (the behind-pace banner in Nimbus's words, with Nimbus sad), the Path, the Vault, You, the weekly review, and a running session (no REC bar, no tape, no vignette, Nimbus speaking). |

The scan behind the last two rows looks on each screen for a rendered Snitch drawing, and in the text and accessibility labels for any of: "Snitch", "REC", "Under observation", "Suspicion" or "Infraction". With the Snitch on it finds him on Today, the Path and the session. With him off it finds nothing.

Settings still has **The Snitch** dial (without his picture), so he can be switched back on. Notifications are covered by `tests/unit/notifications.test.ts`: with the Snitch off, no alert or nudge is in his voice.

These are web captures. Device behaviour is covered by the checklist in the PR.
