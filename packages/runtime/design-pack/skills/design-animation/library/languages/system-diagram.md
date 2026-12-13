# System diagram

Says: this is how the pieces connect and what flows between them. · Best for: infra, APIs, agent workflows, data pipelines, security, any multi-step process.

Boxes, nodes and devices connected by paths along which packets, particles or tokens travel: an architecture, "how a request goes from prompt to answer" in seven steps. Isometric or flat. Avoid it when consumer emotion is the goal.

## Look

- A fixed layout of components that stays put; the motion is the flow, not the furniture.
- Colour = data type; one speed per channel. Isometric 30-degree projection for "product-y" infra, flat 2D for clarity. A light paper look works as well as a dark one.
- A step index (`03 / 07`) and one-line captions. Keep the system legible at 1x before any zoom.

## Motion

- Packets travel at a constant rate (constant speed reads as data), so use linear easing on them.
- Components react when they receive: a pulse or light-up with a small spring (`library/techniques.md`), counters tick.
- The camera pushes to the active component and pulls out at the end to show the whole system (`references/motion-rhythm.md` for pacing the steps).
- One focus at a time: dim inactive parts to 30-40 % rather than animating everything.

## Build

- Channels are SVG paths. A packet is an element whose position comes from `path.getPointAtLength(progress * path.getTotalLength())`, with `progress` animated linearly on the timeline (animate a proxy, write the transform in `onUpdate`); orient with a second sample slightly ahead.
- Several packets on one channel: offset their progress by a fixed gap, wrap with modulo.
- Isometric: draw in flat coordinates inside a group with `transform: rotateX(60deg) rotateZ(45deg)` (CSS 3D) or the equivalent SVG matrix.
- Route paths on a grid with right angles and rounded corners; derive node anchors from the layout so edges follow if a box moves.

## Pitfalls

- Everything flows at once, so there is no focus.
- Paths crossing into spaghetti; reroute or split into layers.
- Decorative particles with no data meaning.
- Pairs well with: mechanism for the idea inside a node, cursor-demo for the product on the end of the pipeline.
