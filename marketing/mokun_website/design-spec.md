# Mokun Website — Design notes

**What the page has to land:** Mokun is an AI workspace for everyday work, not a coding tool with extras.
It runs on the visitor's own computer — Mac, Windows, Linux — has an iPhone app and an extension for their
own Chrome. A visitor should recognise their own week in it.

## How the page is built, and why

- **Hero: a crowd of asks.** Beside the plain statement “An AI workspace on your own computer” sits a pile
  of things different people ask — a lease, receipts, laptop quotes, a broken checkout. They are set in the
  app's own message-bubble shape, uneven in size and offset, cut by the edge. The visitor finds their own
  job in the pile before reading a feature.
- **Ground from the logo.** The hero sits on the apricot of the logo tile with espresso ink, not on the
  usual white or dark SaaS ground.
- **A day instead of feature cards.** The middle of the page follows one invented person (Mara: teacher,
  helps run a linen shop) through a Monday: 7:48 school laptop on Windows, 8:00 an automation, 12:35 slides,
  16:10 her own Chrome, 17:45 the shop's code, 19:05 the iPhone on the tram, 21:02 receipts at the kitchen
  table. Each scene is her ask set large, a time, a device, and the real screen. The devices and modes are
  shown by use, not listed.
- **Color means the hour.** Scene grounds run from the app's paper in the morning through apricot in the
  afternoon to coffee and espresso at night; the screenshots switch to the dark theme when it gets dark.
- **Results large.** Each scene shows the ask and what happened in one row, then the result at a size
  that reads — the table, the code, the sorted receipts — not a thumbnail of a window.
- **The questions a non-developer asks, answered plainly:** why not just ChatGPT, what you need (a
  computer and one of three ways to a model), what it costs (nothing — Apache 2.0).
- **Under the hood after that.** Local models (the KV-cache illustration) and what stays yours, on
  espresso, as short claims — not tiles. Then open source and a short developer note.
- **Downloads that tell the truth.** The download section reads the latest GitHub release and offers
  the visitor's own system first; before the first release it says so instead of linking nowhere.
- **Two languages, one template.** English and German pages are written from one template, each with
  screenshots in its own UI language.

## Brand rules

- **Logo:** the coffee cup with the `>_` prompt (`logo/mokun_logo.png`, copied as `assets/img/logo-256.png`).
- **Colors:** the app palette (`contracts/palette.json` → `apps/tauri-gui/src/ui/theme/palette-*.generated.css`)
  plus the logo's apricot. Filled controls use the apricot gradient with dark ink labels, as in the app.
  Never brown or bordeaux as the accent; no purple or cyan SaaS gradients.
- **Type:** Palatino is the voice. The web uses TeX Gyre Pagella, the open Palatino clone the Tauri client
  ships, with Geist Sans for UI text — the same pair as the app.
- **Copy:** concrete over general. Asks are written the way a person types them; no feature lists with
  icons, no slogans built from two matching halves, no hype questions.
- **Honesty:** every screenshot is the real app with invented data, and the page says so. Design
  examples are the app's real templates, credited to the project they come from.
