# Mokun on YouTube

Channel art and five Shorts in the website's riso print look, all drawn from code.

```bash
node marketing/youtube/render.mjs                    # all five Shorts and their covers → out/
node marketing/youtube/render.mjs crew --stills 0,8  # single frames at these beats
node marketing/youtube/render.mjs --check            # text against the safe area
node marketing/youtube/render.mjs --serve            # live preview (?short=crew&safe)
node marketing/youtube/channel.mjs                   # banner and profile picture → out/
node marketing/youtube/capture.mjs                   # app captures; needs the Tauri dev server on :1420
```

`captures/` and `out/` are not in git. On a fresh checkout run `capture.mjs` first.

## The five

| #   | Short      | Feature                                          | Length | Hook                          |
| --- | ---------- | ------------------------------------------------ | ------ | ----------------------------- |
| 1   | `local`    | Finds the local model server, then does the work | 19.2 s | Your local model can _talk._  |
| 2   | `receipts` | A folder of files becomes one sheet              | 18.0 s | 52 receipts. _One_ ask.       |
| 3   | `code`     | Fixes the cause and checks before it says done   | 18.4 s | “It works on _my_ phone.”     |
| 4   | `monday`   | Automations, with a dry run first                | 20.0 s | It's Monday. You're _asleep._ |
| 5   | `crew`     | Sub-agents in parallel                           | 17.1 s | One cup isn't _enough._       |

Every Short is 32 beats long and ends where it starts, in picture and in sound. The hook is complete in frame 0, everything reads without sound, and the last bars hold the name and the address. App pictures are captures of the real client with invented data.

## Rules the files follow

- **Safe area** x 48–888, y 288–1248 on 1080×1920, from Google's _Universal Video Ad Safe Zones_. `--check` lists what stays outside it.
- **File** H.264 High, 60 fps, BT.709, faststart, AAC 48 kHz, −14 LUFS, at most −1 dBTP.
- **Banner** 2560×1440, under 6 MB; name and line inside the centred 1544×423 that every device shows.
- **Profile picture** 800×800, read as a circle, checked down to 24 px (`out/crops/`).

## Files

`kit/` holds the shared pieces: the cup rig, headlines, grounds, the end card. Each file in `shorts/` is one Short: a function that draws any beat, and the list of sounds that go with it. `audio.mjs` plays those cues and a track of its own per Short on the promo's instruments (`marketing/promo-video/audio.mjs`).
