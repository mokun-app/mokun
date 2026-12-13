# Character

Says: emotion, humour, personality; this product has a heart. · Best for: stories, consumer and kids' products, brand personality, explaining agents as characters, social content.

A character (a mascot, a small agent, a voxel creature, a rubber-hose figure) acts out the story. Avoid it when the audience needs facts fast.

Evidence: in a sample of real launch films, animated characters were absent; the stories there were told by real people (see `library/languages/talking-head.md` and `library/languages/photo-led.md`). Use a character when the brand has a sense of humour or the subject is naturally personified, not as decoration; a mascot added to a film that does not need one is a defect.

## Look

- Every character is drawn in code (SVG groups or canvas) for this brief: invent a distinct silhouette from the brand's shapes and colours, with a small set of expressions where the eyes do most of the acting. Do not reuse a stock cartoon character.
- A simple world (a desk, a stage, a diorama) with props that matter to the story. Flat fills, 2-3 tones, one outline weight.
- The vignette variant: a small self-contained scene with no product in it (a creature on a bike, four seasons through a train window). It spreads on mood or a joke and explains nothing.

## Motion

- The principles, visibly: anticipation, squash and stretch, overlap, follow-through, arcs, easing. Bodies use springs with real overshoot (`library/techniques.md`).
- Staging like animation: wide to establish, medium for action, close for reaction. Hold after the punchline (`references/motion-rhythm.md`).
- Story beats have a turn and a payoff: a gag, a reveal, a callback.

## Build

- Rig as nested SVG groups: body > limbs > hands, each pivot set with `transform-origin` (or `svgOrigin`) at the joint; animate rotation per joint on one Anime.js timeline. Parent motion is followed by children with a small delay (overlap).
- Squash and stretch: scale on the axis of motion with the opposite axis compensated to keep area roughly constant.
- Blinks and breathing: short seeded loops, never in sync across characters.
- For a 3D or voxel character use Three.js (`library/languages/3d-object.md`) with the same rigging idea in a scene graph.

## Pitfalls

- A character with no goal.
- Stiff linear motion; uncanny faces (simplify, do not render realistically with primitives).
- A mascot bolted onto a film that does not need one.
- Pairs well with: flat-world, hand-drawn.
