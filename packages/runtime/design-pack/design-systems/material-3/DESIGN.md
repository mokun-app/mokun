# Material 3

> Category: Open-source system
> A tonal, rounded system: a purple baseline scheme, Roboto type on a named scale, pill buttons and state layers instead of shadows. Built for app UIs on phones, tablets and the web that should feel friendly and touch-ready.

## Visual Theme & Atmosphere

Material 3 (the 2021+ revision of Material Design) builds every color from one tonal palette, so surfaces, containers and text always agree with each other. The baseline scheme is a soft violet: a lavender-tinted page (`#fef7ff`), a violet action color (`#6750a4`) and a muted secondary and rose tertiary. Shapes are generous, buttons are fully round, and interaction is shown with translucent state layers rather than hard shadows.

**Key Characteristics:**

- Tinted neutrals: the page, cards and dividers all carry a trace of violet (`#fef7ff`, `#f7f2fa`, `#ece6f0`); there is no pure white or gray.
- Roles come in pairs: every container color has an `on-` color for its content (`#eaddff` primary container with `#21005d` text).
- Pill buttons (40px high, fully rounded), 12px cards, 28px dialogs, 4px text fields and menus.
- Roboto in a 15-style type scale; weight 500 for labels and titles, 400 for everything else.
- Elevation is mostly expressed as tone: higher surfaces get a lighter or darker container color; shadows are a faint second signal.
- State layers: hover 8%, focus and pressed 12%, dragged 16% of the content color laid over the surface.
- Emphasized easing (`cubic-bezier(0.2, 0, 0, 1)`), 100-500ms.

## Color Palette & Roles

Light baseline: primary `#6750a4` (on `#ffffff`), primary container `#eaddff` (on `#21005d`), secondary `#625b71`, secondary container `#e8def8`, tertiary `#7d5260` (container `#ffd8e4`), error `#b3261e` (container `#f9dedc`).

- **Surfaces:** surface and background `#fef7ff`; container lowest `#ffffff`, low `#f7f2fa`, container `#f3edf7`, high `#ece6f0`, highest `#e6e0e9`; dim `#ded8e1`.
- **Text:** on-surface `#1d1b20`; on-surface-variant `#49454f` for secondary text and icons.
- **Lines:** outline `#79747e` (text field and outlined button borders); outline-variant `#cac4d0` (dividers, card outlines).
- **Inverse:** inverse surface `#322f35` with `#f5eff7` text (snackbars); inverse primary `#d0bcff`.

Dark baseline: surface and background `#141218`, containers `#0f0d13` to `#36343b`, on-surface `#e6e0e9`, primary `#d0bcff` (on `#381e72`), primary container `#4f378b` (on `#eaddff`), secondary `#ccc2dc`, outline `#938f99`, outline-variant `#49454f`, error `#f2b8b5`.

Success and warning are not Material roles. Pair them as custom colors harmonized to the primary: success `#006d43` (container `#92f7bc`), warning `#914c00` (container `#ffdcc3`); dark `#76daa1` and `#ffb77f`.

## Typography Rules

- **Family:** `Roboto` (weights 400, 500, 700) with `system-ui` as fallback; Material ships no monospace, use the system mono stack.
- **Scale (size / line-height / tracking):**
  - Display: large 57/64 -0.25px, medium 45/52, small 36/44.
  - Headline: large 32/40, medium 28/36, small 24/32.
  - Title: large 22/28 (400), medium 16/24 +0.15px (500), small 14/20 +0.1px (500).
  - Body: large 16/24 +0.5px, medium 14/20 +0.25px, small 12/16 +0.4px.
  - Label: large 14/20 +0.1px (500), medium 12/16 +0.5px (500), small 11/16 +0.5px (500).
- Display and headline are weight 400; titles, labels and button text are 500.
- Sentence case everywhere; no all-caps buttons.

## Component Stylings

- **Buttons:** 40px high, fully round, 24px horizontal padding, minimum width 64px, label-large text, 18px leading icon. Filled = primary with on-primary label; filled tonal = secondary container; outlined = 1px outline, primary label; text = no container; elevated = surface container low with elevation level 1.
- **FAB:** 56px square, 16px radius, primary container color, level 3 resting shadow; extended FAB is 56px high.
- **Cards:** 12px radius. Elevated = container low plus level 1; filled = container highest; outlined = surface plus 1px outline-variant.
- **Text field:** 56px tall (16px top and bottom, 16px side padding), body-large input. Filled = container highest with a 4px top radius and an active indicator line; outlined = 4px radius, 1px outline that becomes 2px primary on focus; error swaps to the error color.
- **Chips:** 32px high, 8px radius, label-large; filter chips fill with secondary container when selected.
- **Dialog:** container high, 28px radius, level 3, actions as text buttons right-aligned.
- **Navigation bar:** 80px high, container color, 64x32 pill indicator in secondary container behind the active 24px icon; labels label-medium.
- **Top app bar:** 64px, surface color, 24px icons. **Snackbar:** inverse surface, 4px radius. **Menu:** container color, 4px radius, level 2.
- **Switch and radio:** full-round track and handle, 2px track outline when off.

