# Carbon

> Category: Open-source system
> A dense, square-cornered enterprise system: IBM Plex type, a 2x grid, stacked gray layers and one blue for action. Built for data-heavy products such as dashboards, admin consoles and tables.

## Visual Theme & Atmosphere

Carbon is the system of a company that ships tools for people who sit in them all day. The page is white, the surfaces are a ladder of cool grays, the corners are square, and a single saturated blue (`#0f62fe`) marks what can be acted on. Nothing is decorative: hierarchy comes from type size, weight and layer, not from shadow or color.

**Key Characteristics:**

- White canvas (`#ffffff`) with `#f4f4f4` layers above it; the dark theme (Gray 100) flips the ladder to `#161616` / `#262626` / `#393939`.
- One action color, Blue 60 `#0f62fe`, used for primary buttons, links, selection and focus.
- Square corners: buttons and inputs carry no radius; 4px and 8px appear only on menus, tiles and overlays.
- IBM Plex Sans for everything, IBM Plex Mono for code. Light weight (300) is kept for the largest headings.
- Form fields are a gray fill with a 1px bottom border, not a four-sided box.
- Flat by default; one soft shadow (`0 2px 6px`) is reserved for menus and popovers.
- Productive motion: 70-150ms, gentle easing, no bounce.

## Color Palette & Roles

Light theme (White):

- **Background:** `#ffffff`; **Layer 01:** `#f4f4f4`; **Layer 02:** `#ffffff` (cards placed on a Layer 01 area); **Layer accent:** `#e0e0e0`.
- **Text primary:** `#161616`; **secondary:** `#525252`; **helper:** `#6f6f6f`; **on color:** `#ffffff`.
- **Border subtle:** `#e0e0e0` (rules between rows), `#c6c6c6` (card and tile edges); **border strong:** `#8d8d8d` (input bottom edge).
- **Interactive / focus / link:** `#0f62fe`; link hover `#0043ce`; primary button hover `#0050e6`, active `#002d9c`.
- **Support:** error `#da1e28`, success `#24a148`, warning `#f1c21b`, info `#0043ce`.

Dark theme (Gray 100): background `#161616`, layer 01 `#262626`, layer 02 `#393939`, text `#f4f4f4` / `#c6c6c6` / `#a8a8a8`, borders `#393939` / `#525252` / `#6f6f6f`, link `#78a9ff`, focus `#ffffff`, error `#fa4d56`, success `#42be65`. The primary button stays `#0f62fe` with a white label in both themes.

Layers alternate rather than nest: on a white page, content sits on `#f4f4f4`, a card on that sits on white, the next level returns to `#f4f4f4`.

## Typography Rules

- **Family:** `'IBM Plex Sans', system-ui, -apple-system, BlinkMacSystemFont, sans-serif`; mono `'IBM Plex Mono', Menlo, Courier, monospace`. IBM Plex is an open font; load it from a font host or fall back to the system stack.
- **Scale (px):** 12 · 14 · 16 · 18 · 20 · 24 · 28 · 32 · 36 · 42 · 48 · 54 · 60 and upward in steps of 8.
- **Body:** 14px / 1.29 (short, UI labels) or 14px / 1.43 (paragraphs); 16px / 1.5 for reading text. Letter-spacing 0.16px at 14px, 0.32px at 12px.
- **Headings (productive):** 14px semibold, 16px semibold, 20px regular / 1.4, 28px regular / 1.29, 32px regular / 1.25, 42px light / 1.2, 54px light / 1.2.
- **Label and caption:** 12px regular, tracking 0.32px; helper text under fields uses the same size.
- **Weights:** 300 light for display, 400 for text and button labels, 600 for the 14px and 16px headings; no 500 or 700.
- Left-aligned, sentence case, no all-caps labels.

## Component Stylings

