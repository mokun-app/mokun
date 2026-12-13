# Radix Themes

> Category: Open-source system
> A calm, configurable component theme built on a 12-step color scale: indigo accent, slate grays, 4px-rhythm spacing and a medium radius. Built for modern SaaS dashboards, settings screens and tools where polish and light/dark parity matter.

## Visual Theme & Atmosphere

Radix Themes is quiet and precise. Every color comes from a twelve-step scale where each step has a job (page background, subtle panel, component fill, hover, border, solid, text), so any accent color and any gray can be swapped in without breaking contrast. The defaults are an indigo accent (`#3e63dd`) over cool slate grays, a medium corner radius and generous 100% scaling. Panels are slightly translucent, shadows are layered and soft, and focus rings are visible.

**Key Characteristics:**

- Twelve steps per hue: 1-2 backgrounds, 3-5 component fills, 6-8 borders, 9-10 solid fills, 11-12 text. Alpha variants (`a1`-`a12`) exist for overlays.
- Indigo accent with white text on solid fills; slate neutrals (`#fcfcfd` to `#1c2024`) that carry a faint blue tint.
- Light and dark appearances with the same structure: dark page `#111113`, text `#edeef0`.
- Radius scale 3 · 4 · 6 · 8 · 12 · 16px, multiplied by a global factor (none 0, small 0.75, medium 1, large 1.5, full pills).
- A global scaling multiplier (90-110%) changes spacing, type and control sizes together.
- Buttons keep the default arrow cursor (the cursor tokens set `default` for buttons, checkboxes, radios and switches; only links use a pointer).
- Em and quote text switch to an italic serif (Times New Roman) at 1.18x size, a deliberate contrast to the sans.

## Color Palette & Roles

Light (accent indigo, gray slate):

- **Page:** `#ffffff`; subtle surface `#f9f9fb` (step 2); component fill `#f0f0f3` (3); hover fill `#e8e8ec` (4); pressed fill `#e0e1e6` (5).
- **Borders:** separators `#d9d9e0` (6); interactive borders `#cdced6` (7); hovered borders `#b9bbc6` (8).
- **Text:** high contrast `#1c2024` (12); low contrast `#60646c` (11); placeholder-weight `#80838d` (10).
- **Accent indigo:** step 3 `#edf2fe`, 4 `#e1e9ff`, 7 `#abbdf9`, 8 `#8da4ef`, solid 9 `#3e63dd`, hover 10 `#3358d4`, text 11 `#3a5bc7`, deep text 12 `#1f2d5c`.
- **Status solids (step 9):** success green `#30a46c`, warning amber `#ffc53d`, danger red `#e5484d`; their step-11 text colors are `#218358`, `#ab6400` and `#ce2c31`.

Dark (indigo accent, slate): page `#111113`, surface `#18191b`, component `#212225`, hover `#272a2d`, borders `#363a3f` / `#43484e`, text `#edeef0` and `#b0b4ba`; indigo solid stays `#3e63dd`, hover `#5472e4`, text `#9eb1ff`; status text `#3dd68c`, `#ffca16`, `#ff9592`.

Rule of thumb: a solid fill is step 9 with white text (dark text for amber, yellow, lime, sky and mint); a soft fill is step 3 or alpha 3 with step 11 text; an outline is alpha 8 with step 11 text.

## Typography Rules

- **Sans:** `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', 'Open Sans', system-ui, sans-serif`; **mono:** `Menlo, Consolas, 'Bitstream Vera Sans Mono', monospace` at 0.95 of the surrounding size. No web font is required.
- **Nine sizes (size / line-height / letter-spacing):** 1 = 12/16/+0.0025em · 2 = 14/20/0 · 3 = 16/24/0 (the default) · 4 = 18/26/-0.0025em · 5 = 20/28/-0.005em · 6 = 24/30/-0.00625em · 7 = 28/36/-0.0075em · 8 = 35/40/-0.01em · 9 = 60/60/-0.025em.
- Headings use tighter line-heights (16 · 18 · 22 · 24 · 26 · 30 · 36 · 40 · 60px) than body text.
- **Weights:** light 300, regular 400, medium 500, bold 700; headings default to bold, button labels are medium.
- Body text is size 3 at 1.5; secondary text is size 2 in step 11; labels and captions are size 1-2.
- Strong uses bold; `em` and quotes use the serif italic described above.

## Component Stylings

