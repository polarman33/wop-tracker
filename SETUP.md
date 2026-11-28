# WOP TRACKER: setup (about 30 minutes, $0)

Tracks who bought what from you: the customer's name (and phone / notes if you like), the items, how many, the price,
whether they paid in full, paid some, or owe it all, every payment after that, and when the rest is due. Home shows the
total you're owed, who owes you, and what's overdue.

It's its own app, completely separate from Leafline (its own folder, its own Supabase project, its own GitHub
repository). It updates the same way Leafline does:

| | What it is | Updates |
|---|---|---|
| **Desktop app** (Windows / Mac) | installer from GitHub > Releases | updates itself every time it opens |
| **Website** | `https://polarman33.github.io/wop-tracker/` | always the newest version |
| **Phone app** | the website, added to the home screen | same as the website |

All three show the same data, from your new Supabase project, for you, Omar and Akbar.

---

## Step 1 · Make the Supabase project (5 minutes)
1. Go to https://supabase.com and make the new account. Click **New project**. Name it `wop-tracker`, pick a strong
   database password (save it somewhere; the app never needs it), choose the region closest to you, and click **Create**.
2. When it's ready: **SQL Editor > New query**. Open `supabase\01_setup.sql` from this folder, copy everything, paste,
   click **Run**. It says `WOP TRACKER database installed (with Stock)`.
   *(If you already ran an older copy of this file, just run the new one again: it's safe and adds what's missing,
   like Stock.)*

## Step 2 · Stop strangers from making accounts (1 minute)
**Authentication > Sign In / Providers** (or **Authentication > Settings**): turn **off** "Allow new users to sign up".
Only the logins you make yourself in step 3 can sign in. (Even if someone got a login, they'd see nothing: the data
is locked to the members list.)

## Step 3 · Make the three logins (3 minutes)
**Authentication > Users > Add user > Create new user**, three times:

| Email | Password |
|---|---|
| `yourname@cgbudgeting.app` | pick one |
| `omar@cgbudgeting.app` | pick one |
| `akbar@cgbudgeting.app` | pick one |

Tick **Auto Confirm User** each time. These emails are never emailed; people just type `omar` (or their own name) and
the password to sign in. Everyone can change their password later in **Settings** inside the app.

Then **SQL Editor > New query**, paste everything from `supabase\02_add_members.sql`, **Run**. It lists the three names.

## Step 4 · Connect the app to the database (2 minutes)
1. In Supabase: **Project Settings > API Keys** (or **Settings > API**). Copy:
   * the **Project URL** (looks like `https://abcdefghijklmnop.supabase.co`, also shown under **Project Settings > Data API**)
   * the **Publishable key** (starts with `sb_publishable_`). If you only see "anon public", that one is fine too.
   * **Never** the secret (service role) key. The publish tool refuses to send it.
2. Open `config.json` in this folder and paste them in:
   ```json
   "supabaseUrl": "https://abcdefghijklmnop.supabase.co",
   "publishableKey": "sb_publishable_....",
   ```
   (`currency` is CAD; change it to `USD` etc. if you want.)

## Step 5 · Make the GitHub home (5 minutes)
1. On https://github.com click **+ > New repository**. Name it `wop-tracker`, choose **Public**, do **not** tick
   "Add a README", click **Create repository**.
   *Public is needed for the free website. The code is public but the data is not: it's in Supabase behind the logins.*
2. Double-click **`SETUP_GITHUB.bat`** and type your GitHub username.

## Step 6 · Publish (5 minutes the first time)
1. Double-click **`PUSH_UPDATE.bat`**. The first time, Windows asks you to sign in to GitHub: do that.
2. It uploads the website and starts building the desktop installers online (about 8 minutes for Windows, about 15 for Mac).

## Step 7 · Turn the website on (1 minute)
GitHub > your `wop-tracker` repository > **Settings > Pages**. Under **Build and deployment**: Source = **Deploy from a
branch**, Branch = **main**, folder **/docs**, **Save**. After a minute it shows the address. Open it and sign in.

