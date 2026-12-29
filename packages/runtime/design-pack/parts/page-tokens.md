# The design system on the page

## With a project design system

The design-system notice in the conversation says which files the project's design system has
(its `DESIGN.md`, a token stylesheet, fonts, logos and other assets) and how a page refers to
them. Follow it exactly:

- **Link, never copy or retype.** Link the token stylesheet in `<head>`, before the page's own
  `<style>`, with the path the notice gives (relative to the page's own folder). Refer to logos
  and assets the same way (`<img src>` with the notice's path). Mokun places the stylesheet, the
  fonts it loads and the assets you reference next to the page when you write it — never copy
  those files yourself, never paste the stylesheet into the page and never write its values as
  literals.
- **Use the whole system, through `var()`:** canvas and surfaces, the text tiers and muted text,
  borders, the accent and the text on it, status colors, the focus ring, the display / body /
  mono fonts and the type scale, the spacing scale, every radius, shadows or elevation, motion
  durations and easing, and the chart series colors when the system has them. A page that only
  takes the accent has not used the design system.
- **Colors drawn by script** (canvas, chart libraries, WebGL, `el.style`) come from the roles too, never
  from literals: read them with `getComputedStyle(document.documentElement).getPropertyValue("--accent")`
  when you draw, or, on a page started from a template that defines `__mokunColor(expr)`, pass it a role
  expression such as `"color-mix(in oklab, var(--bg), var(--fg) 8%)"` for a ready color string.
- **Text on a colored ground** takes the ground's own role: `var(--accent-on)` on the accent,
  `var(--success-on)` / `var(--warn-on)` / `var(--danger-on)` on the status colors — never the page
  text color, which may be as dark as the ground.
- **Faded text** (ink at an alpha, a dimmed element) is not AA in every system: take a tier the system
  defines — `var(--fg-2)`, `var(--muted)` — instead. A page that has to keep a fade without a system declares
  `--design-system: initial` in its defaults layer, sets `--tone: var(--design-system) var(--muted)` beside
  the rule and reads `color: var(--tone, <the faded ink>)`: every system declares `--design-system` itself.
- **The page canvas** is the page's own: paint `html` / `body` with `var(--bg)` and `var(--fg)`. The
  browser's white canvas shows through otherwise, and a dark system's light text lands on it.
- **A role the system lacks:** derive it from one it has — same hue, other lightness —
  `oklch(from var(<accent token>) 92% c h)`; never a new literal color.
- **A template's tokens:** keep the example's tokens as they are. Its defaults sit in
  `@layer defaults`, which any unlayered rule beats, so the linked stylesheet's roles replace them
  by themselves — never retype or rebind them, and never redeclare a role the system defines.
- **Dark mode comes with the stylesheet** (a dark variant for `prefers-color-scheme` and for
  `[data-theme="dark"]`). Use its roles only, never light-only literals, so the page works in both.
- **Logos:** the system's own files, never redrawn; no logo file → a labelled placeholder.
- **Icons:** when the system has an icon set (`icons.json`), use its icons first, by their names;
  inline the SVG file — an entry marked `monochrome` takes the page's `color`. Another icon set
  only for what none of them shows.
- **Components from a slide deck:** a system made from a sample deck may list slide components
  (`components.json`). A page or any other medium takes their look — colors, type sizes, radii,
  icon treatment — not their slide positions. When the system has a `components.css`, link it
  like the token stylesheet and use its classes for cards, panels, headings and the like; they
  are written to flow in a page.
- **Components from a codebase:** the notice lists a code system's components (React bundle, native
  recreations). Where one fits a button, card, nav or form, the page takes that component — copy its
  snippet with `workspace_append` `from` and keep its `data-component` attributes, or mount it from
  `bundle.js` (its README gives the call) — and changes only the content; never draw a look-alike.
  A component marked stale is checked against its source file first.
- `DESIGN.md`'s rules for components, voice and what not to do apply as much as its tokens.
- A read-only folder named in the brief (a fetched repository, a codebase) is the code to match:
  read its tokens and components with `workspace_read` before you choose a value.

## Without a design system

Choose a small deliberate set — background, ink, one accent, one muted tone; two type families at
most — and declare it once, at the top of the first `<style>`, as the roles of the token schema
inside `@layer defaults { :root { … } }`, so a design system added later applies mechanically:

- colors `--bg --surface --surface-warm --fg --fg-2 --muted --meta --border --border-soft --accent
--accent-on --accent-hover --accent-active --success --success-on --warn --warn-on --danger
--danger-on`
- fonts `--font-display --font-body --font-mono`; radii `--radius-sm --radius-md --radius-lg
--radius-pill`; as many as the page needs, under exactly these names.

Then use only `var()` of them: a further color is derived (`color-mix(in oklab, var(--bg),
var(--fg) 8%)`), never a new literal. One spacing scale (4 / 8 based) and one type scale. The user
fine-tunes the page through the roles (the Design tab's Controls). A section with its own palette (a dark
slide) reads the roles through root snapshots — `--root-fg: var(--fg)` in the layer, `--bg:
var(--root-fg)` in the section — since a role cannot read itself.
A signature face outside the three font roles (a handwriting script) stays a private token in the same
layer, `--font-script: "Caveat Brush", cursive`, read with `var()`: a system never overrides a name it
does not define.
