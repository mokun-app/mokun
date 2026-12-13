# Depth: the interface in space, real objects in a real space

A film that only slides flat panels around reads as slides, however well it is cut. Depth is what makes a
shot feel built: the camera swings round the interface, layers separate and pass each other, a logo
stands as an object with light on its edges, and foreground, subject and background move at different
speeds. Offer it as one of the three directions, never all three, and recommend it only when the
product and brief suit it (a premium launch, an object, an interface with layers worth separating).
When it is chosen, it carries the whole piece (below).

## Two routes, one camera

- **Interface in space (CSS 3D):** the real interface as layers in depth (screenshots, crops, pieces
  rebuilt in code). Sharp text at any distance, real layouts; weak at light, shadow and material.
- **Objects in a studio (Three.js):** the product's things as objects (logo extruded, screenshots on a
  device or cards). Hero shots, hardware, light and material; weak at UI text up close (put a DOM layer
  on top, or a canvas texture for a short label).

**CSS route.** A world element, absolutely placed, holds the layers. Its parent gets `perspective`
(about 1200 to 2000 px) and `perspective-origin` at the frame centre; the world gets
`transform-style: preserve-3d`; each layer sits at `transform: translate3d(x, y, z)` (y down, z toward the
viewer) and may rotate a little. Lift the panels of an interface apart in z (60 to 400 px) and let them
settle. The camera is the inverse transform on the world (below).

**Three.js route.** For setup, light and the scene skeleton see `references/threejs.md`.
The same camera poses drive both routes; a film can use both, a 3D opening on the logo and then
the interface in space, by posing the Three.js camera from the same list of planned poses over the same page
coordinates.

## The camera