## Step 8 · Phones and computers
* **iPhone:** open the address in **Safari** > **Share** > **Add to Home Screen** > **Add**. Open it from the new icon.
* **Android:** open it in Chrome > menu > **Install app**.
* **Desktop:** GitHub > repository > **Releases** > newest one > download `Wop-Tracker-Setup-1.0.0.exe` (Windows) or the
  `.dmg` (Mac: `arm64` for M1 and newer, `x64` for Intel) and install it. The first time on a Mac: **System Settings >
  Privacy & Security > Open Anyway**.

---

## How to use it
* **New sale:** who bought it (type a new name, or pick someone from before), the items (name, how many, price each;
  "Add another item" for more), then **Paid in full / Paid some / Owes it all**, how they paid, and optionally a
  **pay-by date**. Item names you've used before are suggested, with their last price filled in.
* **Tap a sale** to see its items and payments, **add a payment** (or **Paid the rest**), remove a payment that was
  added by mistake, edit the sale, or delete it.
* **People:** everyone who has bought from you, what they've bought, paid and still owe. Tap someone to add a phone
  number or notes, see all their sales, or start a new sale for them.
* **Stock:** everything you have, grouped by type, with the price and how many are left (green, amber "running low" at
  3 or fewer, red "out of stock"), plus how many items you have in total and what they're worth.
  * **Paste a list** adds them all at once, one product per line: `Dragonfruit blue razz - 22k - $30 - 22`
    (name - type - price - how many; the type and how many are optional). You see a preview first; lines it can't read
    are shown in red. Pasting a product that's already there updates its price and adds to (or replaces) its count.
  * **Add** adds one product. Tap a product to change its price or count (the - / + buttons), sell it, or delete it.
  * In **New sale**, start typing an item and pick it from the suggestions: it fills in the price and takes it off the
    count when the sale is saved. Editing or deleting the sale puts it back. The app won't let you sell more than
    you have. Items typed in by hand (not from Stock) still work, they just don't change any count.
* **Profits:** put **what you pay** (cost) next to **what you sell it for** on each product (tap it in Stock, or add
  `cost $20` to a line when you paste a list: `Dragonfruit blue razz - 22k - $30 - 22 - cost $20`).
  The Profits tab then shows what you made this month, last month, this year or all time (sold for, cost, profit,
  profit %), per product, plus **Cost vs price** for every product and what your stock would make if it all sold.
  * **One price for a whole type:** tap **Set price** on a type's heading in Stock (like `2.5k`) and type what you
    pay and what you sell it for. Every product of that type gets it, and new products of that type fill it in by
    themselves, so a pasted line can be just `Blue razz ice - 2.5k - 10` (10 in stock at the 2.5k price).
  * Each sale remembers the cost at the time it was made, so changing a cost later doesn't change old profits.
    Sales made before you entered a cost pick it up when you enter it.
  * Items typed into a sale by hand (not picked from Stock) have no cost, so they're listed but not counted.
* A sale is **overdue** when its pay-by date has passed and it isn't fully paid. It shows in red.
* The database won't let a sale be paid more than its total, and saves each sale all at once (never half).

## Every time you want to push an update
Same as Leafline: get the new files into this folder, double-click **`PUSH_UPDATE.bat`**, type a short note.
* **Website and phones** update within about a minute (they reload themselves when opened or brought back).
* **Desktop apps** update the next time they open. They only get a new version when `version` in `package.json` goes
  up (bump it for desktop changes; website-only changes don't need it).
* Database changes: when `supabase\01_setup.sql` changes, run it again in the SQL Editor (it's safe to run again and
  keeps all your data). Do this **before** pushing the app update that needs it.

**Check for updates:** in the app, **Settings > App & updates**.

## Trying it without Supabase (for testing)
`node tests\fake_supabase.js` runs the website at http://127.0.0.1:5610/ on a local copy of the real database rules
(logins `james`, `omar`, `akbar`, password `test1234`). Nothing is saved when you close it.
`npm test` runs the automatic checks.

## The look
`app\style.css` holds the whole look: colours at the top (paid green, owed amber, overdue red, light and dark), then the
layout, then the animations. The animations use the same timings and curves as Leafline, and turn off by themselves when
someone has "reduce motion" switched on. If a new design comes later, `app\app.js` only relies on the element ids and
`data-` attributes in `app\index.html`, so keep those. Icons: replace `build\icon.png` (512x512) and the
`app\icon-*.png` / `apple-touch-icon.png` files with the real logo at the same sizes.
