# Bootstrap

> Category: Open-source system
> The default look of Bootstrap 5.3: a 12-column, system-font, blue-primary kit for content sites, admin screens and forms that need to be familiar, fast to build and obviously usable.

## Visual Theme & Atmosphere

Plain, sturdy and familiar. White pages, `#212529` text, a bright "Bootstrap blue" primary, thin grey borders and modest 6px corners. The system never tries to be distinctive: components look like the ones users already know, spacing comes from a short scale, and colour is divided into eight named roles (primary, secondary, success, info, warning, danger, light, dark) each with a subtle background, border and text variant. Light and dark themes share the same structure.

Upstream (Bootstrap v5.3.8, SCSS variables): every colour, the type scale, spacing scale, radii, shadows, breakpoints, container widths and component padding below. Mokun's pairing: the mapping onto Mokun's token roles, the 12px, 20px and 80px spacing steps that Bootstrap's scale does not name, and the section rhythm.

## Color Palette & Roles

Light, with dark in parentheses (`data-theme="dark"`):

- **Body background:** `#FFFFFF` (`#212529`); secondary background `#E9ECEF` (`#343A40`); tertiary background `#F8F9FA` (`#2B3035`).
- **Body text:** `#212529` (`#DEE2E6`); secondary text at 75% opacity, tertiary at 50%. Emphasis text: `#000000` (`#FFFFFF`).
- **Border:** `#DEE2E6` (`#495057`); card and dropdown borders are black at 17.5% (white at 15%).
- **Primary:** `#0D6EFD`, hover `#0B5ED7`, active `#0A58CA`. Links `#0D6EFD` with an underline, hover `#0A58CA`; dark links `#6EA8FE`, hover `#8BB9FE`.
- **Theme colours:** secondary `#6C757D`, success `#198754`, info `#0DCAF0`, warning `#FFC107`, danger `#DC3545`, light `#F8F9FA`, dark `#212529`.
- **Subtle variants** (tint 80%, border tint 60%, text shade 60%): primary `#CFE2FF` / `#9EC5FE` / `#052C65`; success `#D1E7DD` / `#A3CFBB` / `#0A3622`; warning `#FFF3CD` / `#FFE69C` / `#664D03`; danger `#F8D7DA` / `#F1AEB5` / `#58151C`; info `#CFF4FC` / `#9EEAF9` / `#055160`. In dark mode the roles invert: backgrounds are shade 80% (`#031633`), borders shade 40% (`#084298`), text tint 40% (`#6EA8FE`).
- **Extended hues:** indigo `#6610F2`, purple `#6F42C1`, pink `#D63384`, orange `#FD7E14`, teal `#20C997`, plus gray-100…900 from `#F8F9FA` to `#212529`.
  White on primary is exactly 4.5:1, the system's minimum; the dark theme keeps the same primary fill but uses the lighter link colour for text.

## Typography Rules

- **Family:** the native stack (`system-ui`, `-apple-system`, `Segoe UI`, `Roboto`, `Helvetica Neue`, `Noto Sans`, `Liberation Sans`, `Arial`, `sans-serif`). Mono: `SFMono-Regular`, `Menlo`, `Monaco`, `Consolas`, `Liberation Mono`, `Courier New`.
- **Scale (px):** small 14 · base 16 · lead and h5 20 · h4 24 · h3 28 · h2 32 · h1 40; display 1-6 run 80, 72, 64, 56, 48, 40 at weight 300. Headings shrink fluidly below the large breakpoint.
- **Weights:** body 400, headings 500, bold 700; `lead` text 20px at 300.
- **Line height:** 1.5 for body, 1.2 for headings and display (utility steps 1.25 and 2); heading margin-bottom 8px, paragraph margin-bottom 16px.

## Component Stylings

- **Button:** 38px tall (small 31px, large 48px); padding 6px by 12px (4/8 small, 8/16 large); 16px label, weight 400; 6px radius (4 small, 8 large). Primary fill darkens by 15% on hover and 20% on press; outline variants fill on hover. Focus adds a 4px ring.
- **Form control:** 38px, 6px by 12px padding, 1px `#DEE2E6` border, 6px radius; focus shows border `#86B7FE` plus the 4px blue ring at 25%. Valid and invalid states use green `#198754` / red `#DC3545`.
- **Card:** 6px radius, 1px translucent border, 16px padding, optional header with a 3% body-colour tint. No shadow.
- **Alert:** 16px padding, 6px radius, subtle background, subtle border, emphasis text.
- **Table:** 8px cell padding, 1px row rules, hover and striping use the emphasis colour at 7.5% and 5%.
- **Modal:** 8px radius, 16px padding, 500px wide by default, translucent border; dropdowns 6px radius.
- **Navbar:** 8px vertical padding. Badges follow the 6px radius; the 50rem pill radius is a utility for chips and avatars.

## Layout Principles

- 12-column grid with 24px gutters; containers cap at 540 / 720 / 960 / 1140 / 1320px from the small to the xxl breakpoint, with 12px padding either side.
- Breakpoints: 576, 768, 992, 1200, 1400px.
- Spacing scale in rem: 0.25, 0.5, 1, 1.5, 3 (4 · 8 · 16 · 24 · 48px); forms and cards use 16px.
- Page sections: 96px desktop, 48px tablet, 24px phone (Mokun's pairing, built from the 48px and 24px steps).

## Depth & Elevation

Flat by default; borders do the separating. Shadows are opt-in utilities: small `0 2px 4px` at 7.5%, regular `0 8px 16px` at 15%, large `0 16px 48px` at 17.5%, inset `0 1px 2px` at 7.5%. Dropdowns and modals sit on the regular shadow or a translucent border; focus uses the 4px blue ring.

## Do's and Don'ts

- Do use the named colour roles (primary, success, danger) instead of ad-hoc hues.
- Do keep forms to one column on phones and use the 16px spacer between fields.
- Do give links an underline; hover darkens them by 20%.
- Don't remove focus rings or lower body text below 16px.
- Don't mix radii inside one component; use the 4/6/8px steps by size.
- Don't use blue as decoration when it is not an action or a link.

## Responsive Behavior

- Phone (<576px): fluid container, one column, stacked buttons, 24px gutters.
- Tablet (576-991px): two columns, containers 540-720px.
- Desktop (>=992px): up to 12 columns, containers 960-1320px, navbars expand.
- Headings scale down fluidly, controls keep their heights, and tables scroll horizontally inside a wrapper.

## Agent Prompt Guide

- Start with white, `#212529` text, `#DEE2E6` borders and the single `#0D6EFD` primary action.
- Use 16px body text, 6px corners, 38px controls and the 4 · 8 · 16 · 24 · 48 spacing scale.
- Express state with the subtle variants (pale background, matching border, dark text), never with full-saturation backgrounds.
- Provide a dark theme by switching to the dark role values, not by filtering colours.
- Do not present the page as the official Bootstrap site or use its logo.
