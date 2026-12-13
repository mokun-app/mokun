# Nord

> Category: Open-source system
> The arctic, north-bluish Nord palette turned into a flat interface system: Snow Storm light and Polar Night dark, for developer tools, documentation and calm dashboards.

## Visual Theme & Atmosphere

Nord is "an arctic, north-bluish color palette": sixteen dimmed pastel colours in four named groups, built for a clean, minimal and flat look with comfortable, low-glare contrast. The interface built on it is cold, quiet and flat: slate-navy panels or frosty off-white ones, one icy-blue accent, thin borders instead of shadows, small corners, and aurora colours kept for state. Nothing glows and nothing shouts.

Upstream (nordtheme/nord): the sixteen colours `nord0` to `nord15`, their four groups and the usages written beside them - Polar Night for backgrounds, structure and disabled elements, Snow Storm for text and light backgrounds, Frost for the accent and primary elements, Aurora for errors, warnings and success. Mokun's pairing, not in the palette: the light/dark role assignment, four derived text and border tints (marked below), fonts, type scale, spacing, radii, shadows and motion.

## Color Palette & Roles

Snow Storm light, with Polar Night dark in parentheses:

- **Page:** nord6 `#ECEFF4` (nord0 `#2E3440`). **Panels, status bars:** nord5 `#E5E9F0` (nord1 `#3B4252`). **Fills, hover, selection:** nord4 `#D8DEE9` (nord2 `#434C5E`).
- **Text:** nord0 `#2E3440` (nord6 `#ECEFF4`); secondary nord1 `#3B4252` (nord4 `#D8DEE9`); muted nord3 `#4C566A` (derived `#979DA9`); metadata derived `#747C8D` (`#757B87`).
- **Border:** derived `#C4C9D2` (nord3 `#4C566A`); divider nord4 (nord2). Derived values are nord3 or nord4 blended into the page colour.
- **Accent (Frost):** nord10 `#5E81AC` on light with a nord6 label; nord8 `#88C0D0` on dark with a nord0 label. Hover and press mix 14% and 24% of the text colour into it. Other Frost colours: nord7 `#8FBCBB`, nord9 `#81A1C1`.
- **Aurora:** error nord11 `#BF616A`, orange nord12 `#D08770` (annotations), warning nord13 `#EBCB8B`, success nord14 `#A3BE8C`, purple nord15 `#B48EAD`.
  Aurora colours are fills and dots: on Snow Storm they have 1.4-3.6:1 contrast, so label them with nord0 text. Light accent buttons reach 3.5:1; use 16px semibold labels. Nord8 is the palette's accent colour and the one that defines the look on dark.

## Typography Rules

- **Family:** Inter for display and body, then the system sans stack; Fira Code for code, then `ui-monospace`.
- **Scale (px):** 12 · 14 · 16 · 20 · 24 · 32 · 40 · 56. Body 16px at 1.55; headings 1.2 with -0.01em tracking, weight 600; labels 14px at 500.
- Left-aligned, sentence case, no italics or decorative faces; code and numbers in the mono face.

## Component Stylings

- **Button:** 36px tall, 6px radius, 16px horizontal padding, 500 label. Primary = Frost accent fill; secondary = fill colour with a 1px border; ghost = text colour, fill on hover. Focus: 3px nord8 ring at 50%.
- **Input:** panel fill, 1px border, 6px radius, 8px by 12px padding; focus border = accent plus the ring; disabled = nord3 text.
- **Card:** panel fill, 1px border, 8px radius, 20px padding, no shadow.
- **Table:** header on the fill colour, 12px labels in muted, rows split by the divider, hover on the fill colour.
- **Tag:** fill colour, text colour, 4px radius, 12px label; status tags use an Aurora fill with nord0 text.
- **Code block:** nord0 background even on light pages, nord4 text, keywords in nord9, strings nord14, numbers nord15, comments nord3.

## Layout Principles

- 4px base unit; 8 · 12 · 16 · 24 · 32 is the working rhythm; cards 20px inside, forms 16px between fields.
- Content 1100px wide, gutters 24px (20 tablet, 16 phone). Dense, aligned grids; consistent left edges.
- Sections: 80px desktop, 56px tablet, 40px phone.
- Navigation and status bars sit one tone up from the page (page → panel → fill).

## Depth & Elevation

Flat. Hierarchy comes from the Polar Night or Snow Storm ladder (page, panel, fill) and from 1px borders. Only floating layers (menus, dialogs, popovers) take one small shadow, `0 4px 12px`, in nord0 at 14% on light and black at 35% on dark. No inner shadows, glows or gradients.

## Do's and Don'ts

- Do use nord8 or nord10 for the one primary action and for links; everything else stays neutral.
- Do keep Aurora colours for state (error, warning, success) and syntax, never for decoration.
- Do align everything to the 4px grid and keep corners at 4-8px.
- Don't use pure black, pure white or saturated hues; the palette is dimmed on purpose.
- Don't set body text in nord3 on Polar Night panels (below 3:1).
- Don't stack more than three tones in one view.

## Responsive Behavior

- Phone (<640px): one column, 16px gutters, bars collapse into a top bar, tables scroll sideways.
- Tablet (640-1023px): two columns, 20px gutters, 56px sections.
- Desktop (>=1024px): sidebar plus content inside 1100px, 24px gutters.
- The type scale steps (56 → 40 → 32 for display); radii, borders and shadows never change.

## Agent Prompt Guide

- Light: page `#ECEFF4`, panel `#E5E9F0`, text `#2E3440`, accent `#5E81AC`. Dark: page `#2E3440`, panel `#3B4252`, text `#ECEFF4`, accent `#88C0D0`.
- Flat panels, 1px borders, 4-8px radii, one Frost action per view, Aurora only for state.
- Cool, quiet, compact: 14-16px text, 36px controls, no shadows except on floating layers.
- Provide both themes by switching the role values rather than inverting colours.
- Do not use the Nord logo or imply that the result is the official theme.
