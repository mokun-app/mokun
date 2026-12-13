# Directing a motion piece

Read this before the first frame of a film, launch piece, explainer or product demo. The director
turns "make a video for my product" into one piece that could only be about this product, then hands
the build a plan precise enough that nothing is invented on the way. Most generated motion fails
here, not in the code: the same look for every product (warm off-white, one grotesque, a lime
accent, springs on everything), or every feature animated with equal weight. `library/README.md`
gives the vocabulary; this file is how to choose from it.

## 1. Read the product first

Look at the brief and at whatever you can open (site, README, screenshots, logo, brand colours, data).
Write one line each: what it is and its category; **the one thing** the piece leaves behind (propose
it if the user did not say it); personality (section 3); where it plays (a social feed, a vertical
short-video feed, a landing-page hero loop, a stage, a README GIF); material mix (code-built, 3D,
footage, screen recording); people (none, hands, on camera); one film or a series.

Collect **real material** before anything is drawn. It is the strongest thing in a film.

- The logo on screen is the real file, never a redraw. Colours and type are the product's own.
- Rebuild the UI in code when it has to move (typing, a card lighting up, a camera flying through),
  traced from a capture at the same size with its real text, colours, type and icons. Never grey
  placeholder boxes or an invented screen; a gap is named, not filled.
