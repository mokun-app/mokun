# Rhythm for motion pieces

A film can be right in every frame and still be boring: one event every four or five seconds, the
same move in every scene (a card grows, holds, shrinks), one shot scale, every ease a soft 0.6-0.8 s.
Nothing is wrong, so nothing gets fixed. Smooth is not interesting: clean pieces with one slow uniform
camera and nothing new to look at were rejected as boring. Rhythm is contrast between stretches, not
a fast tempo; fast everywhere is as flat as slow everywhere. What reads as technical and cool is
control: a hard quick middle, a moment where everything stops, a reveal on the frame you waited for.

**The cut grid.** Pick a tempo from the personality of the piece: a beat is
60 / tempo seconds, a bar four beats (at 120: 0.5 s and 2 s). Put scene boundaries, cuts and landings
on that grid, with or without music. Below, timing is in bars and beats.

## 1. Route first

- **Continuous**: one world, a camera moving through it, objects carried shot to shot; 0-2 cuts. For
  precise, calm brands, mechanisms, a single product UI.
- **Montage**: every cut on the grid, every frame readable at once. For hype, hardware, games, sport.
- **Hybrid**: a continuous spine broken open by one or two montage bursts. Most launch films that
  should feel technical and energetic.

"One world, few cuts" (0-2 hard cuts) was the median of short UI films on social feeds and suits UI
recordings, but not launches. Of 21 launch films, 15 cut ten or more times a minute; the
music-driven ones averaged a shot every 1.8-3.5 s (median shot 1.2-2.2 s). Only UI recordings and
slow dissolve films had no hard cut.

## 2. Energy curve

Write energy 0-10 per stretch of a few seconds and look at the shape. What works:

- **Hook within 3 s**: a clear onset or first cut (14 of 21 films). Not frantic: only 3 of 18 cut
  three times in the first five seconds.
- **Climb in steps**, each adding something nameable (the camera starts travelling, the cuts double).
  A slope you cannot see is a plateau.
- **A burst near the middle**: the densest five seconds sat at about 37 % of the length (30-60 %
  typical), 5-8 cuts, about one per beat, framed by shots of 1.5-4 s.
- **The hero on the strongest point**, usually right after the burst or the stop.
- **A stop, if it earns its place**: everything freezes 0.5-1.6 s, then slams back on one frame.
  A signature move, not a requirement.
- **Resolve**: the last stretch comes down to the mark, one idea, held.

Boring shapes: a flat line at 3-5 with a hit at the end; a slow build reaching its top in the last two
seconds; the same energy in every scene. Two peaks (a small one near a third, the big one near three
quarters) work over 30 s.

## 3. Events per bar

An event is anything new to the eye: a cut, an element landing, a camera move starting or stopping,
a word, a layer entering.

| Stretch        | Events per bar | Shot / move length        |
| -------------- | -------------- | ------------------------- |
| hook           | 2-4            | moves of 0.25-0.5 s       |
| build          | 2-4, rising    | 1-2 beats per move        |
| stop           | 0-1            | hold 1-2 beats            |
| peak / montage | 4-8            | half to one beat per shot |
| resolve / mark | 1-2            | hold at least 1.5 s       |

A measured burst at 115 BPM: shots of 1.67, 1.37, 1.10, 1.00 s, then thirteen one-beat cuts
(0.50-0.57 s) within 28 ms of the beat, then 1.10 and 3.04 s. Accelerate, lock to the grid, release.
**No stretch longer than about two bars without something new**, except a planned stop.

## 4. Contrast between stretches

Change at least two at every section boundary, all of them at the peak:

- **Shot scale**: extreme close-up against wide. Open on a detail (a dot, a cursor) and pull out hard;
  punch in 2x on a number as it lands.
- **Speed**: 0.25 s hard moves against a 2 s glide; speed ramps inside a move (fast in, near-stop at
  the key frame, fast out).
- **Ease family**: hard ease-out (expo, quart) for technical products; springs only for things that
  should feel physical. Soft eases everywhere make a film sleepy.
- **Camera**: still, travelling, whipping. **Density**: one object against a grid of nine.
- **Colour or ground**: a flood to the brand colour, a flip to dark, within the palette.

A shot's speed should read as one sentence ("a short drop to street level, a fast follow, easing in
near the empty dock"), not one smoothstep for the whole film. Slow shots must grow information; even
motion stays valid for constant-speed objects and a deliberately calm piece.

## 5. Montage bursts

Shots of a beat or less, cut on the grid, each readable at a glance: "it does many things" as a
feeling, not a list.

