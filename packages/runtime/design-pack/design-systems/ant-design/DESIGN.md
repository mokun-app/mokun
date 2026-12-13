# Ant Design

> Category: Open-source system
> The default theme of the Ant Design React library (v6): a dense, 14px, blue-accented enterprise system for admin consoles, data tables, forms and dashboards.

## Visual Theme & Atmosphere

Certain, dense and conventional. Ant Design is built for people who spend all day in back-office tools: small type (14px), 32px controls, thin grey borders, a single strong blue and pastel status tints. Nothing decorative; every surface says what state it is in. The page is light grey (`#F5F5F5`), content sits on white panels, and a navy header and sider (`#001529`) anchor the shell.

Upstream (Ant Design 6.6, default and dark algorithms): the seed colours, the derived palette steps, every size, radius, shadow and motion value, and the component shapes below. Mokun's pairing: the mapping onto Mokun's token roles, the 13px small-text step (the code size), the 80px spacing step and the section rhythm.

## Color Palette & Roles

Light, with dark in parentheses (`data-theme="dark"`):

- **Layout background:** `#F5F5F5` (`#000000`) - the page.
- **Container:** `#FFFFFF` (`#141414`) - cards, tables, forms. Elevated layers (modals, dropdowns): `#FFFFFF` (`#1F1F1F`).
- **Quiet fill:** `#FAFAFA` (`#1F1F1F`) - table header, hover rows, tags.
- **Text:** `#1F1F1F` at 88% black (`#DCDCDC` at 85% white); secondary 65% `#595959` (`#ADADAD`); tertiary 45% `#8C8C8C`; placeholder and disabled 25% `#BFBFBF`.
- **Border:** `#D9D9D9` (`#424242`); divider `#F0F0F0` (`#303030`).
- **Primary:** `#1677FF` (`#1668DC`), hover `#4096FF` (`#3C89E8`), active `#0958D9` (`#1554AD`), selected background `#E6F4FF`.
- **Status:** success `#52C41A`, warning `#FAAD14`, error `#FF4D4F`, info = primary; dark variants `#49AA19`, `#D89614`, `#DC4446`. Pale alert fills: `#F6FFED`, `#FFFBE6`, `#FFF2F0`, `#E6F4FF`.
- **Presets** (tags, charts only): blue `#1677FF`, purple `#722ED1`, cyan `#13C2C2`, green `#52C41A`, magenta `#EB2F96`, red `#F5222D`, orange `#FA8C16`, yellow `#FADB14`, volcano `#FA541C`, geekblue `#2F54EB`, gold `#FAAD14`, lime `#A0D911`.
  White on `#1677FF` is about 4:1; keep primary labels 14px or larger and semibold where it matters.

## Typography Rules

- **Family:** the system UI stack (`-apple-system`, `Segoe UI`, `Roboto`, `Helvetica Neue`, `Arial`, `Noto Sans`, `sans-serif`). Code: `SFMono-Regular`, `Consolas`, `Liberation Mono`, `Menlo`, `Courier`.
- **Scale (px):** 12 · 13 · 14 · 16 · 20 · 24 · 30 · 38. Base is 14 with 22px line height (1.57); small 12/20; large 16/24. Headings: h1 38/46, h2 30/38, h3 24/32, h4 20/28, h5 16/24, all weight 600.
- **Weights:** 400 and 600 only. Emphasis comes from colour and strokes, not from bold 700 or italics.

## Component Stylings

- **Button:** 32px tall (small 24, large 40), 6px radius, 15px horizontal padding plus a 1px border. Primary = blue fill, white label; default = white fill, grey border, blue text and border on hover; text and link variants carry no border. One primary per view.
- **Input / Select:** 32px, 4px by 11px padding, 1px `#D9D9D9` border, 6px radius; focus turns the border blue and adds a 2px translucent blue glow; placeholder `#BFBFBF`.
- **Card:** white, 8px radius, 24px body padding, a 16px semibold header with 24px side padding and a 1px `#F0F0F0` rule beneath; optional soft shadow.
- **Table:** header `#FAFAFA` with 600 text, 16px cell padding, row hover `#FAFAFA`, no zebra stripes.
- **Tag:** 4px radius, 12px text, 0 by 7px padding, pastel fill from a preset with its dark text.
- **Menu / Tabs:** selected menu item `#E6F4FF` with blue text; active tab has blue text and a 2px blue underline, no fill.
- **Tooltip:** `rgba(0,0,0,0.85)` fill, white 14px text, 4px radius, 6px by 8px padding. **Modal:** 8px radius, 20px by 24px body, mask `rgba(0,0,0,0.45)`.

## Layout Principles

- 4px grid: 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48; gaps between controls 8, inside forms 16-24, panel padding 24.
- Shell: 64px navy header, navy sider, light-grey content area with white panels; content width 1200px, side padding 24px.
- 24-column grid with breakpoints at 480, 576, 768, 992, 1200, 1600 and 1920px.
- Section rhythm for pages: 64px desktop, 48px tablet, 32px phone (Mokun's pairing).

## Depth & Elevation

Flat first: borders and tone carry hierarchy. Floating layers use the popup shadow (`0 6px 16px` at 8%, `0 3px 6px -4px` at 12%, `0 9px 28px 8px` at 5%); small raised surfaces may use the lighter tertiary shadow (`0 1px 2px` at 5%, `0 1px 6px -1px` at 3%, `0 2px 4px` at 3%). In dark mode the shadow colour is white at one fifth of that strength, so separation comes from lighter layers (`#000000` → `#141414` → `#1F1F1F`).

## Do's and Don'ts

- Do keep one primary button per view and demote the rest to default.
- Do read surfaces by role (layout, container, elevated) so dark mode can flip the ladder.
- Do reserve preset colours for tags and charts; status colours for status.
- Don't use weights above 600, italics in chrome or pill-shaped buttons.
- Don't mix radii on neighbouring elements (card 8px, control 6px, tag 4px).
- Don't hard-code white or `#FAFAFA` in components; name the role.

## Responsive Behavior

- Phone (<576px): single column, 12px page padding, tables scroll horizontally, sider collapses to a drawer.
- Tablet (576-991px): 16px padding, two-column forms, collapsed sider with icons.
- Desktop (>=992px): full sider, 24px padding, up to 24 grid columns inside the 1200px content width.
- Controls keep their heights at every size; only layout columns change. The sider and form behaviours above are Mokun's guidance for pages built on these tokens.

## Agent Prompt Guide

- Use `#F5F5F5` for the page, white panels with `#D9D9D9` borders, 14px text and 32px controls.
- One `#1677FF` primary action per view; status through the four pale fills and their saturated dots.
- Build dense but even layouts on the 4px grid; keep headings at 600 and body at 400.
- Offer dark mode by switching the role values, not by inverting colours.
- Do not present the result as the official Ant Design site; it is a style built from the open-source tokens.
