# Catppuccin

> Category: Open-source system
> A soft, pastel-on-twilight palette turned into a full interface system: Latte for light, Mocha for dark, for tools, dashboards and personal sites that should feel calm and warm.

## Visual Theme & Atmosphere

Catppuccin describes itself as the middle ground between low- and high-contrast themes: pastel accents on muted violet-greys, never harsh. Latte is a creamy lavender-white with deep slate text; Mocha is an inky violet-black with soft, glowing accents. The interface built on it is rounded, quiet and a little cosy: big radii, tinted shadows, generous line height, one mauve accent.

Upstream (catppuccin/palette 1.8.0 and the style guide): all colour values and their roles - base, mantle and crust for panes, surface 0-2 for elements, overlay 0-2 for borders and subtle text, text and subtext, the fourteen accents, and the rules for links, success, warnings, errors and text on accent. Mokun's pairing, not part of the palette: the type scale and fonts, spacing, radii, shadows, motion, the hover mix and the choice of mauve as the single UI accent.

## Color Palette & Roles

Latte (light), with Mocha (dark) in parentheses:

- **Base (page):** `#EFF1F5` (`#1E1E2E`). **Mantle (panels, cards):** `#E6E9EF` (`#181825`). **Crust (deepest, wells):** `#DCE0E8` (`#11111B`).
- **Surface 0 / 1 / 2 (fills, hover, borders):** `#CCD0DA` `#BCC0CC` `#ACB0BE` (`#313244` `#45475A` `#585B70`).
- **Overlay 0 / 1 / 2:** `#9CA0B0` `#8C8FA1` `#7C7F93` (`#6C7086` `#7F849C` `#9399B2`) - overlay 1 for subtle text, overlay 0 for inactive borders, overlay 2 at 20-30% for selection.
- **Text:** `#4C4F69` (`#CDD6F4`); subtext 1 `#5C5F77` (`#BAC2DE`) for sub-headlines and labels; subtext 0 `#6C6F85` (`#A6ADC8`).
- **Accent (UI):** mauve `#8839EF` (`#CBA6F7`), label in base colour; hover and press mix 14% and 24% of the text colour into it.
- **Status:** success green `#40A02B` (`#A6E3A1`), warning yellow `#DF8E1D` (`#F9E2AF`), error red `#D20F39` (`#F38BA8`); links and tags blue `#1E66F5` (`#89B4FA`).
- **Other accents:** rosewater `#DC8A78`, flamingo `#DD7878`, pink `#EA76CB`, maroon `#E64553`, peach `#FE640B`, teal `#179299`, sky `#04A5E5`, sapphire `#209FB5`, lavender `#7287FD` (Mocha: `#F5E0DC` `#F2CDCD` `#F5C2E7` `#EBA0AC` `#FAB387` `#94E2D5` `#89DCEB` `#74C7EC` `#B4BEFE`). Lavender marks the active border and focus ring; rosewater the cursor.
  Legibility comes first: put base-coloured text on accent fills, and keep overlay 1 for metadata, not for body copy. Frappé and Macchiato, the two mid flavours, are not part of this system.

## Typography Rules

- **Family:** Nunito for display and body (rounded, open), falling back to `ui-rounded`, the system sans stack and `sans-serif`; code in JetBrains Mono, then `ui-monospace`.
- **Scale (px):** 12 · 14 · 16 · 20 · 24 · 32 · 44 · 60. Body 16px at 1.6 line height; headings 1.2 with -0.01em tracking.
- **Weights:** 400 body, 600 labels and buttons, 800 for the single hero headline.
- Sentence case everywhere; sub-headlines and labels use subtext 1.

## Component Stylings

- **Button:** 40px tall, 12px radius, 16px horizontal padding, 600 label. Primary = mauve fill with base-coloured label; secondary = surface 0 fill; ghost = transparent until hover (surface 0). Focus shows a 3px lavender ring at 45%.
- **Input:** surface fill (mantle), 1px surface 1 border, 12px radius, 10px by 14px padding; focus border lavender plus the ring; placeholder in overlay 1.
- **Card:** mantle fill, 1px surface 0 border, 16px radius, 24px padding, no shadow until hovered, then the raised shadow.
- **Tag / pill:** blue text on a 15% blue tint, 8px radius or full pill, 12px label.
- **Alert:** 12px radius, 4px left bar in the status colour, tinted background (status colour at 12%), text colour unchanged.
- **Code:** mantle block, 12px radius, mono 14px; keywords mauve, strings green, numbers peach, comments overlay 2.

## Layout Principles

- 4px base unit; the usual rhythm is 8 · 16 · 24 · 32; cards and sections breathe at 24px internal padding.
- Content width 1120px, gutters 24px (20 on tablet, 16 on phone).
- Sections: 96px desktop, 64px tablet, 40px phone. Text columns stay under 68 characters.
- Panels (mantle) sit on the page (base); inset wells (crust) sit inside panels.

## Depth & Elevation

Mostly flat with tone: crust → mantle → base → surface 0-2 is the whole ladder. Raised elements (menus, popovers, hovered cards) use one soft shadow, `0 6px 20px` in the text colour at 14% for Latte and in crust at 55% for Mocha. Borders are surface 1 or surface 0, 1px, never darker. No glass, no neon glows.

## Do's and Don'ts

- Do pick one accent per screen (mauve) and let blue handle links and tags.
- Do use base as the label colour on every filled accent.
- Do keep Mocha text at `#CDD6F4`, never pure white.
- Don't use overlay colours for body text or crust as a card fill on Latte.
- Don't mix more than three accent hues in one view; reserve green, yellow and red for status.
- Don't use sharp corners; the smallest radius is 8px.

## Responsive Behavior

- Phone (<640px): one column, 16px gutters, 16px body, cards full width, 40px buttons stay full width in forms.
- Tablet (640-1023px): two columns, 20px gutters, sidebars collapse into a top bar.
- Desktop (>=1024px): up to 12 columns within 1120px, 24px gutters, sticky side panels in mantle.
- Fluid headings step down along the scale (60 → 44 → 32); radii and shadows do not change.

## Agent Prompt Guide

- Latte page `#EFF1F5`, panels `#E6E9EF`, text `#4C4F69`; Mocha page `#1E1E2E`, panels `#181825`, text `#CDD6F4`.
- Rounded, airy layouts: 12-16px radii, 24px padding, 1.6 line height, one mauve action per view.
- Status colours only for state; links and tags in blue; focus in lavender.
- Offer both flavours by switching the role values; keep contrast above 4.5:1 for text by using text, subtext 1 or subtext 0.
- Do not use the Catppuccin logo or mascot, and do not call the result the official theme.
