# Colour for motion pieces

Colour is the first thing a viewer judges and the quickest way for a piece to look like every other
generated one. Strong product designers do not pick colours; they find them, then build a small
system around them: a few roles, fixed proportions, a reason for every hue.

Without a method, an agent falls back on its own default. In a test, three agents given only a
README each produced nine key frames: six were near-black with one warm accent (terracotta, amber,
vermilion) and bone-white type, and all three directions of one product shared that pattern. Every
card said it "differed from the house style", because the house style had been described by names
(a font, a lime accent), so the agents avoided the names and kept the pattern.

## 1. Find the colours before choosing any

Work down this list and write where each colour came from:

1. **The brand's own values.** Read them, do not eyeball them: the site's CSS (custom properties, the
   theme-color meta, the most frequent hex values), the logo file, the app icon, a brand page. A hex
   with a source beats any adjective.
2. **The product itself.** Its interface (sample pixels of real screenshots), its hardware finish, the
   things it makes. A palette that frames a UI starts from that UI's own neutrals, so the interface
   sits inside the piece instead of on top of it.
3. **The world of the idea.** The material the name or promise lives in, taken from a real reference
   you can sample: specimen paper, wet clay, anodised metal, a terminal's phosphor. Sample it; do not
   turn an adjective into a hex.
4. **Invention, last,** and labelled "invented: no brand colours found" on the card.

A project with only a README still has colours (badges, images, its outputs, its social image): look first.

## 2. Build a system, not a pick

| Role                    | Job                                                             | Typical share of the frame |
| ----------------------- | --------------------------------------------------------------- | -------------------------- |
| ground                  | the world it happens in                                         | most of it                 |
| surface                 | panels and cards, one or two steps off the ground               | a fifth or so              |
| ink, muted ink          | type and lines                                                  | small                      |
| accent                  | one meaning only: the new thing, the action, the result         | a few per cent             |
| flip / flood (optional) | the ground inverts, or the accent fills the screen, on one beat | a moment, once or twice    |

- **Value first.** The frame reads in greyscale: hierarchy comes from lightness steps, colour adds
  meaning. Desaturate a still; if the subject disappears, colour is doing composition's job.
- **Neutrals with a small, chosen bias.** Tint greys slightly cool or warm, rarely more than a whisper.
  An unexamined warm brown-black or cream reads as generated.
- **Few hue families.** One family plus neutrals, or two in a chosen relationship (complementary for
  tension, analogous for calm). Three saturated hues of equal weight look cheap.
- **Saturation has one home.** A neutral world with one saturated accent, or a saturated field behind a
  neutral subject. Medium saturation everywhere is the mud between the two.
- **Light is part of the colour.** A lit ground (falloff, vignette, grain, a screen's glow, all in the
  same hue) reads as a place; a flat hex fill reads as a slide.
- **Type is neutral.** In every measured film with type it was neutral white or neutral black. Small
  text needs at least 4.5:1 against its ground (compute it from relative luminance, never estimate).
- **The accent is scarce so it means something.** On every element it marks nothing; flooding the
  screen is an event placed on a beat.

## 3. The product's colours first; directions differ in how they use them

A piece about a product is in the product's colours: the ones its site, interface, logo and packaging
really use. An orange brand stays orange. The three directions differ in language, structure and
material, and in how they use that one palette:

- **Product colour:** the interface or finish sets everything (most software, hardware, a strong brand).
- **Neutral world, one signal:** the brand's ground plus its single accent, with one meaning.
- **Natural light:** real footage or photos carry the colour, graphics stay neutral.
- **Material:** paper, metal, clay or glass, sampled and lit.
- **Colour fields:** full-screen saturated grounds that switch on the cut. Only when those colours are
  the product's own (its skins, themes, a palette tool); never invented to add energy.

Invent colours only when the product has none to give, and say so on the card. Then vary the ground's
value and hue family across the directions.

## 4. The house look, as patterns

These combinations make a piece interchangeable with what every other agent produces. Avoid them in
invented palettes; when the brand's real values are one of them, use them and say so on the card:

- dark ground, one warm accent (terracotta, amber, vermilion, orange), bone or cream type, often a
  serif display;
- warm off-white or cream ground, a serif or giant grotesk, an orange-red or terracotta accent;
- near-black with an acid lime or green;
- a purple-to-blue gradient; neon on a GitHub-dark ground;
- the same "neutral plus one accent" strategy in every direction.

Changing the hex or the font while keeping the pattern does not count.

## 5. The palette line on each direction card

```
Palette: ground #EEF0EC 70 · surface #DCE2DA 15 · ink #15201B · accent #2F6BFF 5 — from: site CSS (--brand), UI screenshot neutrals
```

Roles, hex values, shares of the frame where they matter, and the source after the dash. Keep it a
separate line that can move between directions: people choose colour apart from composition and
rhythm ("A's palette with C's composition"). Show the swatches beside the key frames.

## 6. What 21 launch films did (measured on the first minute of each)

- **Colours were found, not invented** in 19: brand values, the product's finish or interface, the light
  of the footage. Designed from nothing: 2.
- **The ground follows what the piece carries.** 10 mostly dark, 8 mostly light, 2 mixed; hardware leaned
  dark (6 of 9), software leaned light (5 of 10 against 3 dark). "Tech needs black" did not hold.
- **The accent was scarce.** In 12 films no frame had more than 5 % strongly saturated pixels. Designed
  single accents sat on the point being operated (a dot on the selected file, a cursor, an outline on the
  chosen item), about 1 % of the frame.
- **Floods were rhythm.** Full-screen designed colour appeared in 4 films, all energetic ones (three
  colours rotating behind white cards; five saturated grounds changing on the beat).
- **The two house patterns** (section 4) appeared in 0 of 21. Warmth on dark came from the product's
  finish, a beam of light or the footage.

## 7. Colour over time

Energy comes from motion and cutting, not from changing colours. Plan colour per stretch: a ground flip
at the stop, a flood on the drop, colour fields switching through a burst, the brand's ground again at
the end. Without such a plan the piece is flat; with colour changes standing in for motion it is noisy.

## 8. Check

- Desaturate a key frame: the hierarchy still reads.
- View it small, on both a light and a dark surround.
- Put it beside the brand's own site or screenshots: does it look like it belongs to them?