A pose is a target (a point `[x, y, z]` in the world's page coordinates, or an element), a distance, yaw,
pitch and roll (degrees). Moves interpolate angles and distance, so the camera travels on arcs round its
target instead of sliding in straight lines. The kit applies the pose as the inverse transform on the world;
you plan the poses and add each move to the one timeline (`references/animejs.md`; the kit counts seconds,
the timeline milliseconds):

```js
// world: the element holding the layers; width/height: the fixed stage size
const cam = MokunMotion.space(world, { perspective: 1600, width: 1920, height: 1080 });
cam.set({ target: [960, 540, 0], distance: 600, yaw: 45, pitch: 8, roll: 3 }); // frame zero
cam.to(tl, 0, { distance: 1600, yaw: 12, pitch: 0, roll: 0, duration: 1.6, ease: "outExpo" });
cam.to(tl, 3, {
  fit: "#price-card",
  pad: 60,
  duration: 1.1,
  ease: "inOutExpo"
}); // push to a detail
```

Distance 1600 equals the flat page; smaller is closer. Whatever a pose leaves out stays as the previous
move ended. Flip a rotation's sign if a move turns the wrong way.

Every move has a subject and ends on something. Starting points, not rules:

- **Swing reveal (an opening).** Frame one is close and oblique on the real thing (distance a third of
  the final, yaw 40 to 55 degrees, a few degrees of roll), then `outExpo` over 1.5 to 1.8 s to the
  establishing angle. The first second carries most of the piece's motion; the frame is already full.
- **Orbit drift.** During a hold, yaw 10 to 25 degrees with `inOutSine`: layers slide past each other
  (parallax) and an object turns its light. A hold without it is dead time.
- **Push to a detail.** Target the element and shrink the distance in 0.9 to 1.3 s `inOutExpo`; in a
  studio, let focus follow the target so the push is also a rack focus.
- **Crane / pull-back.** Distance times 1.5 to 2, pitch up 15 to 25 degrees, yaw across 30 to 50 degrees
  in about 2 s: shows the space and the whole object after a close section.
- **Land.** The last move settles on the hero frame, the object to one side and the type on the other.
  Ending with a zero pose (all rotations 0, z = 0) lands exactly on the flat layout; layers collapsing
  into the flat interface is a strong ending.
- Never spin without a target, never cut through an object, never end a move on empty space. A dark
  side or the back of a slab filling the screen reads as a black flash: look at the first frame and the
  middle of every swing.

**Plan every pose; never read live state.** Give every move its full pose, in timeline order, rather than reading
the camera's current values while you build: a move built from live state depends on which frame was rendered
first, so a seek and the export differ. `cam.to` takes explicit poses for this reason.

**A pull-back through nested UI reads as a slideshow** (one small window shrinking step by step). Go out
and in: pull out to reveal a layer, push in to the one thing it added, pull out again. Drive the camera
from one list of `[time, rect, duration]` entries, each layer with a wide and a detail rect, and keep a slow
drift (scale 1.03 to 1) between moves. To turn the whole world, rotate an inner rig about the object's own
centre and let the outer camera only scale and translate.

## When depth is chosen, the whole piece is in space

Pieces that take the depth direction and then fall back to flat cuts use depth as a trick
for the first two seconds. A depth piece is one space the camera travels through.

- **Every stretch has a camera move in space.** Lists, proofs and features are stations in the same world
  (cards standing in depth, panels lifted off the interface, objects on a studio floor). The camera goes
  from one to the next: an orbit through a row, a push past a near layer into the next, a crane over all.
  A cut on the beat is fine, but the shot after it is also in space.
- **Transitions go through space:** fly through a layer into what is behind it, pull back until the last
  scene is one card among many, rack focus near to far, whip along the row. Prefer these to 2D wipes.
- **Flat is the exception**, one deliberate beat at most (a slammed word, the pause before a drop), then
  back into space. The end may land flat; that is a landing, not an escape.
- **Plan it in the treatment:** name each stretch's camera move and where each station sits (x, y, z), so
  the piece is one route, not a deck with a 3D cover. Look at a frame from every stretch; if it could be a
  flat slide, give it its move.

## A fine space

What separates a model in a void from a place:

- **A floor and wall that do not end.** A studio sweep (a curved floor-to-wall backdrop) in the product's
  ground colour, with the object's soft shadow on it. A hard horizon or a black void reads as unfinished.
- **Light with dark parts.** Two soft boxes and a dark floor make metals read as metal. All-bright makes
  them white and weightless; none turns them black (on white backgrounds too).
- **Layers at three distances:** something close that passes the lens during moves, the subject, and
  something behind. Crops of the same screenshot (or `background-position` on a page) are free real
  material.
- **Depth of field sparingly.** Keep the aperture small: blur that hides the product is worse than none.
  In CSS, a slight `filter: blur(1px to 3px)` on the nearest and farthest layers only, set on the layer
  itself.
- **Small life and contact shadows.** Objects float a few hundredths of a unit, a panel turns a degree; a
  soft shadow under each object anchors it.

## Real material in 3D

- **The logo:** the real SVG, extruded, each filled path in its own colour. Never retype or redraw a logo
  as 3D text.
- **The interface:** real captures on a device or as floating cards, or the capture cut into layers in a
  page world. Pieces that must change (typing, a reply arriving, a counting number) are rebuilt in code at
  the same size, traced from the capture.
- **Captures keep their colours:** screens and cards use an unlit material (`MeshBasicMaterial`, or
  `toneMapped: false`), so tone mapping and lights do not wash out the interface. A device body is
  clearcoated and slightly metallic, with a faint glass over the screen to catch the studio.
- **Product objects** are built from the product's own shapes (icon paths, screens), not a stock model.
- **Text in WebGL:** short labels on a canvas texture after the fonts have loaded; anything longer stays
  in the DOM over the canvas.

## How it stays right

- **Containing block trap:** a plain wrapper around absolutely positioned full-frame layers has zero
  height. The moment a move gives it a transform, it becomes their containing block and every `inset: 0`
  layer collapses. Give any wrapper you will scale or move `position: absolute; inset: 0` (or a size)
  first.
- **Origin trap:** an element scaled about its top-left corner and then exited with a scale about its
  centre jumps on the first frame of the exit. Keep one transform origin for both, and compute x/y so it
  shrinks toward the point you want.
- **A page world flattens** when an element between the world and a layer has `overflow` other than
  `visible`, `filter`, `opacity` below 1 or a blend mode. Put those on the layer itself, and keep layers in
  front of the camera.
- Textures and fonts are loaded before the first frame (`references/video-export.md`).
