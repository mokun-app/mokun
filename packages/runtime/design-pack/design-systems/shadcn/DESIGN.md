# shadcn/ui

> Category: Open-source system
> The neutral theme of shadcn/ui: a monochrome, border-first interface kit for product apps, dashboards and settings screens that should look like they were assembled from well-made parts.

## Visual Theme & Atmosphere

Quiet, exact and almost colourless. Hierarchy comes from weight, spacing and 1px borders, not from hue: the primary action is near-black on white (or light grey on near-black), everything else is grey. Controls are compact (36px tall, 14px text), cards are generous (24px padding, 14px corners), and shadows are barely there. Colour appears only as state: red for destructive, a green or yellow dot for status.

Upstream (shadcn/ui, neutral theme, light and dark): every neutral, the destructive red, the radius scale and the component shapes below. Mokun's pairing: the status greens and yellows (taken from shadcn's own green and yellow themes), Geist as the typeface, the section rhythm and the Tailwind shadow and easing values the components refer to.

## Color Palette & Roles

Light, with dark in parentheses (`data-theme="dark"`):

- **Background:** `#FFFFFF` (`#0A0A0A`) - page and popovers.
- **Surface (card):** `#FFFFFF` (`#171717`) - cards, dialogs. Light cards separate by border, dark cards by lift.
- **Muted fill (secondary, accent, hover):** `#F5F5F5` (`#262626`) - hover rows, ghost-button hover, table stripes.
- **Foreground:** `#0A0A0A` (`#FAFAFA`); secondary foreground `#171717` (`#E5E5E5`).
- **Muted foreground:** `#737373` (`#A1A1A1`) - descriptions, placeholders, captions.
- **Border / input:** `#E5E5E5` (white at 10%, flattened to `#2E2E2E`; inputs use white at 15%).
- **Primary:** `#171717` (`#E5E5E5`), label `#FAFAFA` (`#171717`); hover is primary at 90% opacity.
- **Ring:** `#A1A1A1` (`#737373`), drawn at 50% opacity, 3px wide.
- **Status:** destructive `#E40016` (`#FF6568`); success `#00813A`; warning `#F7C900`.
  Charts use five greys (`#D4D4D4`, `#737373`, `#525252`, `#404040`, `#262626`). No other hue belongs in the interface.

## Typography Rules

- **Family:** Geist, then the system sans stack (`-apple-system`, `Segoe UI`, `Roboto`, `Helvetica Neue`, `Arial`, `sans-serif`). Mono: Geist Mono, then `ui-monospace`.
- **Scale (px):** 12 · 14 · 16 · 20 · 24 · 30 · 36 · 48. Controls and table text are 14px, card titles 16px semibold with `leading-none`, inputs 16px on phones and 14px from the medium breakpoint up.
- **Prose headings:** h1 36px extrabold, h2 30px semibold with a bottom border, h3 24px semibold, all with -0.025em tracking. Body 16px with 1.75 line height; the lead paragraph is 20px in muted foreground.
- **Weights:** 400 body, 500 for buttons and labels, 600 for titles. No light weights.

## Component Stylings

- **Button:** 36px tall, 16px horizontal padding, 8px radius, 14px medium label, icons 16px with an 8px gap. Variants: default (primary fill), secondary (`#F5F5F5` fill), outline (1px border, subtle shadow, accent hover), ghost (no fill until hover), link (underlined on hover), destructive (red fill, white label). Sizes: xs 24px, sm 32px, lg 40px, icon 36px. Disabled = 50% opacity.
- **Input:** 36px, 12px horizontal padding, 1px input border, 8px radius, `shadow-xs`; focus swaps the border to the ring colour and adds the 3px ring. Invalid = destructive border plus a 20% destructive ring.
- **Card:** 14px radius, 1px border, 24px vertical padding, 24px gap between header, content and footer, `shadow-sm`.
- **Badge:** pill, 12px medium label, 8px by 2px padding, transparent border.
- **Dialog:** 10px radius, 1px border, 24px padding, 16px gap, `shadow-lg`, at most 512px wide, centred over a dimmed overlay; enters with a 200ms fade and 95% zoom.

## Layout Principles

- Tailwind's 4px unit, used in multiples: 8 between related controls, 16 inside compact groups, 24 inside cards, 32-48 between blocks.
- Content container 1400px at most, 16px side padding, 32px from the large breakpoint up. Dashboards sit on a sidebar (grey `#FAFAFA` panel, 1px right border) plus a main column.
- Sections of marketing pages: 96px desktop, 64px tablet, 48px phone (Mokun's pairing).
- Forms are single columns of label (14px medium), control, then 14px muted help text, 8px apart.

## Depth & Elevation

Borders first, shadows second. Three levels: flat (default), ring (`0 0 0 1px` border colour), raised (`0 1px 3px` at 10% black plus `0 1px 2px -1px`) for cards and inputs that must lift. Popovers and dialogs may use the large shadow (`0 10px 15px -3px` at 10%). Dark mode keeps shadows but relies on lighter surfaces and white-at-10% borders.

## Do's and Don'ts

- Do let the primary button be black or white; one per view.
- Do use `muted` fills and borders to build structure before reaching for colour.
- Do show keyboard focus with the 3px ring on every interactive element.
- Don't add brand hues, gradients or glow; don't tint cards.
- Don't mix radii inside one component: controls 8px, cards 14px, dialogs 10px.
- Don't use pure black text on pure white as a default; foreground is `#0A0A0A`, not `#000000`.

## Responsive Behavior

- Phone (<640px): single column, inputs 16px to avoid zoom, dialogs fill the width minus 32px, sidebars become sheets.
- Tablet (640-1023px): two-column card grids, container padding 16px.
- Desktop (>=1024px): sidebar layouts, three or four card columns, container padding 32px, inputs and table text drop to 14px.
- Touch targets stay at least 36px; small icon buttons gain an invisible 8px hit area on coarse pointers.

## Agent Prompt Guide

- Start from `#FFFFFF` and `#0A0A0A`; use `#171717` for the primary button and `#E5E5E5` for borders.
- Build screens from cards (14px radius, 1px border, 24px padding) and 36px controls; keep one filled button per view.
- State colour is for status only. Write labels in sentence case, short and literal.
- Offer a dark theme by switching the role values, never by inverting images or adding colour.
- Do not claim to be shadcn/ui or show its name as a logo; call it a neutral component style.
