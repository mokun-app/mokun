# Showreel

Says: range and mastery (and: this tool or model can do all of this). · Best for: capability showcases, agency or portfolio pieces, model releases.

A designer's reel: 5-8 short sections, each a different technique or style, held together by a spine of one colour system, HUD chrome (corner brackets, timecode, `02 - EASING`), a recurring shape and one beat grid. Avoid it when a product needs one clear message; a reel is about the maker, not the user.

## Look

- The spine shows in every section: palette (for instance orange, electric blue, cream, black), chrome, a recurring dot or shape. Chrome should be texture or given time to read.
- One technique per section: an easing demo, a morph, a pattern propagating, a point cloud, a kinetic word, a particle formation, a character. Meta content works: animation about animation (labelled curves, a principles checklist).
- Common openers and closers: one dot breathing on an empty ground; the frame flipping black and white between sections; the editor itself on screen (curves, handles, playhead); a spec card at the end. They are clichés of the genre: use them knowingly.
- Gallery variant: a grid of pieces that play as they scroll into view. Race variant: three versions side by side with live readouts.
- Change the palette, type and copy to the maker's own; the cream-and-black, orange-red, giant-grotesk "motion designer" reel is the default everyone makes.

## Motion

- Measured on popular AI-made reels: the strongest were about 15 s with roughly 8 sections of 1-1.3 s, two beats each at 120-130 BPM; reels of 30 s and more with 1.5-3 s sections did markedly worse (the length was set by the prompt, so this shows what people asked for, not proof that shorter always wins).
- Every cut on a downbeat; each section internally fast-slow-fast; sections of different lengths and energy (`references/motion-rhythm.md`).
- Transitions carry a shape from one section into the next (a dot becomes the next scene).

## Build

- Sections as separate groups in one world on one Anime.js timeline, each a function of its local time; the spine (chrome, palette variables) is global. Show only the active section; place sections with timeline labels on the beats.
- Reuse the techniques in `library/techniques.md` and borrow section ideas from `library/languages/kinetic-type.md`, `library/languages/modular-grid.md`, `library/languages/generative-field.md`.

## Pitfalls

- No spine: it becomes a random effects compilation.
- Equal-length, equal-energy sections.
- Small mono readouts on screen for a second (unreadable).
- Two sections with different grading spliced together.
- Results vary wildly; a reel buys a high ceiling, not a floor. For a reliable result start from a clear single-message treatment.
