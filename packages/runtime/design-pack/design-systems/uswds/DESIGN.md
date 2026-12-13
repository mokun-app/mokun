# U.S. Web Design System

> Category: Open-source system
> A plain-language public-service system: serif headings, a humanist sans body, deep civic blue, 8px spacing units and strict accessibility. Built for forms, informational pages and service flows that must be readable by everyone.

## Visual Theme & Atmosphere

This system is made for pages that people have to use, not admire: renew something, find a rule, fill in a form. White background, near-black text, one dependable blue for action, a serif for headings and a clean sans for reading. Spacing is generous and predictable, borders are visible, color never carries meaning alone, and every state has a text or icon cue.

**Key Characteristics:**

- White page (`#ffffff`), light gray bands (`#f0f0f0`) to group content, near-black ink (`#1b1b1b`).
- Primary blue `#005ea2` with dark hover `#1a4480` and darker pressed `#162e51`; secondary red `#d83933`; no decorative gradients.
- Merriweather-style serif for headings, Source Sans Pro-style sans for body, UI and forms; Roboto Mono for code. All three are open fonts, with Georgia and Helvetica as fallbacks.
- Square form fields (1px dark border, 0 radius), 4px buttons, 8px cards.
- Everything sits on an 8px unit (with a 4px half unit), 12-column grid, 1024px container.
- Visible focus: a 4px bright-blue outline `#2491ff`.
- Plain, direct, sentence-case language.

## Color Palette & Roles

- **Base (cool gray):** lightest `#f0f0f0`, lighter `#dfe1e2`, light `#a9aeb1`, base `#71767a`, dark `#565c65`, darker `#3d4551`, ink `#1b1b1b`.
- **Primary (blue):** lighter `#d9e8f6`, light `#73b3e7`, primary `#005ea2`, vivid `#0050d8`, dark `#1a4480`, darker `#162e51`. Links use primary, hover primary dark, active primary darker, visited violet `#54278f`.
- **Secondary (red):** lighter `#f3e1e4`, light `#f2938c`, secondary `#d83933`, vivid `#e41d3d`, dark `#b50909`, darker `#8b0a03`.
- **Accents:** warm orange `#fa9441`, cool cyan `#00bde3`.
- **State:** error `#d54309` (lighter `#f4e3db`, dark `#b50909`); warning `#ffbe2e` (lighter `#faf3d1`, dark `#e5a000`); success `#00a91c` (lighter `#ecf3ec`, dark `#008817`); info `#00bde3` (lighter `#e7f6f8`, dark `#009ec1`); disabled fill `#c9c9c9` with `#454545` text.
- **Dark bands:** primary darker `#162e51` with white text and cool-accent headings.

Text on white must reach 4.5:1; ink on white is far above, `#565c65` on white is about 6.7:1, and `#71767a` (4.6:1) is the lightest text gray allowed on white.

## Typography Rules

- **Fonts:** headings `'Merriweather', Georgia, Cambria, serif`; body and UI `'Source Sans Pro', 'Helvetica Neue', Helvetica, Roboto, Arial, sans-serif`; code `'Roboto Mono', Consolas, monospace`. Public Sans is the supported alternative for the sans role.
- **Scale (px):** 10 · 12 · 13 · 14 · 15 · 16 · 17 · 18 · 20 · 22 · 24 · 28 · 32 · 36 · 40 · 48 · 56 · 64 · 80 · 120.
- **Defaults:** body 16px (light 300 and bold 700 are loaded, plus regular 400), line-height 1.62; h1 40px, h2 32px, h3 22px, h4 16px, h5 15px, h6 13px; heading line-height 1.2; small text 14px; lead paragraph 22px serif at 1.75.
- Line-height steps: 1 · 1.2 · 1.35 · 1.5 · 1.62 · 1.75. Body copy uses 1.5-1.75, headings 1.2.
- Reading measure ranges from 44ex (narrow) through 68ex (default prose) to 88ex (widest); keep paragraphs inside it.
- Buttons are bold; links are underlined; no all-caps blocks of text.

## Component Stylings

