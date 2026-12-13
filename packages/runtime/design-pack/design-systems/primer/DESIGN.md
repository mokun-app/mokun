# Primer

> Category: Open-source system
> A neutral, token-driven product system: cool-gray surfaces, a blue accent, a green primary action and 6px controls, with light, dark and high-contrast themes. Built for developer tools, repositories, issue trackers and dense collaborative software.

## Visual Theme & Atmosphere

Primer is a workmanlike product system. Pages are white (or near-black in dark mode), content sits in thin-bordered boxes, text is a cool gray-black, and color is semantic: blue for links and selection, green for the main action and success, yellow for attention, red for danger. Controls are compact (28-40px), corners are a modest 6px, and nearly everything is defined by a role token (`bgColor`, `fgColor`, `borderColor`) rather than a raw color.

**Key Characteristics:**

- White canvas `#ffffff`, muted panels `#f6f8fa`, 1px borders `#d1d9e0`; dark theme `#0d1117` / `#151b23` / `#3d444d`.
- Ink `#1f2328`, muted text `#59636e`; links, focus and selection in blue `#0969da`.
- The primary button is green (`#1f883d`), not blue; blue is for navigation and selection, so the page rarely has two competing fills.
- System sans stack (San Francisco, Segoe UI, Noto Sans) and a system monospace; code is a first-class citizen.
- 6px radius on controls, 12px on large containers, 9999px on pills and avatars.
- Flat with hairline borders; shadows appear only on overlays.
- Motion is short and functional, never decorative.

## Color Palette & Roles

Light theme:

- **Backgrounds:** default `#ffffff`, muted `#f6f8fa` (headers, code blocks, sidebars), inset `#f6f8fa`, emphasis `#25292e` (dark tooltips and badges).
- **Foreground:** default `#1f2328`, muted `#59636e`, disabled `#818b98`, on emphasis `#ffffff`.
- **Borders:** default and muted `#d1d9e0`, emphasis `#818b98` (form controls, strong rules).
- **Accent (blue):** fill `#0969da`, soft fill `#ddf4ff`, border `#54aeff`; darker steps `#0550ae` and `#033d8b`.
- **Success (green):** fill `#1f883d`, text `#1a7f37`, soft fill `#dafbe1`, border `#4ac26b`; primary button hover `#1c8139`, active `#197935`.
- **Attention (yellow):** fill and text `#9a6700`, soft fill `#fff8c5`.
- **Danger (red):** fill `#cf222e`, text `#d1242f`, soft fill `#ffebe9`, border `#ff8182`.

Dark theme: background `#0d1117`, muted `#151b23`, control `#212830`, text `#f0f6fc` / `#9198a1`, border `#3d444d`, accent fill `#1f6feb` with link text `#4493f8`, success `#238636` / text `#3fb950`, attention `#9e6a03` / `#d29922`, danger `#da3633` / `#f85149`.

Pairing rules: an emphasis fill takes `#ffffff` text; a muted (soft) fill takes its semantic text color; muted text never goes on a muted fill.

## Typography Rules

- **Sans:** `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif`. The upstream stack starts with GitHub's own variable face; Mokun uses the system fonts that follow it. **Mono:** `ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace`.
- **Scale (px):** 12 · 14 · 16 · 20 · 32 · 40.
- **Roles (size / line-height / weight):** display 40/1.375/500; title large 32/1.5/600, medium 20/1.625/600, small 16/1.5/600; subtitle 20/1.625/400; body large 16/1.5, medium 14/1.5, small 12/1.625 (all 400); caption 12/1.25/400; code block 13/1.5; inline code 0.9285em.
- Weights: 400 body, 500 display, 600 titles and button labels. Light 300 exists but is rarely used.
- Pick the role first, not the size. Do not use caption for multi-line body text; on small screens step titles down one size.

## Component Stylings

- **Buttons:** medium 32px high (6px vertical, 12px horizontal padding, 8px gap to an icon); small 28px; large 40px. Default = `#f6f8fa` fill, 1px `#d1d9e0` border, `#25292e` label; hover `#eff2f5`; active `#e6eaef`. Primary = `#1f883d` fill, white label, subtle 1px dark border. Danger = default look with red text that turns into `#cf222e` fill on hover. Invisible = no fill or border, translucent gray wash on hover. Radius 6px.
- **Inputs:** 32px medium (28 small, 40 large), 1px `#d1d9e0` border, 6px radius, 12px inline padding; focus draws a 2px blue inset ring; invalid uses a `#cf222e` border.
- **Cards and boxes:** white fill, 1px `#d1d9e0` border, 6px radius (12px for large containers), 16px padding.
- **Counters:** a neutral wash (`#818b98` at 12%) with muted text, or the emphasis `#59636e` with white text, fully rounded.
- **Overlays (menus, dialogs):** white, 6px radius, widths 192 · 320 · 480 · 640 · 960px, floating shadow, 16px padding (8px condensed).
- **Navigation:** underline nav; the selected item carries a coral underline `#fd8c73`, hover a `#d1d9e0` underline, icons `#59636e`.

