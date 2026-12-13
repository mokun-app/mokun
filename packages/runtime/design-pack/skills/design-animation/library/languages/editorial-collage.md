# Editorial collage

Says: this is real; look at this line; here is the argument. · Best for: commentary, news, case studies, history, brands with an editorial voice.

Real documents, screenshots, photos and clippings as physical objects: torn paper, highlighter strokes, circled lines, halftone and engraving textures; or a print-design reimagining of a product ad. The register is Vox-style journalism. Avoid it when there is no real material; without it the piece turns into fake evidence.

## Look

- Sources lie on a surface with paper texture, drop shadows and a slight rotation (2-4 degrees).
- A serif display face plus a typewriter or grotesk; halftone, engraving or riso textures; one or two ink colours.
- Paint on the image: brush strokes, arrows, circles and stickers over photos in one accent.
- Texture serves the content; if the content disappears, the texture is too heavy.

## Motion

- Hand-held-like micro drift on the whole surface. New paper slides in fast and settles with a small rotation (`outQuart`).
- A highlighter, circle or underline draws on as the line is read. Push in to the exact line and dim everything else.
- Pace: ads 0.5-1.5 s per shot; explainers slower (`references/motion-rhythm.md`).

## Build

- Each source is a div or image with `box-shadow`, a paper-grain overlay (an SVG `feTurbulence` filter or a tiled data-URI noise) and a transform; the camera is the surface's transform.
- Highlight rectangles are measured from the real rendered text (`Range.getClientRects()` on the target words after fonts are ready), never guessed; draw them as a `scaleX` from the left with `mix-blend-mode: multiply`.
- Halftone: a CSS radial-gradient dot pattern masked by the image, or a canvas pass; keep the dot size fixed in output pixels.

## Pitfalls

- Fake documents or invented quotes presented as real.
- Unreadable sources; texture heavy enough to hide the content.
- A highlight that is not on the words it claims to emphasise.
- Pairs well with: `library/languages/photo-led.md`, `library/languages/kinetic-type.md` for the headline, `library/languages/hand-drawn.md` for annotation.