- **Button:** `#005ea2` fill, white bold label, 4px radius, padding 12px 20px, full width on small screens and auto width from 480px. Hover `#1a4480`, pressed `#162e51`, focus outline offset 4px. Variants: secondary (red `#d83933`), accent cool and accent warm, base, outline (transparent with an inset 2px primary stroke), big (16px 24px padding, larger label), unstyled. Disabled = `#c9c9c9` fill with `#454545` label and a not-allowed cursor.
- **Input / textarea / select:** 40px high, 1px solid `#565c65`, **0 radius**, 8px padding, 16px text, 8px above; label above the field, hint in gray between label and field; an error state draws a 4px border in `#b50909`, a success state a 4px border in `#00a91c`.
- **Checkbox and radio:** custom 2px-radius boxes with a 2px border; tile variant uses a 2px border and 4px radius.
- **Card:** 2px `#dfe1e2` border, 8px radius, 24px padding, 22px serif heading, 32px bottom margin.
- **Alert:** `#f0f0f0` body, 8px left bar in the status color, 20px horizontal and 16px vertical padding, 32px icon; slim variant drops the heading.
- **Banner / header:** a `#f0f0f0` band at the very top for site-wide notices; header, footer and identifier content are capped at the 1024px container.
- **Accordion:** header buttons on `#f0f0f0` with 4px borders. **Modal:** 8px radius, 480px wide by default, 880px for the large size. **Pagination:** 4px-radius buttons with 1px borders. Step indicator, process list, summary box and in-page navigation use the same blue and gray tokens.

## Layout Principles

- **Spacing units** are multiples of 8px: 1 = 8, 2 = 16, 3 = 24, 4 = 32, 5 = 40, 6 = 48, 7 = 56, 8 = 64, 9 = 72, 10 = 80, 15 = 120; half units 05 = 4, 105 = 12, 205 = 20. Hairlines are 1px and 2px.
- **Grid:** 12 columns; container 1024px at desktop; page margin 32px at desktop and 16px on mobile; column gap 32px at desktop, 16px on mobile.
- **Sections:** 32px vertical padding on mobile, 64px from 640px up.
- Touch targets are 48px (unit 6); form fields stack vertically with 24px between groups; limit inputs to 480px wide.
- Landmarks matter: skip link first, one `main`, headings in order.

## Depth & Elevation

Components are flat: structure comes from 1-2px borders and gray bands. For the rare floating element there are five shadow steps, all at 10% black: 1 = `0 1px 4px`, 2 = `0 4px 8px`, 3 = `0 8px 16px`, 4 = `0 12px 24px`, 5 = `0 16px 32px`. Never put a shadow on a form field.

## Do's and Don'ts

- Do write in plain language and keep one primary action per view.
- Do show errors next to the field in text, with the red bar, and summarize them at the top of long forms.
- Do keep labels visible; placeholders never replace labels.
- Do keep text-to-background contrast at 4.5:1 and non-text borders at 3:1.
- Don't round form fields, and don't remove the 4px focus outline.
- Don't use color alone for status; pair it with an icon and a word.
- Don't mimic an official government site: no seals, no "official website" banners or `.gov` claims.
- Don't mix more than the serif, the sans and the mono; no decorative display faces.

## Responsive Behavior

- Breakpoints: mobile 320px, mobile-lg 480px, tablet 640px, tablet-lg 880px, desktop 1024px, desktop-lg 1200px, widescreen 1400px. Layout is mobile-first.
- Below 480px buttons span the full width; from 480px they size to content.
- From 640px sections get 64px padding and flag cards switch to side-by-side; from 1024px the desktop margins (32px) and column gap (32px) apply.
- Primary navigation sits behind a Menu button below desktop; forms remain a single column at every width.
- Motion is minimal: 150ms ease-in-out for hover, 80ms for tooltips, none for essential content; respect reduced-motion.

## Agent Prompt Guide

- "Make a service page: white background, a gray `#f0f0f0` notice band, a 40px serif title, 16px sans body at line-height 1.62 inside a 1024px container, one blue `#005ea2` button."
- "Build an application form: labels above 40px square fields with a 1px `#565c65` border, hint text in `#565c65`, a red `#b50909` error bar and message on invalid fields, a bold primary Continue button."
- "A card grid: three cards with 2px `#dfe1e2` borders, 8px radius, 24px padding, 22px serif titles and a text link each."
- Palette reminder: ink `#1b1b1b`, gray band `#f0f0f0`, border `#a9aeb1`, primary `#005ea2`, error `#d54309`, success `#00a91c`, focus `#2491ff`.
- Pick colors from the named ramps only; if a shade is missing choose the nearest step of the same family.
