# Kinetic type

Says: a claim with conviction; energy; a rhythm you can feel. · Best for: a claim, list, slogan or one number; social hooks; endings of other films.

Typography carries the piece: words slam, squeeze, stack, rotate, ride paths and change weight on the beat. It is the fastest way to make a statement memorable and the easiest to read muted in a feed. Avoid it when the viewer must understand how something works; words describing a mechanism lose to showing it.

## Look

- One idea per beat or two, never a paragraph. Two typefaces at most: a heavy grotesk or condensed display (or the brand's) plus an italic serif or mono for contrast.
- Scale contrast: a 300-400 px headline word against 28-40 px labels. The brand colour as the field; fields switch on the cut and the type inverts.
- Moves worth having: pill highlight behind the key phrase; a word swapped inside a sentence ("Not just …"); an all-caps instruction word with an italic-serif result word; punctuation as a character (the full stop becomes the brand's shape). Full stops on every line or on none: pick one.
- Text as container: an image or video inside the letterforms (`background-clip: text`), text on a path (SVG `textPath`).
- Hype variant: many hard cuts, white flashes, a little seeded glitch, the mark returning as a refrain. For a technical audience, easing names and spec callouts are content.
- Every frame must work as a poster.

## Motion

- Mostly a locked frame; when the camera moves it is a push into a letter's counter or a whip to the next word.
- 110-140 BPM grid (`references/motion-rhythm.md`): 1-2 beats per word in the build, then a break (a beat of stillness or one word), then the payoff with the most space.
- `outExpo` for slams, mask reveals for editorial lines, an overshooting spring for playful brands (`library/techniques.md`).
- Animate variable-font axes on the beat (weight 300 -> 900, width 75 -> 125) via a CSS custom property feeding `font-variation-settings`.
- Shape of a 12 s piece: three single words -> a phrase builds with a pill highlight -> break -> payoff slams -> squeeze into the wordmark (an accordion into its full stop) -> hold.

## Build

- Split text into one span per word or letter (`overflow: hidden` wrapper for masks); `anime.splitText` does the splitting (`chars`, `words`); one Anime.js timeline with a stagger per line and labels on the beats.
- Pick a font that actually has the axes you animate, load it in the page, and wait for `document.fonts.ready` before measuring.
- Keep every word readable at 1x: at least 0.4 s on screen per short word, more for long ones.

## Pitfalls

- Too many words per second to read; text that only looks kinetic (random rotations, jitter).
- System default fonts; everything centred; the same entrance for every word.
- Brand names or typos set in the wrong case.
- Calm, premium claims with nothing else moving: slow serif type alone reads as a slide. Let an object or field carry the motion (`library/languages/3d-object.md`, `library/languages/generative-field.md`).