## Layout Principles

- **Space scale (px):** 2 · 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 · 80 · 96. Named stack gaps: condensed 8, normal 16, spacious 24; stack padding follows the same three values.
- **Control density** selects padding: condensed 8px, normal 12px, spacious 16px inline.
- **Breakpoints:** 320 · 544 · 768 · 1012 · 1280 · 1400px. Pages are a centered column up to 1280px with 16-24px gutters.
- Use control tokens for anything interactive and stack tokens for gaps between elements; do not mix raw pixel gaps.

## Depth & Elevation

Hairlines first, shadow last. Borders (`1px #d1d9e0`) separate surfaces. Resting shadows are barely visible: extra small `0 1px 1px rgba(31,35,40,0.05)`, small `0 1px 1px rgba(31,35,40,0.04), 0 1px 2px rgba(31,35,40,0.03)`, medium `0 1px 1px rgba(37,41,46,0.10), 0 3px 6px rgba(37,41,46,0.12)`. Floating small (menus, tooltips) adds a 1px outline and a large soft drop: `0 0 0 1px rgba(209,217,224,0.25), 0 6px 12px -3px rgba(37,41,46,0.04), 0 6px 18px rgba(37,41,46,0.12)`.
Layering follows a z-index ladder: sticky 100, dropdown 200, overlay 300, modal 400, popover 500, skip link 600. In dark mode shadows are heavier (resting medium `0 3px 6px rgba(1,4,9,0.8)`) and an outline carries most of the separation.
Focus is a 2px solid blue outline pulled inward by 2px; never remove it.

## Do's and Don'ts

- Do pick tokens by role: `bgColor-muted` for a panel, `fgColor-muted` for secondary text, `borderColor-default` for a rule.
- Do pair emphasis fills with white text and soft fills with their semantic text color.
- Do keep one primary (green) button per view and make everything else default or invisible.
- Do keep interactive states complete: rest, hover, active, focus-visible, disabled.
- Don't use muted text on a muted background, or caption size for paragraphs.
- Don't signal disabled with opacity; swap to the disabled colors (`#eff2f5` fill, `#818b98` text).
- Don't animate longer than 300ms, and always honor reduced-motion.
- Don't add arbitrary z-index values or invent grays outside the neutral ramp.

## Responsive Behavior

- Below 768px: single column, sidebars move above or behind a toggle, titles drop one size. On touch screens every control has a 44px minimum target and stacked controls gap by 16px (small) or 12px (medium, large).
- 768-1011px: the layout may keep two columns. From 1012px: full layout with sidebar; content is capped at 1280px.
- Motion: hover 100ms with `cubic-bezier(0.25, 0.1, 0.25, 1)`, state change 200ms with `cubic-bezier(0.6, 0, 0.2, 1)`, enter 300ms with `cubic-bezier(0.3, 0.8, 0.6, 1)`, exit 200ms with `cubic-bezier(0.7, 0.1, 0.75, 0.9)`. Remove transitions entirely when the user prefers reduced motion.

## Agent Prompt Guide

- "Build a Primer repository-style page: white background, a `#f6f8fa` header strip with 1px `#d1d9e0` border, 14px body text in `#1f2328`, blue `#0969da` links, one green `#1f883d` primary button, 6px radius everywhere."
- "A list of issues: rows 1px apart, title 14px semibold, metadata 12px `#59636e`, label pills with soft fills, a state icon in green or red."
- "A settings form: 32px inputs with 1px `#d1d9e0` borders, labels 14px 600, helper text 12px `#59636e`, a danger zone box with a red border and a danger button."
- Palette reminder: bg `#ffffff`, panel `#f6f8fa`, ink `#1f2328`, muted `#59636e`, border `#d1d9e0`, accent `#0969da`, success `#1f883d`, attention `#9a6700`, danger `#cf222e`.
- Choose every color by its role; when two roles seem to fit, use the more muted one.
