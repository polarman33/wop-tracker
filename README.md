# WOP TRACKER

Tracks who bought what from you, what they paid, and what they still owe. Desktop app (Windows/Mac), website, and phone
home-screen app, all on one Supabase database, with the same publish-and-auto-update system as Leafline.

**First time:** follow [SETUP.md](SETUP.md).
**Publishing an update:** double-click `PUSH_UPDATE.bat`.

## What it does (version 1.1.0)
* **Sales:** customer, one or more items (name, how many, price each), date, who sold it, notes, and an optional pay-by date.
  Paid in full / paid some / owes it all, and how (cash, e-transfer, card, other).
* **Payments:** add payments to a sale any time (or "Paid the rest"), remove one added by mistake.
  A sale can't be paid more than its total.
* **Home:** total owed to you, collected vs still owed vs overdue (coloured bar), this month's sales and money collected,
  who owes you, latest sales.
* **Sales:** any month, search names and items, filter by "still owes" / "paid" and by who sold it, with totals.
* **Stock:** every product (name, type like 22k / Cart, price, how many left), grouped by type, with running-low and
  out-of-stock flags and what it's all worth. Add one at a time or paste a whole list. Items picked from Stock in a
  sale come off the count automatically (and go back if the sale is edited or deleted); you can't sell more than you have.
* **Profits:** what each product costs you vs what you sell it for, and the profit you made this month, last month,
  this year or all time (sold for, cost, profit, profit %), per product. Each sale remembers the cost at the time, so
  changing a cost later doesn't rewrite old profits. Sales made before a cost was entered pick it up when you enter it.
* **People:** everyone who's bought from you, with what they bought, paid and owe; phone and notes.
* **Light and dark mode**, Leafline-style animations, works on phones and computers.
* Only the three members can see or change anything (row level security in Supabase).

## Folders
| | |
|---|---|
| `app/` | the app itself (HTML/CSS/JS). Used by the desktop app and copied to the website |
| `docs/` | the published website (made by `tools/build_web.js`, don't edit by hand) |
| `supabase/` | database setup, run in the Supabase SQL Editor (all the money maths and rules live here) |
| `main.js`, `preload.js`, `updater.js`, `mac_update.js` | the desktop app and its self-updater (same as Leafline's) |
| `.github/workflows/release.yml` | builds the Windows and Mac installers online when a new version is published |
| `tools/` | website build, icon maker, update-address helper, Mac signing step |
| `tests/` | `npm test` (updater, website build, the database rules on a real Postgres), and `fake_supabase.js` to try the app locally |
| `config.json` | Supabase address + publishable key (public values only) |

Live at **https://polarman33.github.io/wop-tracker/** (GitHub repository `polarman33/wop-tracker`, Supabase project `wop-tracker` in the "Wop Tracker" organization). The folder keeps the name `CG Budgeting`.
