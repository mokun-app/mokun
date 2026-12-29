---
name: design-animation
description: Design project skill for animations — an animated scene, motion study or kinetic piece in one HTML file with CSS, the Web Animations API or a little JavaScript.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Animation

The output is **an animation in one HTML file**: a motion study, an animated scene, a kinetic type piece, a product or logo reveal, an explainer loop. The preview plays it live beside the chat and the preview exports it as a video or GIF. The project's design system,
when it has one, is used in full as `references/page-tokens.md` says.

## Files in this skill (read with `read_skill_file`)

Read these with `read_skill_file` and no `to`: a copy in the artifact folder gives you nothing and
clutters the user's folder. `to` is only for the files the page runs on — the film starter, `references/vendor/*.js`,
the `clip/` engine, a template's example and the fonts it names. A path is always relative to this skill: a
guess at a file name fails, so read the list first.

- `references/motion-stage.html` — the film starter: a fixed stage fitted to the window, both vendor scripts, one timeline with a counter, a canvas layer drawn by `MokunMotion.clock` and `MokunMotion.register`. A film without a template page starts as a copy of it (Build, step 1).
- `fonts/README.md` — the fonts this skill ships (family, weights, file names, the copy line and the `@font-face` rule). Read it before choosing a typeface; Build, step 2 gives the order.

- `references/craft/animation-discipline.md` — timing, easing, choreography, what not to animate. Read it with `references/motion.md` before the first draft.
- `references/craft/color.md`, `references/craft/accessibility-baseline.md`.
- `references/motion.md` — rhythm, easing and the pitfalls that break animations.
- `references/video-export.md` — what a page needs so the video / GIF export records it exactly (read before the first draft).
- `references/animejs.md` — one Anime.js timeline plus the motion kit for pieces with many sequenced beats: loading, positions, scenes, traps, easing names.
- `references/motion-director.md` — directing a film, launch piece, explainer or product demo: read the product, one message of decisions, three directions, the treatment, the taste rules, the self-review. Read it first for any piece longer than a loop.
- `references/motion-rhythm.md` — route (continuous, montage, hybrid), energy curve, events per bar, the rhythm sheet.
- `references/motion-colour.md` — the product's colours first, the palette as a system, the house look to avoid.
- `references/threejs.md` and `references/threejs-starter.html` — how a three.js scene is built here, and a working scene to start from (for objects in a studio).
- `references/motion-depth.md` — the interface in space (CSS 3D) and objects in a studio: camera, planned poses, traps.
- `library/README.md` — the motion library: formats (`library/formats.md`), 19 motion languages (`library/languages/<id>.md`), techniques with recipes (`library/techniques.md`), what real launches used (`library/product-fit.md`).
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/tweaks.md` — the 2–6 controls (density, accent, layout variant, motion…) the page declares for the user to turn; the Design tab's Change panel shows one control for each under Controls, elsewhere they stay the page's declared choices.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md` (the full catalogue: `references/craft/anti-ai-slop.md`), `references/critique.md` — defaults to avoid, the review rubric.

## Templates

When the chat has a project line that names a template (a Design project), read its `templates/<id>/GUIDE.md`. The page `artifacts/<id>/<id>.html` is already
the template's example, with its assets beside it: build on it — edit it in place with `workspace_replace` (rename the
folder with `workspace_move` if you want another name), and never retype or recreate it, nor copy GUIDE.md or a second
copy of the example into `artifacts/`. Only when that page is not in this chat's `artifacts/` (a later chat of the
design), start the page as a copy of the example: `read_skill_file` with `path` the example file (or the template's
folder: its example page becomes the named file, the assets sit beside it, GUIDE.md stays behind) and `to`
`artifacts/<id>/<id>.html` — byte for byte, no tokens, so even a 500 KB example is no problem. Read the parts you
change from the page.
The seven `clip-*` films are drawn on a canvas by the `clip/` engine, which paints with the page's roles (`--bg`, `--fg`, `--accent`, `--success`, `--warn`, `--danger` …): a linked design system recolours the film by itself, so a spec names a colour only for a brand colour the brief gives (`theme`, or a grammar's own colour field — the template's GUIDE lists them).
Without a template, start from the one that fits the brief — or from scratch when none does:

- `templates/motion-frames` — Motion poster: a single animated frame — rotating type ring, globe, ticking counter — built with CSS loops.
- `templates/sprite-animation` — Sprite explainer: a pixel-art animated explainer frame — cream stage, a big year and a sprite mascot.
- `templates/worker-visualizer` — Particle field: a canvas particle simulation whose compute runs in a Web Worker.
- `templates/8-bit-orbit-video-template` — 8-bit orbit clip: a retro pixel motion clip — starfield, arcade colors and scene transitions in one composition.
- `templates/after-hours-editorial-template` — After hours clip: a dark luxury editorial clip — serif title cards and magazine chapter spreads.
- `templates/frame-data-chart-nyt` — Newsroom chart: an editorial chart frame — newsroom serif, a staggered line reveal and annotations.
- `templates/frame-flowchart-sticky` — Sticky flowchart: a whiteboard flowchart frame — sticky-note nodes joined by curved arrows that draw in.
- `templates/frame-glitch-title` — Glitch title: a glitch title card — chromatic offset, scanlines and data-corruption bursts.
- `templates/frame-light-leak-cinema` — Light leak opener: a cinematic opening card — film light leaks, grain, letterbox and a large serif.
- `templates/frame-liquid-bg-hero` — Liquid hero: a fluid gradient background with a quote overlay — aurora violet and pink blobs.
- `templates/frame-logo-outro` — Logo outro: a brand closing frame — segmented logo assembly, glow bloom and tagline reveal.
- `templates/vfx-text-cursor` — Cursor reveal: a word-by-word quote reveal led by a glowing cursor trail and light rays.
- `templates/video-hyperframes` — Frame sequence: a continuous multi-frame animation — big kinetic type over a warm gradient, frame by frame.
- `templates/clip-kinetic-type` — Kinetic type explainer: words slam in, colour bands wipe between pages, a progress track counts a list.
- `templates/clip-keynote-ui` — Keynote UI explainer: blurred title, frosted-glass feature cards, a screenshot card with a framed detail, a big number.
- `templates/clip-finance-chart` — Finance chart story: a newsroom chart film with layout, axes, data growing and one callout.
- `templates/clip-whiteboard` — Whiteboard explainer: a marker writes points, draws icons and arrows, circles the key one.
- `templates/clip-collage` — Editorial collage: clippings and screenshots on a paper desk joined by a red string, with highlighter and a chasing camera.
- `templates/clip-math` — Math explainer: formulas and curves are written, then transform into the next concept.
- `templates/clip-flat-world` — Flat-world explainer: a glowing planet is the concept, satellites are its parts, the camera dives inside.
- `templates/interface-in-space` — Interface in space: a product interface rebuilt as layers in CSS 3D — a camera swing, a drift, a push into a comment and a landing on the flat screen.

## Before you build

A **film** (a launch piece, explainer, product demo, data story, social clip) is directed before it
is built — `references/motion-director.md` is the order of work. A small loop, a motion poster or a
single reveal can go straight to building.

1. **Real material first.** The product's own logo file, colours, type, interface and content: from
   the files attached to the message (each at the `path=` its attachment notice gives; with none
   attached, never list or search for any) and the project, then the product's site (web lookup).
   Read every attachment first. The logo is the attached file itself, copied beside the page and
   shown with `<img src>` or inlined as its SVG — never redrawn, never a generic icon in its place; the interface
   is rebuilt from captures, nothing is a grey placeholder.
2. **One round of decisions.** When the brief leaves open where it plays and how long, the energy,
   or what the material forces, ask them once with `request_user_input` — a `questions` list of up to
   three `choice` steps with 2–4 options each, your default first, the options named by references the
   user recognises (`library/formats.md` for lengths and frames). A brief that already answers them
   goes straight on; never ask in prose and never ask twice.
3. **Three directions** (skip when the user named a style or the project already has one): different
   motion languages or material, not colours (`library/README.md` to choose, one depth direction among
   the three). Each is one **key frame page** in the same artifact folder
   (`artifacts/<short-name>/<direction>.html`, `<title>` = the direction's name, the Design tab's preview shows them as variant tabs), built from the real material at full size, with its card as a comment at the top:
   language, look, the palette line (`references/motion-colour.md`), logline, why it fits, feel, risk.
   Stop and let the user choose.
4. **Treatment** for the chosen direction, as the storyboard comment at the top of the film's file:
   the rhythm sheet and beat map (`references/motion-rhythm.md`), the four stills (hook, hero, densest,
   end) and the continuity chain. No full build before it exists.

## Build

