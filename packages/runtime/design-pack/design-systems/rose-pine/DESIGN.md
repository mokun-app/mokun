# Rosé Pine

> Category: Open-source system
> A muted, soho-evening palette turned into an editorial interface system: Dawn for light, Main for dark, for portfolios, writing tools and calm product pages.

## Visual Theme & Atmosphere

Rosé Pine calls itself "all natural pine, faux fur and a bit of soho vibes for the classy minimalist". Dawn is warm paper - cream pages, a lavender-slate ink, and rose and gold in small doses. Main is a late-evening plum-black with dusty pastel accents. The system built on it is editorial and restrained: a serif for headlines, lots of air, 1px hairlines, one iris accent, and colour used like punctuation.

Upstream (rose-pine/palette): every colour and its role - base, surface and overlay for layers, muted, subtle and text for ink, highlight low, medium and high for fills and borders, and the six accents love, gold, rose, pine, foam and iris. Mokun's pairing, not in the palette: fonts, type scale, spacing, radii, shadows, motion, the iris-as-accent choice, the hover mix, and which accent stands in for success.

## Color Palette & Roles

Dawn (light), with Main (dark) in parentheses:

- **Base (page):** `#FAF4ED` (`#191724`). **Surface (panels, inputs):** `#FFFAF3` (`#1F1D2E`). **Overlay (raised panels, active tabs):** `#F2E9E1` (`#26233A`).
- **Highlight low / med / high:** `#F4EDE8` `#DFDAD9` `#CECACD` (`#21202E` `#403D52` `#524F67`) - cursor line, selection and hover, borders. Hairlines use high; row dividers use medium.
- **Text:** `#575279` (`#E0DEF4`). **Subtle** (secondary text, inactive items): `#797593` (`#908CAA`). **Muted** (comments, disabled, metadata): `#9893A5` (`#6E6A86`).
- **Accent (UI): iris** `#907AA9` (`#C4A7E7`) for primary actions, links and hints; label in surface colour on Dawn and base colour on Main; hover and press mix 14% and 24% of the text colour into it.
- **Love** `#B4637A` (`#EB6F92`) - errors, destructive. **Gold** `#EA9D34` (`#F6C177`) - warnings, highlights. **Rose** `#D7827E` (`#EBBCBA`) - soft emphasis, changed items. **Pine** `#286983` (`#31748F`) - the palette's green; success on Dawn. **Foam** `#56949F` (`#9CCFD8`) - information; success on Main.
  Contrast is deliberately gentle: ink on page is 6.7:1 on Dawn and 13:1 on Main, subtle text about 4:1 on Dawn, and iris on Dawn is 3.5:1, so primary buttons use 16px semibold labels and body links stay underlined. Muted is for metadata, never for reading text. The Moon variant is not part of this system.

## Typography Rules

- **Display:** Fraunces, then `Iowan Old Style`, `Palatino Linotype`, Georgia and `serif`; weight 400-600, -0.02em tracking, line height 1.15.
- **Body and UI:** Inter, then the system sans stack; 16px at 1.65 line height. **Mono:** IBM Plex Mono, then `ui-monospace`.
- **Scale (px):** 12 · 14 · 16 · 20 · 24 · 32 · 48 · 72. Headlines go big (48-72) with few words; UI labels stay at 14.
- Sentence case, no all caps except 12px tracked eyebrow labels in muted.

## Component Stylings

- **Button:** 40px tall, 10px radius, 20px horizontal padding, 600 label. Primary = iris fill; secondary = overlay fill with a highlight-high hairline; ghost = text colour, overlay on hover. Focus: 3px iris ring at 45%.
- **Input:** surface fill, 1px highlight-high border, 10px radius, 12px by 14px padding; focus border iris plus the ring; placeholder in muted.
- **Card:** surface fill on base, 1px highlight-med border, 14px radius, 32px padding; headline in the serif, body in Inter.
- **Tabs:** inactive in subtle, active in text on overlay with a 2px iris underline.
- **Tag:** overlay fill, subtle text, full pill, 12px label; status tags use the accent's own tint at 15%.
- **Quote / callout:** 2px rose rule on the left, serif italic, no fill.

## Layout Principles

- 4px base unit with 8 · 16 · 24 · 32 · 48 as the main rhythm; plenty of 80px gaps between ideas.
- Narrow, single-column reading width (1080px container, prose 62 characters), 32px gutters on desktop, 24px tablet, 20px phone.
- Sections: 112px desktop, 72px tablet, 48px phone. Asymmetric layouts are welcome: a 5-column headline against a 7-column body.
- Layers climb base → surface → overlay and no further; never nest three panels.

## Depth & Elevation

Hairlines first. Layers are told apart by base, surface and overlay and by 1px highlight borders. Raised items (menus, dialogs) get one diffuse shadow, `0 8px 24px` in the text colour at 12% on Dawn and in base at 70% on Main. No coloured glows, no stacked shadows.

## Do's and Don'ts

- Do let the serif carry personality and keep everything else plain.
- Do use love, gold, pine and foam only for state; use rose as a quiet decorative touch.
- Do keep one iris element per screen as the call to action.
- Don't set body copy in muted or subtle on Dawn.
- Don't use pure black or white, heavy shadows or gradients between palette colours.
- Don't use pine as text on Main (3.4:1); use foam there.

## Responsive Behavior

- Phone (<640px): one column, 20px gutters, headlines step down 72 → 40, buttons full width in forms.
- Tablet (640-1023px): two columns, 24px gutters, 48px headline.
- Desktop (>=1024px): editorial splits within 1080px, 32px gutters, sticky eyebrow labels.
- Spacing contracts with the section tokens; type scale steps rather than scaling fluidly.

## Agent Prompt Guide

- Dawn: page `#FAF4ED`, panels `#FFFAF3`, ink `#575279`, hairlines `#CECACD`. Main: page `#191724`, panels `#1F1D2E`, ink `#E0DEF4`, hairlines `#524F67`.
- Headline in a serif, body in Inter, one iris action, status in love, gold and foam or pine.
- Generous whitespace, 10-14px radii, 1px borders, one soft shadow at most.
- Provide both themes by switching the role values; never mix Dawn and Main tones in one view.
- Do not use the Rosé Pine logo or present the result as the official theme.