- **Buttons:** 48px high by default (24 to 80 across the size ladder), 0 radius, 14px regular label left-aligned with the icon pushed to the far right. Primary = `#0f62fe` fill, white label; secondary = `#393939` fill; tertiary = 1px blue outline with a blue label; ghost = text only. Padding 16px on the left and 64px on the right (the icon's lane).
- **Text input:** 40px high, `#f4f4f4` fill, 1px bottom border `#8d8d8d`, 16px inline padding; focus draws a 2px blue outline inside the field; error switches the outline to `#da1e28` and shows helper text in the error color.
- **Tile / card:** `#f4f4f4` fill on a white page, no radius, 16px padding; selectable tiles use the tile border color `#c6c6c6`.
- **Data table:** rows in five heights (24, 32, 40, 48 default, 64), header row on `#e0e0e0` in 14px semibold, body rows on the layer color, row hover `#e8e8e8`, a 48px toolbar above.
- **Menu / popover:** layer fill, shadow `0 2px 6px rgba(0,0,0,0.3)`, 160px to 288px wide, items 32px high; the newer rounded variant uses an 8px outer radius and 4px item radius.
- **Tag:** pill-shaped (16px radius), 18, 24 or 32px high (24 default), 8px inline padding, 12px label.
- **Notification:** at least 48px high and 288px wide (up to 608px), status color carried by the border and icon.

## Layout Principles

- **16-column grid** on large screens (4 columns small, 8 medium), 32px gutter, 16px page margin (24px at 1584px and above); a condensed variant uses a 1px gutter so tiles touch.
- **Spacing scale (px):** 2 · 4 · 8 · 12 · 16 · 24 · 32 · 40 · 48 · 64 · 80 · 96 · 160. The pack maps its `--space-*` roles onto 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 80.
- **Component heights** are fixed on a 8px rhythm: 24 · 32 · 40 · 48 · 64 · 80.
- Align to the 2x grid: every width, height and offset is a multiple of 8, with 4 allowed inside small controls.
- Section padding: 80px desktop, 48px tablet, 32px phone. Content max width 1584px.

## Depth & Elevation

Three levels. **Flat** is the default: depth comes from the layer ladder (`#ffffff` to `#f4f4f4` to `#e0e0e0`). **Ring** is a 1px border in `#c6c6c6`. **Raised** (menus, popovers, tooltips, floating panels) is `0 2px 6px rgba(0,0,0,0.3)` in the light theme and `rgba(0,0,0,0.8)` in the dark. Modals dim the page with a 60% black overlay.

Focus is an inset 2px outline in `#0f62fe` (white in the dark theme); with a high-contrast preference it becomes dotted.

## Do's and Don'ts

- Do use the blue only for what is interactive or selected; keep status colors for status.
- Do let layers carry hierarchy: alternate `#ffffff` and `#f4f4f4`.
- Do keep type small and dense: 14px is the working size.
- Do put helper text, labels and errors in the same positions on every form.
- Don't round buttons, inputs or tiles; don't add gradients or tinted shadows.
- Don't use blue as decoration, and don't place two primary buttons side by side.
- Don't use all-caps or letter-spaced labels for emphasis; use weight 600.
- Don't animate longer than 240ms for UI feedback.

## Responsive Behavior

- **Small < 672px:** 4 columns, no outer margin on full-bleed content, 16px column padding; buttons span full width in forms.
- **Medium 672-1055px:** 8 columns, 16px margin.
- **Large 1056-1311px:** 16 columns, 16px margin.
- **X-large 1312-1583px:** 16 columns, 16px margin; **Max 1584px and up:** 16 columns, 24px margin, content centered.
- The app header is 48px high on the page background with a 1px `#e0e0e0` bottom rule; the side navigation is 48px collapsed and 256px expanded.
- Motion: 70ms for button and toggle feedback, 150ms default, 240ms for expansion and toasts, 400ms for large panels; easing `cubic-bezier(0.2, 0, 0.38, 0.9)` for moves, entrance `cubic-bezier(0, 0, 0.38, 0.9)`, exit `cubic-bezier(0.2, 0, 1, 0.9)`.

## Agent Prompt Guide

- "Build a Carbon page: white background, a 48px header on the page background with a 1px bottom rule, content on `#f4f4f4` tiles with 16px padding, IBM Plex Sans 14px, one blue `#0f62fe` button."
- "Design a data table: 48px rows, 14px text, header `#e0e0e0` with 600 weight, 1px `#c6c6c6` row rules, a toolbar above with a search field and one primary button."
- "A form: labels 12px above the field, 40px inputs on `#f4f4f4` with a bottom border, helper text `#6f6f6f`, primary button left-aligned below."
- Palette reminder: ink `#161616`, secondary `#525252`, layer `#f4f4f4`, border `#c6c6c6`, action `#0f62fe`, error `#da1e28`.
- When a request needs a color outside this set, pick the nearest step from the same gray or blue ramp rather than inventing a hue.
