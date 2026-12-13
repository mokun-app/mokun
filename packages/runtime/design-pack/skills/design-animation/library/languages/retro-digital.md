# Retro digital

Says: built by people who get the culture; playful edge; nostalgia. · Best for: developer tools with personality, games, music, products for internet natives, CLI tools.

8-bit and dithered imagery, pixel dissolves, CRT scanlines, terminal output, ASCII, brutalist layouts, glitch cuts. Mostly a seasoning: lay it over `library/languages/kinetic-type.md` or `library/languages/showreel.md` rather than building a whole piece from it. Avoid it where trust and calm are the brand (finance, health).

## Look

- Bitmap fonts or monospace; hard pixel edges (`image-rendering: pixelated`), dithering. Limited palettes: CGA, Game Boy greens, one neon on black.
- Terminal typing with real commands and real output taken from the actual tool, not invented.

## Motion

- Pixel dissolve, scanline wipes and glitch slices on the beat (`references/motion-rhythm.md`); stepped easing (`steps(n)`) for sprite and type feel.
- Short glitch bursts of 2-4 frames; cut hard, never fade.

## Build

- Render at a low internal resolution on a small canvas (for instance 320x180) and scale up with CSS `image-rendering: pixelated`, so every pixel stays crisp.
- Pixel dissolve: divide the frame into blocks and reveal them by a seeded threshold order (`progress > rank_i`), sampling the block colour from the source.
- Glitch: slice the image into horizontal bands and offset them by seeded values for 2-4 frames; split RGB channels by a pixel or two.
- Scanlines: a repeating-linear-gradient overlay at low opacity; a faint curvature or vignette is enough.
- All randomness seeded so previews and exports match.

## Pitfalls

- Glitch everywhere, so nothing is readable.
- Fake terminal output.
- Retro texture on a premium brand.
- Smooth anti-aliased scaling that blurs the pixels.
