# Mokun on YouTube

Channel art and seventeen Shorts in the website's riso print look, all drawn from code.

```bash
node marketing/youtube/render.mjs                    # all Shorts and their covers → out/
node marketing/youtube/render.mjs crew --stills 0,8  # single frames at these beats
node marketing/youtube/render.mjs --check            # text against the safe area
node marketing/youtube/render.mjs --serve            # live preview (?short=crew&safe)
node marketing/youtube/channel.mjs                   # banner and profile picture → out/
node marketing/youtube/thumbs.mjs                    # thumbnails, 2160×3840 → out/thumbs/
node marketing/youtube/capture.mjs                   # app captures; needs the Tauri dev server on :1420
node marketing/youtube/music-loops.mjs               # tempo, key and loop points of the pieces in music/
```

`captures/`, `music/` and `out/` are not in git. On a fresh checkout run `capture.mjs` first and put the pieces listed in `music.js` into `music/` as `<file>.mp3`; without them a Short has its effects only.

## The Shorts

| #   | Short        | Feature                                          | Length | Hook                             |
| --- | ------------ | ------------------------------------------------ | ------ | -------------------------------- |
| 1   | `design`     | Slides from a template or in your own look       | 18.3 s | Slides are due _tomorrow._       |
| 2   | `talk`       | Talk mode: ask out loud, hear the answer         | 21.0 s | Your hands are _full._           |
| 3   | `whiteboard` | One sentence becomes a board you can rearrange   | 19.6 s | So many _ideas_ in one head.     |
| 4   | `receipts`   | A folder of files becomes one sheet              | 21.2 s | 52 receipts. _One_ ask.          |
| 5   | `build`      | Describe a small app, then change it by asking   | 22.0 s | “I can’t _code.”_                |
| 6   | `connect`    | Connectors: one click per app, then one question | 18.9 s | Which app was that list _in?_    |
| 7   | `skills`     | Skills: teach it once, call it with a slash      | 22.5 s | You explain it _every_ month.    |
| 8   | `monday`     | Automations, with a dry run first                | 22.0 s | It's Monday. You're _asleep._    |
| 9   | `crew`       | Sub-agents in parallel                           | 18.6 s | One cup isn't _enough._          |
| 10  | `local`      | Finds the local model server, then does the work | 23.5 s | Your local model can _talk._     |
| 11  | `code`       | Fixes the cause and checks before it says done   | 18.0 s | “It works on _my_ phone.”        |
| 12  | `phone`      | Phone app: ask, approve, read the result         | 18.6 s | You can’t _get up._              |
| 13  | `memory`     | Projects and their memory                        | 22.5 s | Grandma hates _stairs._          |
| 14  | `train`      | Phone app: a coding job on the computer at home  | 21.2 s | Bug report. You’re on a _train._ |
| 15  | `security`   | Prompt injection and the sandbox                 | 22.0 s | A secret note _for your AI._     |
| 16  | `browser`    | Browser extension: your own tabs                 | 22.0 s | Five books, _due tomorrow._      |
| 17  | `engine`     | Own engine: picks, downloads and runs a model    | 28.4 s | Local AI is a lot of _homework._ |

Every Short is 36 beats long, plus the reading pauses it lists in `holds`, and ends where it starts, in picture and in sound; its length follows from the tempo of its music. The hook is complete in frame 0, everything reads without sound, and the last bars say what Mokun is and where to get it. App pictures are captures of the real client with invented data; the quiz in `build`, the slide in `design` and the letter in `skills` are drawn. So are the scenes of `memory`, `security`, `browser` and `engine`, and the phone in `phone` and `train`, which stands for the iOS and the Android app alike.

## Music

One piece per Short (from `phone` on they use a second stretch of the one in an earlier Short) by Kevin MacLeod (incompetech.com), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), cut to a loop. The licence asks for credit, so each video description names the piece, the author and the licence. `music.js` lists the titles.

## Rules the files follow

- **Safe area** x 48–888, y 288–1248 on 1080×1920, from Google's _Universal Video Ad Safe Zones_. `--check` lists what stays outside it.
- **File** H.264 High, 60 fps, BT.709, faststart, AAC 48 kHz, −14 LUFS, at most −1 dBTP.
- **Banner** 2560×1440, under 6 MB; name and line inside the centred 1544×423 that every device shows.
- **Thumbnails** 9:16, under 50 MB, uploaded in YouTube Studio on a computer. They name the result in a few big words; everything lies in the 4:5 middle, because some previews are cut to it.
- **Profile picture** 800×800, read as a circle, checked down to 24 px (`out/crops/`).

## Files

`kit/` holds the shared pieces: the cup rig, headlines, grounds, the ask box and the end card. Each file in `shorts/` is one Short: a function that draws any beat, and the list of sounds that go with it. `audio.mjs` plays those cues over the piece from `music.js`, tuned to its key. `board.mjs` is the board that `capture.mjs` opens in the app's whiteboard.
