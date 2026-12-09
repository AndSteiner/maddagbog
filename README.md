# 🍽️ Maddagbog

A small, installable food diary web app. There's no separate backend: the
diary lives in **Home Assistant** as a to-do list (`todo.maddagbog`, from the
*Local To-do* integration), so it's the same on every device and changes appear live.

## Features

- Log what you ate or drank, with meal type (Morgenmad, Frokost, Aftensmad, Snack, Drikke), time and an optional note
- Day view as a timeline, with a week strip showing how many entries each day has
- Edit or delete entries, with undo after delete
- "Kopiér dagen" copies the day as plain text
- Fruktose-vurdering: a day summary that flags known sources of free fructose and sorbitol in what you wrote (rules in `fructose.js`)
- Live sync over Home Assistant's WebSocket API, with auto-reconnect
- Installs to the home screen and follows light/dark mode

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
| `description` | Meal type on the first line, then the note (if any)             |

- `todo/item/subscribe` gets the entries and pushes live updates
- `todo.add_item`, `todo.update_item` and `todo.remove_item` handle changes
- `diary.js` holds the mapping between entries and to-do items

Because the entries are ordinary to-do items, you can also see them in Home Assistant's
To-do panel. Login tokens are stored only in the browser on each device.
