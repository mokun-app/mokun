# Talking head

Says: a real person stands behind this. · Best for: a founder or presenter speaking to camera, packaged to look like a produced show.

The user provides the recording; you build the package around it: a name plate when they introduce themselves, a number card that counts up as they say the number, a key phrase in bold, a chapter card at the turn, a corner badge, burned-in captions, punch-ins and B-roll cards. Do not generate narration or a voice; the person's own footage is the substance. Restraint is the craft: about one package element every 4 s, and most sentences get nothing. Never package what is already on screen, and never put the same fact in a card and a key phrase.

## Look

- The brand's tokens for plates and cards; one type family. Name plate: name plus one line of role. Number card: big numeral, short label. Key phrase: 4-8 characters of heavy type, with a pill or underline.
- Keep off the speaker: measure the face from still frames of the footage (union over the clip, since people move), put cards on the side with more room, and keep a clear caption zone at the bottom. In vertical formats keep the right edge free for app buttons and the top for the status bar.
- Captions are burned from a transcript the user gives you (or text you transcribe from what they provide), set in spoken form, 1-2 lines, high contrast, current word emphasised.

## Motion

- Entrances settle as the word is spoken: start about 0.25 s early (`outQuart`, a small slide plus fade), exit with `inCubic`. Elements in the same slot never overlap; the next replaces the previous.
- Number cards count up and land 0.3-0.4 s after the number is said.
- Punch-ins: a 105-115 % scale step on emphasis, held to the next sentence, used sparingly. B-roll cards are quick cuts (1-2 s) that cover jump cuts.
- Pacing guidance in `references/motion-rhythm.md`.

## Build

- The footage is a `<video muted playsinline>` pointing at a local file in the artifact folder (no remote URL). Let it play from load (`autoplay`), or call `play()` from the timeline at its cue; the video export takes over a playing video and steps it frame by frame, so the footage stays in sync with the timeline without extra code. Set `data-duration` to the recording's length (`references/video-export.md`). Phone footage in HDR may need converting to SDR first; ask the user for an SDR export if colours look washed.
- Words and times come from the transcript the user provides; if it has no timings, ask the user for them (or for the moments they want marked); never invent timings silently. Keep a table `[{text, start, end}]` and anchor each package element to a cue from it.
- All elements are absolutely positioned DOM layers over the video on one Anime.js timeline, positioned by the label for their cue. Without footage show a clear placeholder rather than failing.
- Vertical is a re-layout, not a crop: scale type up and restack cards above the caption zone.

## Pitfalls

- Too many elements, or elements that cover the face.
- Cues drifting from the speech; verify each at its moment in the stills.
- Captions that paraphrase the transcript or are too small to read on a phone.
- Overlays that cover what the speaker holds up to the camera.
