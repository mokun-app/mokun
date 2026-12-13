# Tokyo Night

> Category: Open-source system
> The Tokyo Night editor palette (Night dark, Day light) turned into an interface system for developer tools, dashboards and technical product pages with a neon-city mood.

## Visual Theme & Atmosphere

Tokyo Night is a clean, dark theme inspired by the lights of downtown Tokyo at night: deep indigo-navy surfaces, cool periwinkle text and crisp pastel neon accents in blue, cyan, magenta, green and orange. Day is its light twin - misty grey-lavender paper with the same hues deepened until they read on light. The interface built on it is technical and compact: 15px text, dense panels, recessed sidebars and wells darker than the page, hairline borders, a single blue action and syntax-style accent colours.

Upstream (folke/tokyonight.nvim, Night and Day styles as generated for the extras): every colour value and its role - editor background, darker sidebar and float backgrounds, highlight and visual-selection fills, gutter and comment greys, the foreground ramp, the terminal accents and the error, warning, info and hint colours. Mokun's pairing, not in the palette: the page/surface assignment, accent-on colour on Day, fonts, type scale, spacing, radii, shadows, motion and the active-state mix.

## Color Palette & Roles

Night (dark) is the signature; Day (light) in the root block:

- **Page:** `#1A1B26` (Day `#E1E2E7`). **Surface** (sidebars, panels, floats - one step darker): `#16161E` (`#D0D5E3`). **Highlight** (hover, line fill): `#292E42` (`#C4C8DA`); visual selection `#283457` (`#B7C1E3`).
- **Foreground:** `#C0CAF5` (`#3760BF`); secondary `#A9B1D6` (`#6172B0`); muted `#737AA2` (`#68709A`); comments and metadata `#565F89` (`#848CB5`).
- **Border:** gutter grey `#3B4261` (`#A8AECB`); soft divider = highlight; focus-edge teal-blue `#27A1B9` (`#4094A3`).
- **Accent:** blue `#7AA2F7` (`#2E7DE9`) with a page-coloured label on Night and a white label on Day; hover is the bright terminal blue `#8DB0FF` (`#358AFF`); press mixes 25% of the page colour into the blue.
- **Status:** success green `#9ECE6A` (`#587539`), warning yellow `#E0AF68` (`#8C6C3E`), error `#DB4B4B` (`#C64343`); information `#0DB9D7` (`#07879D`); hint `#1ABC9C` (`#118C74`).
- **Syntax accents:** cyan `#7DCFFF`, magenta `#BB9AF7`, purple `#9D7CD8`, orange `#FF9E64`, red `#F7768E` (Day: `#007197`, `#9854F1`, `#7847BD`, `#B15C00`, `#F52A65`).
  Day is a soft palette: body text on the page is 4.5:1, on recessed surfaces 4.0:1, and muted text about 3.7:1, so keep Day body copy at 15px or larger and never put metadata colours on a surface. Night text is 10.6:1 on the page and muted text 4.1:1. Storm and Moon variants are not part of this system.

## Typography Rules

- **Family:** Inter for display and body, then the system sans stack; JetBrains Mono for code, data and small labels, then `ui-monospace`.
- **Scale (px):** 12 · 13 · 15 · 18 · 22 · 30 · 42 · 60. Body 15px at 1.55; headings 600 weight, 1.15 line height, -0.02em tracking.
- Use mono for numbers in tables, keyboard hints, identifiers and eyebrow labels (12px, 0.04em tracking); headings stay in Inter.

## Component Stylings

- **Button:** 34px tall, 10px radius, 14px horizontal padding, 600 label. Primary = blue fill; secondary = highlight fill with a 1px border; ghost = foreground, highlight on hover. Focus: 3px blue ring at 45% (Night) or 40% (Day).
- **Input:** page fill, 1px gutter-grey border, 10px radius, 8px by 12px padding; focus border blue plus the ring; mono for code-like fields.
- **Card / panel:** surface fill, 1px border, 14px radius, 20px padding; headers in foreground, captions in muted.
- **Tabs:** inactive muted, active foreground with a 2px blue underline, hover on the highlight fill.
- **Badge:** 6px radius, 12px mono label, status colour at 15% fill with the status colour as text on Night.
- **Code block:** surface fill, 10px radius, keywords cyan, statements magenta, functions blue, strings green, constants orange, types `#2AC3DE` (Day `#188092`), comments `#565F89`, as in the editor theme.

## Layout Principles

- 4px base unit; compact rhythm of 8 · 12 · 16 · 24; panel padding 20px, dense tables with 36px rows.
- Content width 1200px with 28px desktop gutters (24 tablet, 16 phone); sidebars 248px in the surface colour beside the page colour.
- Sections: 88px desktop, 56px tablet, 40px phone.
- Layering: surface (recessed chrome) → page → highlight (hover/selected); modals use the surface colour with the raised shadow.

## Depth & Elevation

Mostly flat and tonal. Recessed chrome uses the darker surface colour; hover and selection use the highlight tone. Floating layers get one diffuse shadow: `0 8px 28px` in near-black at 60% on Night, `0 8px 24px` in the foreground blue at 16% on Day. A 1px border always accompanies the shadow. No gradients, no neon glows around controls; the only glow is the focus ring.

## Do's and Don'ts

- Do keep one blue action per view and let cyan, magenta and orange appear as syntax or chart accents.
- Do use mono for data and identifiers; keep headings in Inter.
- Do darken, not brighten, to separate chrome (sidebars, headers) from the page.
- Don't put comment grey `#565F89` on the surface or highlight tones, and don't use pure black or white.
- Don't fill large areas with accent colours; they are 5% of the screen.
- Don't use the Night accents on Day; take the Day values.

## Responsive Behavior

- Phone (<640px): one column, 16px gutters, sidebar becomes a top bar or drawer, tables scroll horizontally, buttons 40px for touch.
- Tablet (640-1023px): two columns, 24px gutters, collapsible 64px icon rail.
- Desktop (>=1024px): rail or full 248px sidebar, up to 12 columns in 1200px, hover states and keyboard hints appear.
- Type steps rather than scales fluidly (60 → 42 → 30 for display).

## Agent Prompt Guide

- Night: page `#1A1B26`, panels `#16161E`, text `#C0CAF5`, accent `#7AA2F7`. Day: page `#E1E2E7`, panels `#D0D5E3`, text `#3760BF`, accent `#2E7DE9`.
- Compact developer-tool layouts: 15px text, 10-14px radii, 1px borders, recessed panels, mono for data.
- State via green, yellow and red; information via cyan or `#0DB9D7`; one blue action per view.
- Provide both themes by switching role values; do not invert the Night palette to make Day.
- Do not use the Tokyo Night logo or imply the page is the official theme.