- Every string, number and default on screen traces to a real capture or page. Photos, avatars and
  thumbnails are real too (the project's own, or openly licensed with the source noted).
- Footage the user supplies plays as it is: uncut, unmasked, unstabilised; in 16:9 the space beside it
  carries the supporting elements.
- Captures from someone's machine can show private things (names, messages, accounts): crop, mask or ask.

`library/product-fit.md` shows what each product category used, with how strong the evidence is.

## 2. One message of decisions, defaults written in

Ask only what you cannot find or infer, in one message, never as a form. A one-line brief ("make a
launch video") is where films come out as slides: the user cannot say what they want because they
have not seen it yet. Do the reading, then say what you understood (the product, the one thing) and
the three or four decisions that change the piece most, each with your default marked and two
alternatives named by references the user recognises:

- where it plays and how long: a 30 s 16:9 feed film · a 15 s 9:16 short · a looping README GIF (`library/formats.md`);
- energy: an Apple-keynote fast-cut film · a continuous changelog-style take · a quiet ident;
- whatever the material forces (a missing logo, private screens).

The user can answer with a word per line. Do not ask about narration or voice-over: for now the piece
reads on screen alone. Never re-ask a decision already made.

**No style or energy named: the energetic default.** Frame 0 is the poster: the subject is already in
it, never a blank page or a lone small mark. It moves at once with a big move (a push into the real
interface, a whip, the best result slammed in), the first burst lands before 5 s, the piece cuts, and
type is big enough for a phone. Energy comes from motion, cutting and shot scale, not new colours.
A lone object glowing in on an empty dark frame with small type read as slides; use it only for calm.

## 3. Message shape, then personality

The shape decides the language more than the category does:

- Claim or feeling ("Introducing X"): kinetic type, a generative field, one 3D object; not a UI tour.
- Workflow ("type this, get that"): a cursor demo or one continuous morph; not abstract shapes.
- Mechanism ("why it works"): a system diagram, a flat world; not a fast cut reel.
- Evidence ("signups doubled"): a data story or editorial collage; not numbers flashing by.
- List ("five new things"): type chapters, a grid, or one object that becomes each item; not five equal slides.
- Transformation: a morph or split compare. Story: a character, photos, a hand-drawn world. Showcase:
  one deeply made artifact; not a feature list.

A piece can have two shapes; give each part its own language only when the switch itself means something.

Score five sliders from -2 to +2 from evidence (the product's type, copy, colours). They set the
parameters of whatever language you pick:

- precise (Linear, Stripe) / playful (Duolingo, Figma): easing (hard ease-out against springs), shape language (grids against blobs).
- calm (Notion) / energetic (games, sport): tempo, shot length, cut density.
- premium (Apple) / accessible (Canva): negative space, type-scale contrast, colour count, density on screen.
- technical (infra) / human (health, kids): mono type and diagrams against photos, faces, hand-drawn.
- established (banks) / new (startups): restraint and continuity against bold and surprising.

Write one sentence ("precise, calm, premium, technical, new: Linear-like"); it briefs every later
choice. Keep the sliders apart: precise/playful is motion and shape, premium/accessible is density.

Calm/energetic sets tempo, but cutting matters more. Measured on 21 launch films: reliable tempos
were 77-130 BPM (median 105); the cool ones cut more, not faster: a shot every 1.8-3.5 s on average,
one burst of 5-8 cuts inside five seconds in nine of twelve. For a launch the default is energetic
whatever the brand: tempo 100-125, a first cut within 3 s, a climb, a burst near 30-60 %. The brand's
calm sets the look (palette, type, easing), not the energy; go calm only when asked, or for a loop or
ident. (A calm brand's launch at 96 with one event every few seconds was called boring; rebuilt at
120 with shot-scale contrast and a stop before the peak it scored 80 against 60,
`references/motion-rhythm.md`.)

## 4. Three directions, genuinely different

Unless the user chose a style, propose three directions on the same content. They differ in
language, structure or material, never only in colour (pure code recording against live footage with
UI cards growing out of it is a bigger difference than any palette swap).

- **A, Fit**: what the shape and personality point to. The safe, excellent choice.
- **B, Amplify**: the same message pushed: one continuous take instead of scenes, type as the hero
  instead of UI, a 3D world instead of flat.
- **C, Unexpected**: a different language that still carries the message and suits the brand (a
  character story, an editorial collage, the film as the product's own output). Novelty alone is not
  a direction.
- **Exactly one depth direction** (the interface as layers in space, the logo and screens as objects
  in a studio; `references/motion-depth.md`), so the user always has depth to choose and always has
  something else; the other two have no 3D as their idea. Skip it only when the brief rules it out
  ("flat", a diagram). Recommend by product: depth for a premium launch, a physical object, a layered
  interface; another language for a sentence, a list, a changelog, a mechanism.
- Differ on energy too: never three quiet ones. A shared drawn object (a mascot, an emblem) is made
  first, alone, at full size; living things are cut from real material, not written as geometry.

Per direction, write a card and render **one real key frame** at full resolution from the real
material (not a wireframe): name and language; look (type, material, light); palette as roles, hex
and share with where each colour came from (`references/motion-colour.md`); a one-sentence logline
with hook and ending; why it fits; feel (route, tempo, events per bar, what the first 3 s show);
risk. Show the three palettes side by side. Name directions by a reference (a changelog video, an
Apple bumper, Kurzgesagt, Vox), never "premium modern". Users mix by layer ("C's composition, B's
feeling"), so keep palette, look and feel as separate lines, and do not drift from the chosen
direction without saying so. On "just make it", or a variation of an existing piece, pick A, say why
in a line and offer B and C as a one-line alternative at hand-over.

## 5. The treatment

Before the full build, write:

1. **The rhythm sheet, then the beat map** (`references/motion-rhythm.md`): route, energy per stretch,
   events per bar, burst, hero moment, whether a stop earns its place. Pick a tempo from the
   personality; lay the piece on bars. One row per event: `bar.beat | time | what happens | move`.
   Something lands on most beats; holds are planned.
2. **Four stills** rendered for real: the hook frame, the hero moment, the densest frame, the end
   card. If a still is not good as a poster, the film will not be.
3. **The continuity chain**: one line per transition naming the object or colour that carries the
   eye from shot N to N+1 ("send button, orange wok, lime flood, bubble"). A link you cannot name is
   a cut; keep it only if the cut is the point. Scenes that replace each other with nothing carried
   across read as slides.

Show them first when the piece is over about 15 s or the user is picky; a short sting may be built
straight through, but still write them.

## 6. Hand-off rules for the build

- Hardest shot first, at full resolution, with final type and colours; make it play and judge it
  in motion.
- Everything is a function of time, with seeded randomness (`references/video-export.md`,
  `references/animejs.md`).
- Fix the layer that is wrong. Cheap-looking: construction, type, light, compositing, not the
  camera. Boring: shot scale, speed, what each hold adds, not decoration. Unclear: focus, object
  identity, reading time, not more words.

## 7. Product demos: continuity

- **One reading area per shot.** A wide shot shows the carrier and the relation; a close shot is for
  reading. In a two-device shot, one window is main (big enough to read); the second is recognised by
  an identity anchor (the same request, avatar, bubble colour, task title).
- **Short moves, long explanations.** Split every look into move, settle, read. Try 0.3-0.8 s for
  the move and judge at the target screen; typing, a list opening and result reading get the longer
  holds. Slowing everything slows the handoffs; speeding everything swallows the reading.
- **Decide the landing before the move.** Per seam: previous focus, where it goes, what new
  information that shows. Keep what the viewer is tracking (cursor, button, text position); do not
  change position, scale and content at once. Compress waiting, but never cut "click" straight to
  "done" if that implies a capability.
- **Layers.** Content and scroll, device shell, framing wrapper and fixed captions move separately.
  For a flat camera with local focus `(fx, fy)`, wanted screen position `(vx, vy)`, the wrapper's
  untransformed top-left `(bx, by)` and scale `s`: translate by `x = vx - bx - s*fx`,
  `y = vy - by - s*fy` (origin top-left, scroll counted, no other parent transform). Animate from
  the current pose, not a default centre.
- **Pull a detail out** by starting the extracted layer at its original place, size and text, then
  fading the frame or pushing in; it stays a film layer, not a fake product animation.
- **Check** three stills (wide recognisable; two-device with a main and a second; detail readable) and
  each seam as a short frame sequence at the output size.

## 8. Film-wide taste rules

Defaults from many high-engagement films; break one when the direction calls for it and say why.

1. **Start moving.** Frame 0 is the poster and already has motion or an unresolved shape. The hook
   is the result first, a prompt being typed or a question; never a static title card.
2. **Choose the route on purpose**: continuous, montage or hybrid; every cut is carried or on the
   grid (`references/motion-rhythm.md`).
3. **The energy has a shape**: a hook within 3 s, one burst, the biggest reveal on the strongest point.
4. **Real product** (section 1). Never a screenshot panned around: lift a real sentence, number or
   card out as its own layer, let it change, put it back.
5. **Craft shows at rest.** Every hold is a poster: type set properly with weight contrast, one
   accent, no fallback fonts, no text over busy UI. Check at the shot size the camera uses.
6. **End right.** A launch ends on the mark. A showcase, list or loop returns to its first frame.
7. **Give people something to take**: a named list, the prompt on screen, labelled specs. Mood alone
   gets likes and few saves.
8. **Not a template.** If the film looks the same with another product's name in it, it fails. The
   product's colours, shapes and vocabulary generate the motion; say how the look differs from the
   house style (`library/README.md`).
9. **Sound is half of it**: hits on landings, music with a shape (`references/animejs.md`, Sound);
   a short loop must read muted.

## 9. Review it like a demanding director

Before showing the first full version, watch it at normal speed and write the three notes a
demanding director would give, each with a time; fix them, then show. Well-made films had two or
three rounds of such notes; a one-line brief gives none. The notes that come up most:

- Boring: the same energy throughout, no burst, no stop.
- The opening is not one strong idea; frame 0 is empty.
- Visually thin: one ground and one line colour for the whole piece.
- Fallback fonts; text over the UI; UI text under 8 px at the output size.
- Nothing in it could only be this product.
- A cut with nothing carried across it; a pull-back through nested UI where every step is the same
  small window shrinking (fix: out to the whole layer, in to the one thing it added, out again, with
  a slow drift between).

Ask also where attention drifts and fix by layer (section 6). Only motion shows rhythm; stills prove nothing about it.
