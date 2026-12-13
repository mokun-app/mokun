# Icons

- **The project's own icons come first.** When the design-system notice lists an icon set
  (`icons.json`), pick every icon from it and fall back to the icons below only for what no entry
  fits. A name often says nothing about the drawing: when the notice names icon sheets (pictures
  of the icons with each `name` beneath), look at them and choose by how an icon looks, then find
  its entry by that `name` (or one of its `aliases`; the entry's `label` is the name as the source
  spelled it). Read the file's SVG and write it inline in the page: an entry marked
  `monochrome` draws in `currentColor`, so `color` on it or its parent sets the color (use the
  entry's `colorToken` when you want the source's own color) — a linked `<img>` shows it in black.
  Icons of one set share one style; do not mix them with Phosphor on the same page.
- Use Phosphor icons and only where an icon helps recognition (navigation, actions, status, a
  feature list a reader scans). Load the font once in `<head>`:
  `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@phosphor-icons/web@2.1.1/src/regular/style.css">`
  and write `<i class="ph ph-NAME" aria-hidden="true"></i>` (for example `ph-arrow-right`,
  `ph-check-circle`, `ph-chart-line-up`). Pair an icon-only button with an `aria-label`.
- One icon style per page (regular weight), one size per role, colored with the text color or the
  accent token — never a rainbow of icon colors.
- Never emoji as icons or bullet decoration, never hand-drawn SVG icons, and never a logo redrawn
  as an icon (see `brand-and-facts.md`).
- Not every heading needs an icon and not every card needs one either; a list of eight cards with
  eight icons reads as a template.
