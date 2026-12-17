# 🍽️ Maddagbog

A small, installable food diary web app. There's no separate backend: the
diary lives in **Home Assistant** as a to-do list (`todo.maddagbog`, from the
*Local To-do* integration), so it's the same on every device and changes appear live.

## Features

- **Layout:** the day at a glance – four tiles (indtaget, forbrændt, væske, fruktose) that open their details, the day's log (swipe left/right to change day), and a "＋ Tilføj" button that opens a bottom sheet: one-tap drink buttons at the top, or write an entry (time, kcal and note behind small chips)

- **Drikke** quick buttons: one tap adds a drink with the current time, e.g. "Kaffe (250 ml)", and shows today's count and total volume. "Ret" lets you rename, set the size, reorder or delete drink types; "＋ Ny" adds one
- **Væske**: one card per day with total fluid, grouped (vand, kaffe og te, alkoholfri øl, sodavand og juice) and, with Garmin, progress towards your Garmin hydration goal. Drinks without a volume are listed separately
- **Kalorier**: filled in automatically. The app estimates kcal from what you wrote (typical portions, quantities like "en skive", "2x750ml", "2/3 flaske", Danish compounds like "grydebrød") and shows it as "ca. 450 kcal", also for older entries. Type a number to override. "Find kcal" adds typical portions or searches packaged products in [Open Food Facts](https://world.openfoodfacts.org). Quick drinks can have a fixed kcal per serving
- **Garmin** (optional, needs the [Garmin Connect](https://github.com/cyberjunky/home-assistant-garmin_connect) integration in Home Assistant): each day shows eaten vs. burned kcal, the day's activities with their kcal (from the `last_activities` sensor, latest ~10), sleep, stress, Body Battery, resting heart rate and steps (via `garmin_connect.get_day_summary`, cached in the browser). "Dine mønstre" compares sleep and stress on days with and without stomach symptoms. Optionally sends water from the drink buttons to Garmin (`garmin_connect.add_hydration`)
- Log what you ate or drank, with meal type (Morgenmad, Frokost, Aftensmad, Snack, Drikke), time and an optional note
- Day view as a timeline, with a week strip showing how many entries each day has
- Edit or delete entries, with undo after delete
- "Kopiér dagen" copies the day as plain text
- **Fruktose-vurdering** (rules in `fructose.js`, free fructose and sorbitol only):
  - flags ~100 known sources (fruit, sweeteners, drinks, dried fruit, sweet sauces) and lists what was recognised as fructose-friendly
  - portion words adjust the rating ("lidt/en skive avocado" ↓, "en hel avocado" ↑)
  - several small sources in one meal count as stacking
- **Mave**: log stomach symptoms (let/middel/kraftig). "Dine mønstre" shows, for the last 30 days, how often each flagged food was followed by symptoms within 24 hours
- **Egne fødevarer** (⋯ menu): mark words as *tåler ikke / tåler lidt / tåler fint*; they override the built-in list
- Live sync over Home Assistant's WebSocket API, with auto-reconnect
- Installs to the home screen and follows light/dark mode

- **Autocomplete** in the text field: earlier entries (most used and newest first); picking one fills text, kcal, meal and note.
- **Ugerapport** (bar-chart button): one week at a time — kcal in and out, balance, day-by-day table, fructose days and top sources, stomach entries, fluid, runs, steps and sleep.
- **Scan** a barcode with the camera: kcal and ingredients from Open Food Facts, a fructose verdict from the ingredients, and an amount picker. Products not in Open Food Facts can be read from a **label photo** (OCR on the phone with Tesseract.js) and are remembered by barcode in the settings item.
- **Tjek**: look up a food or dish. Fructose verdict from the app's rules (free fructose, sorbitol and other polyols) plus real fructose/glucose/sorbitol numbers from Frida.
- **Opskrift**: recipe calculator with Frida kcal per ingredient, portions in total and eaten, and fructose flags for your share. Recipes can be saved and reused.

Food data: Frida 5.5, DTU Fødevareinstituttet (frida.fooddata.dk), converted to `foods.json` with `scripts/frida2json.py`.

## Database

The diary can live in two places:

- **Home Assistant to-do list** (the original): one item per entry, settings as JSON in one item.
- **PocketBase** on the home server (recommended): real tables (`entries`, `settings`), live updates, one user per login. Import `pocketbase/collections.json` under *Settings → Import collections*, create a user in the `users` collection, then log in under ⋯ → Database in the app. The app copies everything from Home Assistant (safe to run again; copied entries are skipped) and leaves the list in Home Assistant as a backup. Home Assistant is still used for Garmin data.

## Setup

1. **Create the list in Home Assistant** (already done): Settings → Devices & services →
   Add integration → *Local To-do* → name it `Maddagbog`.
2. **Turn on GitHub Pages:** in this repo, go to Settings → Pages → Source: *Deploy from a branch* →
   branch `main`, folder `/ (root)`. The app will be at
   `https://<username>.github.io/<repo-name>/`.
3. **Open it on your phone** and enter your Home Assistant URL (your Nabu Casa
   address, e.g. `https://xxxxxxxx.ui.nabu.casa`), then log in with your HA user.
4. **Add to the home screen:** in Safari, Share → *Add to Home Screen*. In Chrome, ⋮ → *Install app*.

If you'd rather not use the HA login page, expand *Brug et long-lived access token*
on the setup screen and paste a token (HA profile → Security → Long-lived access tokens).

## How it works

Plain HTML/CSS/JS with no build step. It uses
[home-assistant-js-websocket](https://github.com/home-assistant/home-assistant-js-websocket)
for login and the connection. Each diary entry is one to-do item:

| To-do field   | Diary meaning                                                   |
|---------------|-----------------------------------------------------------------|
| `summary`     | What you ate or drank                                           |
| `due`         | Date, plus time if you entered one                              |
| `description` | Meal type on the first line, e.g. `Frokost · 450 kcal` or `Mave · kraftig`, then the note |

- `todo/item/subscribe` gets the entries and pushes live updates
- `todo.add_item`, `todo.update_item` and `todo.remove_item` handle changes
- `garmin.js` reads Garmin day summaries and logs water
- `calories.js` holds the portion estimates and the Open Food Facts search
- `diary.js` holds the mapping between entries and to-do items
- Own foods and quick drinks are stored as JSON in one extra item, `⚙️ Maddagbog-indstillinger` (no date), so they sync to every device

Because the entries are ordinary to-do items, you can also see them in Home Assistant's
To-do panel. Login tokens are stored only in the browser on each device.