## Layout Principles

- **4px grid** with 8px as the usual step; paddings seen in the components are 8, 12, 16 and 24.
- Touch targets are at least 48px even when the visual control is 40px; extend the hit area, not the control.
- Content blocks align to 16px page margins on phones and 24px on larger screens; lists use 16px leading space and full-width or inset dividers (16px).
- Prefer stacked cards in a single column on phones and a two or three column grid on wide screens; keep body text under about 70 characters per line.
- Section padding: 80px desktop, 48px tablet, 32px phone.

## Depth & Elevation

Six levels, defined in dp: **0**, **1**, **3**, **6**, **8**, **12** (level 0 to 5). Each level is two shadows in black: a key shadow at 30% (level 1: `0 1px 2px`; level 3: `0 1px 3px`; level 5: `0 4px 4px`) and an ambient shadow at 15% (level 1: `0 1px 3px 1px`; level 2: `0 2px 6px 2px`; level 3: `0 4px 8px 3px`; level 4: `0 6px 10px 4px`; level 5: `0 8px 12px 6px`).
Resting levels: cards 0-1, menus 2, dialogs and FABs 3, navigation bar 2. Hover raises one level (a card goes from 1 to 2), pressed returns it. In dark mode lean on container tone first and keep shadows subtle.
Focus draws a 3px ring in the secondary color, offset 2px outward.

## Do's and Don'ts

- Do take colors from role pairs: text on a container always uses that container's `on-` color.
- Do use the tonal ladder (`#fef7ff` to `#e6e0e9`) for hierarchy before reaching for a shadow.
- Do show interaction with state layers (8% hover, 12% focus and pressed).
- Do use the full shape scale: 4 · 8 · 12 · 16 · 28 · pill.
- Don't use pure black or white for surfaces, or an unrelated gray for dividers; use outline-variant `#cac4d0`.
- Don't mix more than one filled primary button per view; secondary actions are tonal, outlined or text.
- Don't capitalize button labels or use bold above weight 500 for UI text.
- Don't animate for longer than 500ms; use short durations (50-200ms) for small state changes.

## Responsive Behavior

- **Narrow (below 600px, the breakpoint Material Web's own catalog switches at):** single column, 16px margins, 80px bottom navigation bar, full-width dialogs and sheets, FAB bottom-right.
- **Wider screens:** two or three columns, 24px margins, the navigation bar gives way to a rail or drawer, content capped near 1200px.
- Duration tokens: 50 · 100 · 150 · 200ms (short), 250 · 300 · 350 · 400ms (medium), 450-600ms (long), 700-1000ms (extra long). Easing: standard `cubic-bezier(0.2, 0, 0, 1)`, standard decelerate `(0, 0, 0, 1)`, accelerate `(0.3, 0, 1, 1)`; emphasized decelerate `(0.05, 0.7, 0.1, 1)`, accelerate `(0.3, 0, 0.8, 0.15)`.
- Disabled controls use 38% opacity on content and 12% on containers.

## Agent Prompt Guide

- "Make a Material 3 screen: `#fef7ff` page, a 64px top app bar, cards at 12px radius on `#f7f2fa`, one filled button in `#6750a4` with a white label, 40px high and fully round."
- "Design a settings list: 56px rows, 16px side padding, body-large titles, body-medium secondary text in `#49454f`, 1px dividers in `#cac4d0`, switches with round tracks."
- "Mobile form: outlined text fields (56px, 4px radius, `#79747e` outline), label-large helper text, filled tonal secondary button, filled primary button."
- Palette reminder: page `#fef7ff`, container `#f3edf7`, ink `#1d1b20`, secondary ink `#49454f`, outline `#79747e`, primary `#6750a4`, primary container `#eaddff`, error `#b3261e`.
- When a color is needed beyond this scheme, derive it from the same tonal ramp (lighter for containers, darker for text) instead of inventing a hue.