1. **Copy the film starter** — only for a film without a template page (when `artifacts/<id>/<id>.html` is the template's example, that page is the film: edit it, never copy the starter beside it). Such a film starts as `read_skill_file` with `path`
   `references/motion-stage.html` and `to` `artifacts/<short-name>/<short-name>.html` — never your own
   stage or scaling code. It is a fixed stage (1920×1080; `--stage-w` / `--stage-h` switch it to
   1080×1920 or 1080×1080), centred and scaled to the window by one fit function, with a camera layer, a
   canvas layer drawn by `MokunMotion.clock`, a logo slot, one timeline with two scenes, a counter and a closing hold. Then copy the files it runs on
   (`read_skill_file` with `to`, byte for byte): `references/vendor/anime.umd.min.js` and
   `references/vendor/motion-kit.js` into `artifacts/<short-name>/vendor/`, and the attached logo into
   `assets/`. Replace its two scenes with the film's own and keep the stage, fit and controls. Centre
   with the `.center` wrapper and animate the element inside it, never the wrapper, and never put
   `translate(-50%, -50%)` on an element the timeline moves (`references/animejs.md`, Traps). The length goes on the page as
   `data-duration="<seconds>"` on `<html>` (`references/video-export.md`); the kit takes the length from
   the timeline, closing hold included.
2. **Fonts, in this order.** (1) The brand's own font from an attached file (its `path=`), copied into
   `assets/fonts/`. (2) A font this skill ships: one `read_skill_file path=fonts/README.md` lists every
   family with its files and the copy line (`read_skill_file path=fonts/<file> to=artifacts/<short-name>/assets/fonts/<file>`)
   and the `@font-face` rule; never guess a file name. (3) Google Fonts, for a family that is in neither:
   a `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=<Family>:wght@400;700&display=swap">`
   works in the preview and in the exports (`fonts.googleapis.com` and `fonts.gstatic.com` are allowed
   hosts). (4) A system stack as the `font-family` fallback after any of them.
3. **Hardest shot first**, at full resolution with final type and colours; judge it in motion before
   building the rest. Read the chosen language file and the techniques it uses.
4. Technique: **a film — anything with scenes, a counter, a sequence of beats or more than a few
   seconds — runs on one Anime.js timeline registered with `MokunMotion.register(tl)`**
   (`references/animejs.md`; the starter already loads both scripts). That gives the preview's film bar its scrubber and scenes, the export exact frames and the soundtrack its timing. A counter is a tween on
   the timeline (`references/animejs.md`, Counters). Never a hand-written animation loop on
   `requestAnimationFrame`, `performance.now()` or `setTimeout`: a canvas is drawn by
   `MokunMotion.clock(tl, draw, seconds)` from the timeline's time, random values come from
   `MokunMotion.random(seed)`. CSS `@keyframes` alone are fine only for a short loop or a single
   reveal; Three.js for objects in a studio (`references/motion-depth.md`). Whatever the technique: it
   starts on load, it is driven by time and it gives the same picture for the same time — so the
   preview, a replay and the video export match.
5. Animate `transform` and `opacity`; avoid animating layout properties (`width`, `top`,
   `margin`) and large blurs. Easing on purpose, events on the cut grid, every cut carried or on the
   beat (`library/techniques.md`).
6. Controls: a play / pause and replay control (keyboard reachable, with a label), so the user
   can watch the piece again from the start after it ends; a loop also gets pause (on a registered
   timeline: `tl.pause()`, `tl.resume()`, `tl.restart()`). Controls show
   on hover and keyboard focus only, so a video export records a clean frame.
7. `prefers-reduced-motion: reduce`: show the final composed frame (or a gentle cross-fade) and
   keep the controls — never leave a blank stage.
8. Frame 0 is the poster: the subject is already in it. Previews and exports may capture it
   without running the script.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs labelled by their titles; elsewhere they are sibling pages of that folder. Directions differ on a named axis: motion language, route, material,
pacing. Never start a new folder for a variant.

## Edit

A comment or a picked element names one element or beat: change its keyframes or timing with `artifact action=patch` or
`workspace_replace`; keep the rest of the timeline as it is.

## Check before you finish

Read the render check line in the conversation: a script error usually means a frozen stage —
fix that first; its `film:` part names what a machine caught (empty first frame, frozen stretch,
text cut off or overlapping, a picture that differs after scrubbing back, layout properties animated, clock or random in the source). When the
motion depends on clicks or timing, `workspace_browser_verify` can click play and check the state
after a delay. Run `references/critique.md` (function and craft first: does the motion explain or
delight, is it smooth). For a film, also look at it: `artifact action=validate` with
`at_seconds` (the hook, the hero, the densest moment, the end — up to 8) returns one image of the
page at those times, each tile labelled; fix what you see, then write the three notes a demanding director would give
(`references/motion-director.md`, last section) and fix them before replying. Reply briefly: length, beats, how to
replay, and 2–3 concrete next steps.
