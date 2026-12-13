# Color science for palettes

How to build a palette that holds together, measured instead of eyeballed. Use with
`references/craft/color.md` (how to use a palette on a page).

## Work in OKLCH

- Write and derive colors in `oklch(L C H)`: equal steps in `L` look like equal steps in
  lightness, unlike HSL. Keep the hue `H` fixed along one ramp, nudging it a few degrees toward
  warm at the light end and toward cool at the dark end only when the ramp looks dull.
- A ramp of 9–11 steps: lightness from about 97 % to 20 %, chroma highest in the middle (steps
  500–600) and tapering toward both ends — very light and very dark colors cannot hold much
  chroma, and forcing it clips out of the sRGB gamut. Check every step is inside sRGB (CSS
  `color(srgb …)` conversion, or the browser clamps it silently).
- Derive states from the base, not from new picks: hover −4 to −6 % `L`, pressed −8 to −10 %,
  a soft tint at 94–96 % `L` with a fraction of the chroma.

## Relationships

- One accent hue plus neutrals tinted toward it (chroma 0.005–0.02) reads as designed; pure grey
  neutrals next to a saturated accent read as unfinished.
- A second accent sits 120–180° away on the hue wheel or shares the accent's hue at a very
  different lightness; analogous sets (30–60° apart) are calm, complementary sets loud.
- Status colors keep their meaning (green success, amber warning, red danger) but are tuned to
  the palette's lightness and chroma so they belong to it.

## Contrast — compute it

- WCAG 2 ratio from relative luminance: `(L1 + 0.05) / (L2 + 0.05)` with the lighter color as
  `L1`; 4.5:1 for body text, 3:1 for large text and UI parts. Compute it, never estimate.
- For dark themes and thin or small text, also check APCA (Lc): about 75 for body text, 60 for
  large text, 45 for UI parts — WCAG 2 overrates some light-on-dark pairs.
- Text on the accent: test both ink and white on it and keep the one that passes; when neither
  does, the accent needs a darker text variant for fills with labels.

## Palettes for data

- Categorical: up to 8 series, distinct in hue **and** lightness so they survive grayscale and
  color-vision deficiencies; the first series is the accent; avoid red / green as the only
  difference.
- Sequential: one hue, lightness from light to dark (never a rainbow); diverging: two hues meeting
  at a neutral midpoint that means "zero" or "average".
- Light and dark themes get their own series values with the same order and meaning.

## Naming

Name tokens by role (`--accent`, `--surface`, `--danger`); name swatches for people by what they
look like (a real color word plus a modifier: "deep teal", "warm sand"), and keep the value next
to the name.
