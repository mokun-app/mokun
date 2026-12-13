# Pages that export as video

An animation or 3D page can be shared as a video (MP4 / WebM) or a GIF. The exporter loads the page
at the preview's size, runs a virtual clock (time, timers, `requestAnimationFrame`, CSS and Web
Animations) and records frame by frame — 30 frames per second for video, 15 for a GIF. Write the
page so that recording shows exactly what the preview plays.

- **Declare the length** on `<html>` or `<body>`: `data-duration="6"` (seconds; `"1.5s"` and
  `"6000ms"` work too). For a loop it is one full cycle, so the video loops seamlessly. It is
  required when a script starts the animation or when it loops forever; the exporter caps a clip
  at two minutes (one minute at 60 fps). A page that calls `MokunMotion.register(tl)` (`references/animejs.md`) gets its
  length from the timeline, closing hold included, and the exporter seeks that timeline to each
  frame; write `data-duration` as a first guess anyway.
- **Start on load.** The piece plays by itself from the first frame — no click, no scroll, no
  hover needed to begin.
- **Drive motion from time, not frames:** CSS animations, `element.animate()`, one registered Anime.js timeline, or a
  `requestAnimationFrame` callback that reads its timestamp and computes the frame (`render(t)`).
  Counting frames or chaining `setTimeout` makes the clip run at the wrong speed.
- **Deterministic:** the same time gives the same picture. Random values come from a small seeded
  generator (for example mulberry32 with a fixed seed), never from bare `Math.random()`; no
  `Date` text that changes the layout.
- **Nothing from the network at play time:** no remote video, audio or image files; fonts and
  libraries load before the first frame (scripts copied into the artifact folder, pinned CDN scripts
  and the design system's fonts are fine).
- **Clean frame:** player controls only appear on hover or keyboard focus (`opacity: 0` until
  then), so the recording does not show them; frame zero is a complete composition.
- **Readable at 15 fps:** avoid flicker faster than a few frames and hairlines that shimmer when
  scaled; text holds still long enough to read.