- **Button:** four sizes at 24 · 32 · 40 · 48px high; horizontal padding 8 / 12 / 16 / 20px; radius follows the size (3 · 4 · 6 · 8px). Solid = accent 9 fill, white label, hover accent 10, pressed accent 10 darkened by 8%. Soft = accent alpha 3 fill with accent alpha 11 text. Outline = inset 1px accent alpha 8 with accent text. Ghost = text only. Focus: 2px outline in step 8, offset 2px.
- **Text field:** 24 · 32 · 40px high, white surface (85% opaque), inset 1px gray alpha 7 border, radius by size, focus outline 2px accent step 8.
- **Card:** translucent panel (`rgba(255,255,255,0.7)` over the page with a 64px blur, or solid), 1px border, padding 12 · 16 · 24px by size, radius 8px (12px for the larger sizes).
- **Callout and badge:** soft fills (alpha 3) with step 11 text; callouts have 8px gaps and 12px padding, badges 4px by 8px.
- **Separator:** 1px line in accent alpha 6. **Table (surface variant):** panel fill, 1px gray alpha 5 border, header row on gray alpha 2.
- **Dialog:** panel color, shadow step 6, show animation 200ms, hide 100ms; overlay black alpha 6 (alpha 8 in dark).
- **Section:** vertical padding 24 · 40 · 64 · 80px. **Container:** max width 448 · 688 · 880 · 1136px.

## Layout Principles

- **Space scale (px, at 100%):** 4 · 8 · 12 · 16 · 24 · 32 · 40 · 48 · 64. The pack maps its roles onto 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 80.
- Controls are sized with the same scale: a size-2 button is `space-6` (32px) high; a size-3 field is `space-7` (40px).
- Content width follows the container ladder (448 / 688 / 880 / 1136px); center it and keep 16-24px gutters.
- Use flex and grid layout primitives with gaps from the scale; avoid one-off margins.
- Section padding: 80px desktop, 64px tablet, 40px phone.

## Depth & Elevation

Depth is a stack of soft layers, never a single hard drop. Six shadow steps exist: 1 is an inset well (text fields, text areas, sliders, switches, checkboxes); 2 is a hairline-plus-tiny lift (segmented control: `0 0 0 1px` gray alpha 3, `0 1px 3px` black alpha 1); 3 is a mid-weight floating shadow; 4 is for hover cards (`0 8px 40px` blur); 5 for popovers, menus and selects (`0 12px 60px`); 6 for dialogs.
Step 3 in light mode: `0 0 0 1px rgba(0,0,51,0.06), 0 2px 3px -2px rgba(0,0,51,0.06), 0 3px 12px -4px rgba(0,0,0,0.10), 0 4px 16px -8px rgba(0,0,0,0.10)`; in dark mode the ring becomes `rgba(214,235,253,0.19)` and the blacks are 15-50% opaque.
Panels may use a translucent fill with a 64px backdrop blur; use a solid panel when text must stay readable over busy content.

## Do's and Don'ts

- Do pick colors by step: 9 for solids, 11 and 12 for text, 6-8 for borders, 3-5 for fills.
- Do pair one accent with one gray; change both together.
- Do keep every state visible: hover (step 10 on solids, alpha 4 on soft fills), pressed (alpha 5), focus ring, disabled (gray alpha 3 fill, gray alpha 8 text).
- Do use the radius scale as a system: one radius factor for the whole app.
- Don't mix more than two hues besides status colors on a screen.
- Don't use text colors below step 11 for readable copy.
- Don't set a pointer cursor on buttons or invent heights outside the 24 · 32 · 40 · 48 ladder.
- Don't add opaque heavy shadows; keep them layered and low-opacity.

## Responsive Behavior

- **Breakpoints:** xs 520px, sm 768px, md 1024px, lg 1280px, xl 1640px, mobile-first.
- Components accept per-breakpoint sizes (for example a button that is size 3 on phones and size 2 from 768px); containers step up through the 448 / 688 / 880 / 1136px widths.
- The scaling factor can be lowered (90-95%) for dense desktop tools or raised (105-110%) for touch-first views.
- Motion is short: dialog show 200ms and hide 100ms, fades 160-200ms, all on `cubic-bezier(0.16, 1, 0.3, 1)`; smaller popover and tooltip animations run 100-140ms. Skeleton pulses run 1000ms.

## Agent Prompt Guide

- "Build a Radix Themes dashboard: `#ffffff` page, 14px slate text, cards at 8px radius with a 1px `#d9d9e0` border and 16px padding, one solid indigo `#3e63dd` button (32px high, white label)."
- "A settings page: stacked 24px sections, labels 14px medium, 32px text fields with an inset 1px border, soft indigo badges (`#edf2fe` fill, `#3a5bc7` text), a red outline button for destructive actions."
- "Dark mode: page `#111113`, cards `#18191b`, borders `#363a3f`, body `#edeef0`, secondary `#b0b4ba`, the same indigo solid."
- Palette reminder: ink `#1c2024`, secondary `#60646c`, surface `#f9f9fb`, border `#d9d9e0`, accent `#3e63dd`, success `#30a46c`, warning `#ffc53d`, danger `#e5484d`.
- Stay on the twelve-step logic: if a color is missing, take another step of the same hue rather than a new hex.