- Real material only (outputs, stories, captures, numbers); invented filler looks like stock footage.
- One spine through it (the same dot, grid cell or position) so it reads as one move.
- Accelerate: two beats per shot, then one, then a half, then stop. Every cut lands within a frame of
  the grid and every new shot enters already moving. Outside the burst, cut on phrases and information.
- Keep the eye still and change what it sees: an anchor locked while the world behind it changes; a
  step cut on one framing (a focal-length ladder, a label per step, 0.3 s each); a spec label
  slammed in with each shot.

```js
const BEAT = 60 / 128; // seconds, tempo 128
const shots = [...document.querySelectorAll(".shot")]; // real material, stacked, opacity 0 in CSS
const beats = [2, 2, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5]; // accelerate, then stop
let t = 8 * 4 * BEAT; // bar 9, seconds
tl.label("scene:montage", t * 1000); // the timeline counts milliseconds
shots.forEach((el, i) => {
  tl.set(el, { opacity: 1 }, t * 1000);
  if (i) tl.set(shots[i - 1], { opacity: 0 }, t * 1000); // the cut, on the grid
  tl.add(el, { scale: [1.12, 1], duration: beats[i] * BEAT * 1000, ease: "linear" }, t * 1000);
  t += beats[i] * BEAT;
});
```

## 6. A camera is one transformed world

On a continuous route, put the world in one wrapper and move that wrapper. Give each move a reason:
push in to extract evidence; pull out to show the system (something new must appear); track to
follow an event; rise or orbit to reveal structure; cut to change the question; hold to let it be read.

- Frame from the key content's bounding box minus caption space and margin; judge type size at the
  output size. Merge neighbouring focuses into a pan, not an out-and-in.
- Plan poses as a list of `[time, target rect, duration]`, each fitted to the frame, with a wide and
  a detail rect per layer (out, in, out). To rotate the world, rotate an inner rig about the object's
  own centre; the outer camera only scales and translates (animating rotation and position on one
  element swings it on an arc). A slow drift (scale 1.03 to 1) keeps it from parking.
- `MokunMotion.camera(world)` does the fitting: `cam.to(tl, 3.2, { fit: el, pad: 80, duration: 1.1, ease: "inOutExpo" })`
  frames `el` in the output (seconds; `references/animejs.md`).
- Land first, then choose the curve; fast start and soft stop, or long buffer and hard stop, are
  different choices. A key fact must not appear only while the picture is blurred.

## 7. The rhythm sheet

One line per stretch, added to the beat map. Invented example, a 15 s launch for a notes app at 120:

```
stretch  bars time     energy events/bar moves
hook     1-2  0-4 s    7      3          extreme close-up on the cursor > hard pull-out on beat 3
build    3-4  4-8 s    5>7    3          cards land on beats; camera tracks right; second layer enters
stop     5    8-9 s    1      0          freeze on one word
peak     6-7  10-13 s  9      6          3x3 grid slams on half beats; punch-ins on numbers
resolve  8    13-15 s  4      1          pull back to the mark, hold 1.5 s
```

Check before coding: hook within 3 s, a burst of 5-8 cuts in five seconds, the hero on the strongest
point, two things changing at every boundary, no stretch over two bars with nothing new.

## 8. The case: boring and not

A 30 s launch for a calm personal-agent brand (a colon for a logo, a sky-to-peach gradient). The
first build matched the calm: tempo 96, one peak at 79 %, every scene the same grammar (a card
unfolds from the avatar, holds, folds back), small cards on a big empty wall, gentle eases, shots of
10 s. It passed every technical check; the user called it boring.

The rebuild kept palette and type and changed only rhythm: tempo 120 with something landing from
bar 1; an extreme close-up on the colon pulled out hard to reveal the time 7:59; a 2x punch-in as
the number counts; one wide world travelled left to right with two dots flying ahead and the camera
whipping after them (the promise "it acts before you ask" became the camera move); nine real user
stories slamming into a 3x3 grid on half beats while the camera pulled back; everything sucked into
the colon, one beat of stillness, the peak. The user scored it 80 against 60. What still cost points
was craft (a typeface, text over the UI), not rhythm. Motion per second went from a flat 0.1-1.8 to
0.4-11.1.

## 9. Check at normal speed

Frames show craft; rhythm only shows in motion. Watch at 1x, start to end, and mark every moment
attention drops: that stretch needs an event, a contrast or a cut. Measure dead time and flat motion
where you can, but only a watch says the film is boring. If a reference has strong speed and scale
contrast and your sample is one slow drift, re-order the shots; speeding everything up fixes nothing.
