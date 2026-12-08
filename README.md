# London 2026 — family trip app

Hebrew, mobile-first PWA with the family's London schedule. Static files, no build step; served by GitHub Pages.

## Updating the schedule
Edit `data.json` on github.com (pencil icon) and commit. Change `version`, `updated` and `updatedNote` so phones show "the schedule was updated". Every phone picks it up the next time the app is opened with internet.

Status values: `booked`, `planned`, `optional`, `tobook`, `task`. Set `"skip": true` on an optional item to mark it "not doing" for everyone.

Do not put booking numbers, QR codes or ticket files here: the site is public.
