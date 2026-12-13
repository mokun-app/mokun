# Continuous morph

Says: one coherent, crafted system; everything flows from one idea. · Best for: consumer or design-led products, launch stings, loops where UI components are the subject.

A single element (a pill, a dot, a card) never leaves the screen. It morphs through UI states and scenes (button -> loader -> check -> island -> player -> slider -> tabs -> chart -> command palette -> toast -> button), caused by a cursor and the beat. Nothing fades or blurs; at most a few hard cuts on the drop. Among popular AI-made launch films it was the most reliable style (every top example cleared a few hundred likes, median about 1,400), but rare as the default: it is a craft piece. Avoid it when the audience must read dense real UI (`library/languages/cursor-demo.md`) or the story has real-world settings that need cuts.

## Look

- The product's own canvas, components, accent and UI font. A warm off-white canvas, black and white components and one lime or orange accent is by now a house style: copy the motion, not the look, unless the brand really looks like that.
- Real photos may appear inside shapes (an iris into a photo).
- Banned: bouncy easing, particle bursts, glows, gradients on UI chrome, crossfades, blur-ins, 3D flips, holds over 1 s.

## Motion

- Springs everywhere, small overshoot at most; the edges of stretchy things on separate springs (a tab indicator's leading edge runs ahead of its trailing edge). Spring recipe: `library/techniques.md`.
- Floods: `outExpo`; camera: `inOutQuart`, one move per scene, each state fills the frame.
- Something happens on every beat (120-130 BPM grid, see `references/motion-rhythm.md`); energy builds to the drop, where the hero moment sits. A 15 s sting is 7-8 bars with holds of 1 s or less.
- Last frame equals first frame, so it loops: cursor position and velocity must match at the seam.

## Build

- Write a state table: `[{at, w, h, r, fill, content}]`. The hero's box at time `t` is a pure function of that table: for each property, sum a spring-eased step per state change. Drive it from one Anime.js timeline (animate a proxy object and apply it in `onUpdate`) or by rendering from `t` directly.
- Each state's inner content is its own element with enter/exit masks timed to the morph, so text never overlaps mid-morph.
- Flood: a circle grown from the source's centre to a radius past the farthest corner in about 0.35 s, with a z-index above what it covers; the next scene's shape is cut from it.
- Variant: one ball or cursor travels through the product world and every place it touches turns into the next scene.
- Skeleton to adapt: button, loader, check, island, player (play/pause morph), scrub, slider stretching past max, toggle, liquid tab indicator (the drop), tabs opening into a self-drawing chart, collapse into a command palette, typing, toast, back to the button. Replace the states with the product's real components in the order of its story.

## Pitfalls

- The shape teleports: a state change without a visible path.
- Each state is a "slide" with identical timing; it becomes a template.
- Text overlapping during a morph (content not masked separately).
- A loop that stutters at the seam.
- Pairs well with: kinetic-type for the last line, liquid-glass for iOS-flavoured consumer products, photo-led when the product is about images.
