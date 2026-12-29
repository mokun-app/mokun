# Design pack — authored sources

Mokun-owned half of the Design tab's content pack. `scripts/stage-design-pack.mjs` merges it with
the curated upstream files pinned in `scripts/design-pack-pin.json` and stages the result into
`<runtime>/design-pack/` for the macOS bundle and the Tauri sidecar (dev and release).

- `skills/<skill>/SKILL.md` — one skill per design output type (`OUTPUT_TYPE_SKILLS` in the stager).
  They are user-invoked only (`disable-model-invocation`): the runtime activates the one the design
  project declares; an `auto` project's `design-auto` loads the type skill it picks.
- `skills/<skill>/templates/<id>/GUIDE.md` — every template's guide is authored here (with the
  `title` / `description` the clients show as "Start from" chips). Upstream template guides are
  never staged: they were written for other hosts. The upstream example and assets land beside it.
- `code-skill/SKILL.md` — the one hand-written part of `design-code`, the code surface's design skill
  (`mode: code`, model-invocable): `scripts/design-pack-code-skill.mjs` stages it with code variants of
  `shared/` and selected `parts/`, each rewrite naming the exact text it replaces (staging fails when a
  source changes under it) and a final scan for chat-only vocabulary.
- `every-design.md` — ends every output type's `SKILL.md`: draft on the page and in parts, plain
  words for someone who does not code, and the controls of the app by their names there (bold names are checked against both
  clients' catalogs).
- `shared/` — copied into every skill's `references/` (the source folder is not named
  `references/`: the repo ignores that name); type-neutral.
- `parts/` — references only some skills receive (`SKILL_PARTS` in the stager), e.g. the Mokun deck
  stage (`deck-stage.html`) that every deck — and every staged deck template, rebuilt by
  `scripts/design-pack-deck-stage.mjs` — runs on. It is also the starter of a new deck (the opening
  of a complete page, copied with `read_skill_file … to`); the stager takes only its style and
  script blocks.
- Parts that are page scripts (`.js`, e.g. `motion-kit.js`) stage into the skill's `references/vendor/`
  beside the pinned libraries (`partTarget` in the stager), so a page copies every script it loads from one
  folder. `motion-stage.html` is the film starter of `design-animation`: a fixed `#stage[data-mokun-stage]`
  fitted to the window by one fit function, both scripts, one registered timeline; a film is a copy of it.

- `parts/prototype-shell/` (+ `prototype-shell.html` / `.md`) — the runtime every clickable phone prototype runs on
  (`window.Proto`: screens, tab stacks, sheets, pagers, forms, `Proto.audit()`). Pages carry two markers
  (`<!--mokun:prototype-shell-->`, `<!--mokun:prototype-shell-js-->`); `scripts/design-pack-prototype-shell.mjs` inlines the
  shell (with the iPhone frame's CSS from `device-frames.html`) when staging, so it exists once in the source.
- `skills/<skill>/templates/<id>/{GUIDE.md,example.html}` without an entry in the pin is an **authored template**: the
  stager stages it as it is (composing the shell where the markers are), lists it in the catalog (`source: "mokun"`)
  and the guide's `title` / `description` name it in the "Start from" chips. Add its id to the skill's template list.
  A template whose staged example carries the composed shell is a **prototype**: its catalog entry gets
  `prototype: true`, and the stager appends `[multi-screen clickable prototype]` to its entry in the staged
  skill's template list (the runtime's `templates` list in the `get_artifact_craft` result says the same), so a
  brief for one screen does not start from a multi-screen app. Never write the note by hand.
  A guide may list pack fonts in its front matter (`fonts:`, one file name per `- ` line, e.g. `- Inter-var.woff`):
  the stager copies each named file byte for byte from the pinned `fonts` section into the staged template's
  `assets/fonts/`, where the example's `@font-face` rules point; a name the pin does not list fails staging.
- Skill links — after staging, `scripts/design-pack-skill-links.mjs` checks the paths every staged `.md` names against
  its skill: a path that resolves only beside the file is rewritten to the skill-root path `read_skill_file` takes
  (`templates/` and verbatim files excepted), and a `references/…` path or known file name the skill does not ship
  fails staging. Give such a file to the skill in `SKILL_PARTS` or reword the sentence without the path.
- `licenses/Apache-2.0.txt` — the license text the stager copies to `licenses/apache-2.0-LICENSE` when a
  derived work in the pin is under Apache-2.0.
- `ports/` — for upstream pages built on the Tailwind Play CDN (which pages cannot load): the
  utilities each page uses, compiled once with Tailwind CSS (`npx tailwindcss --content
example.html --minify`) and inlined by the stager in place of the CDN script (pin `port`).

## Template token contract

A template page takes a design system mechanically: it links the system's `tokens.css`, and the
system's colors, fonts and radii replace the template's own — nobody rebinds anything. The contract
(`scripts/design-pack-template-roles.mjs` owns the check and the rewrite):

1. **Role names are the token schema** every pack system defines: colors `--bg --surface
--surface-warm --fg --fg-2 --muted --meta --border --border-soft --accent --accent-on
--accent-hover --accent-active --success --warn --danger`, fonts `--font-display --font-body
--font-mono`, radii `--radius-sm --radius-md --radius-lg --radius-pill` (`--focus` is also
   a role: the runtime theme reads it). A template keeps a value as its own by a private name.
   **Text on a role-colored ground** has its own roles: `--accent-on` (a system authors it) and
   `--success-on --warn-on --danger-on`, which the stager derives for every pack system and the
   token writers (`tokens.json`, Figma) derive for theirs, and so does every system the user brings
   (a stylesheet of a folder or archive that declares `--warn` without `--warn-on` gets it when the
   system is written, `withStatusOnRolesInFiles`) (`withStatusOnRoles`,
   `packages/runtime/src/design/design-on-roles.ts`): in each rule block that declares a status
   color, `--warn-on: color(from var(--warn) srgb-linear …)` is black or white by the ground's WCAG
   relative luminance (crossover 0.179), so it is at least 4.58:1 on any ground (all 255 status
   grounds of the 74 systems, light and dark variants, measured ≥ 4.63:1). A block that sets the
   ground declares the on-role again (a `var()` is read where it is declared). A system that
   authors its own `--warn-on` keeps it.
2. **Defaults live in `@layer defaults`.** Every custom property of the top-level `:root` / `html`
   (also in `@media` and `[data-theme]` variants) sits in that layer; an unlayered stylesheet
   beats it whatever the order, the user's edits block beats both. Ordinary declarations of those
   blocks stay unlayered.
3. **Literal colors only as role defaults** — a role declaration in the layer. Rules, private
   tokens, `style=""` and SVG presentation attributes use `var(--accent)`,
   `color-mix(in oklab, var(--bg), var(--fg) 8%)` or `oklch(from var(--accent) 92% c h)`. Allowed:
   `transparent`, `currentColor`, black or white in shadows, anything in `url()` and `@font-face`.
4. **Fonts through roles**; a named family appears only in a root default (a font role, or a
   template-private token such as `--font-script: "Caveat Brush", cursive` that a system does not
   override) and in `@font-face`.
5. **Section themes** (a non-root rule that re-declares roles) read the roles through root
   snapshots: `--root-<role>: var(--<role>)` in the layer, `--bg: var(--root-fg)` in the section.
   A rule that can only match the page's own `<html>` / `<body>` as written (`body`, or a class or
   attribute that tag carries: `.tpl-x` on `<body class="tpl-x">`) is a **page rule**, not a section
   theme: its custom properties are role defaults, laid over the root's in `@layer defaults` (the
   later rule wins, as the body's own declaration beats the root's), so a system replaces the whole
   palette. `body[data-theme=night]` without that attribute on the tag stays a section theme.
6. **Chrome is exempt:** blocks the stager composes as viewer chrome (the deck stage's style, the
   prototype shell's device frame) carry `data-mokun-chrome`; a source file may not.
7. **Colors painted from script follow the roles too.** In every inline script and local `.js` file of
   the page (`scripts/design-pack-script-colors.mjs` finds them on the syntax tree), a string that is a
   color — a hex, `rgb()`/`hsl()`/`oklch()` … with literal arguments, or a template that is such a
   function with a substituted alpha (`` `rgba(1,2,3,${a})` ``) — is a finding (rule 3), as is a color
   inside CSS text in a string (a markup string's `style` and SVG paint attributes, a declaration list,
   a gradient or `drop-shadow()` value). A color name alone in a string counts only where the canvas
   API paints it (`fillStyle`, `strokeStyle`, `shadowColor`, `addColorStop`); black and white stay in
   `shadowColor`. Strings that are data are skipped by position: object keys, comparisons, `case`,
   module specifiers and the arguments of selector and lookup calls (`querySelector`, `closest`,
   `matches`, `includes` …), so `'#add'` and `'Teal'` are no colors. JSON data blocks are not scripts.
   `0xRRGGBB` numbers and GLSL `vec3(r, g, b)` literals are never findings (a number can be anything).
   The stager rewrites a mapped whole-string color to a call of the page's one **resolver**,
   `__mokunColor("var(--accent)")` (it also takes `color-mix(…)` and relative `oklch(from …)`
   expressions and returns an `rgb()` / `rgba()` string; `.number(expr)` returns `0xRRGGBB`,
   `.vec3(expr)` a GLSL `vec3(…)` in sRGB), and a color inside CSS text to the expression itself.
   The resolver block (`scripts/design-pack-color-resolver.mjs`) is added once, before the first
   script, as viewer chrome (`data-mokun-chrome`, which a source may not carry); it reads the color
   through a probe element, so it sees the design system's stylesheet, `[data-theme]` and the user's
   edits block, and its results are cached until the root, the head or the color scheme changes. An
   authored example calls `__mokunColor(...)` itself and the stager adds the block. Out of scope: colors
   computed from data (`hsl(${h} …)`), colors inside JSON specs and vendored libraries (the
   design-animation film engine reads the page's roles itself: `clip/lib/palette.js` re-anchors each grammar's designed look on
   `--bg --fg --accent` and the status roles, a spec colour replaces one slot), font families named in script, and
   output types that cannot link a stylesheet (`html_email`).

8. **The rewrite leaves valid CSS.** No mapping function (`on(`, `system(`, `fade(`) remains in a staged
   value, parentheses balance, and a switch token (`--sw-xxxxxxxx`, below) is declared in the rule or style
   attribute that reads it (or at the root). A value the browser would drop silently is a finding.

9. **Every read has a value without a system.** A role or template token the staged CSS reads as
   `var(--x)` with no fallback needs a declaration: a role in a rule of the page (the defaults layer
   included) or in the rule that reads it, a private token in any rule, style attribute, `@property`
   rule or script string of the page. `color-mix(in oklab, var(--success), …)` with no `--success`
   default computes to black in the plain page. Switch tokens and the marker are guaranteed-invalid by
   design, Tailwind's `--tw-*` variables are set by the utility that uses them, and the page background
   default spells its fallbacks (`var(--bg, initial)`).

The page is what renders, so its **local linked stylesheets** are part of it: a
`<link rel="stylesheet" href="assets/styles.css">` with a relative path inside the template folder
is checked like a `<style>` block and bound with the page by the same `roles.json` (document order;
the file is staged rewritten, the defaults go into the first style source of the page).

**Ink on a role-colored ground.** `roles.json` maps one literal to one role, but the same ink sits on
paper and on a card painted with `accent`, `warn`, `success` or `danger`, and only the ground's
on-role (`--accent-on`, `--success-on`, `--warn-on`, `--danger-on`) is readable on it in every
system. The stager says so in two ways:

- **Structural default** (no key needed). In a rule that paints its background with a ground role
  (`accent`, `accent-hover`, `accent-active`, `success`, `warn`, `danger` — a literal mapped to the
  role, or a template token holding one) and its `color` with a literal or a token that holds one, the
  text becomes `var(--<ground>-on)` (`accent-*` → `--accent-on`). The on-role's default in the layer
  is the literal the text had, so the page without a system is unchanged. Two rules putting different
  inks on one on-role fail staging (the default is ambiguous): give the ink of all but one a context.
  An expression ground (a tint, a hue shift of the accent) is not a ground role: its lightness is the
  template's, so use a context with `on()`.
- **`contexts`**: `{ "<selector>": { "<from>": "<role or expression>" } }`. The selector is the
  rule's selector list as written in the page; whitespace around commas and combinators does not
  matter (`.a>.b ,.c` is `.a > .b, .c`), brackets and strings stay verbatim. Inside every rule with
  exactly that selector, these mappings win over `colors` and the structural default.
  `<from>` is a color literal (`"#1b1b1b"`, `"#1b1b1b@40%"`), a template token read in that rule
  (`"var(--ink)"`: each `var(--ink)` in the rule's declarations), or a template token or property the
  rule declares (`"--ink"`, `"color"`: `--ink: <value>` / `color: <value>` is added to the rule, so the
  descendants that read the token or inherit the color follow; a role name is refused). The value is a
  role, an expression over roles, or `on(<expression>)`: black or white, whichever has more contrast on that expression (`on(var(--warn))` is what
  `--warn-on` derives; `on(color-mix(in oklab, var(--accent), var(--bg) 20%))` picks the ink of a
  tint). A value that is an on-role takes the literal the token held as its default (a token holding
  no literal: the contrast pick of the ground). A selector or key no rule uses fails staging, so a
  context cannot outlive its rule.

  The selector is also matched against the page's markup, and a context applies to the `style=""`
  and SVG presentation attributes (`fill`, `stroke`, `stop-color` …) of every element it selects:
  its literals and `var(--token)` reads are mapped there as in a rule (an attribute declares no
  token, so `--token` / property keys add nothing). A selector is a full complex selector: type,
  class, id, attribute tests (`=`, `~=`, `|=`, `^=`, `$=`, `*=`), the combinators descendant, `>`,
  `+`, `~`, and `:first-child`, `:last-child`, `:only-child`, the `-of-type` forms and
  `:nth-child()` / `:nth-of-type()` (`odd`, `even`, `an+b`). `.pill[style*="color:var(--pink)"]`
  picks the elements by what their style attribute says, `.row > .pill:nth-child(odd)` by place.
  The selector is matched against the source markup, not the staged text: an attribute test reads
  the `style=""` as the example wrote it.
  When several keys select one element, the first key (in file order) that maps a token or literal
  wins for it. A key counts as used when a rule has its selector or an element with style
  attributes matches it, and every mapping in it must find its literal or token in one of them.
  A `var(--token)` key matches the reads the page's **source** has, role names included: `"var(--warn)"` works in a
  template that reads `var(--warn)` itself, and is refused ("not read") where the source paints with a literal or a
  private token that the stager turns into `--warn`. Key what the source says there: the literal (`"#ee7a2e"`) or the
  template token (`"var(--orange)"`).

  `"style:<property>"` addresses the style attributes of the elements a key selects instead of a
  rule: it replaces the property's declaration in the attribute, or adds one (`"style:opacity":
"system(1, .6)"` over `style="opacity:.6"`, with `"style:color": "fade(fg, 60%, opacity)"` beside it).
  A number such as `opacity` is only replaced, and has to be what the key reads without a system
  (staging fails otherwise: the plain page must not change); an element without one keeps what its rules
  give it. A plain property key (`"color"`) belongs to rules, and a key nothing takes (no rule has the
  selector, no selected element has a style attribute) fails staging. An SVG presentation attribute
  (`fill`, `stroke` …) whose mapping needs a switch token (`system()`, `fade()`) moves into the
  element's `style` attribute as the property of the same name, the only place that can declare the
  token; staging fails when a rule of the page also sets that property on the element (the style
  attribute would beat it).

```json
"contexts": {
  ".s-princ .card.c3": { "--ink": "warn-on", "color": "warn-on" },
  ".s-process .node.n2": { "var(--ink)": "fg" },
  ".pill.b": { "#1b1b1b": "accent-on" },
  ".row .pill[style*=\"background:var(--ink)\"]": { "var(--paper)": "accent-on" },
  ".tint": { "#1b1b1b": "on(color-mix(in oklab, var(--accent), var(--bg) 20%))" }
}
```

**The system switch.** A fade (ink at an alpha, an element's `opacity`) cannot be AA in a system whose ink and
ground are near 4.5:1 already, and `colors` can only map colors. The switch lets one template be exact without a
system and AA-safe with one: every system declares `--design-system:;` (see "The system marker"), the page declares
it `initial`, and a mapping value may say what the page reads in each case. Value functions work wherever a mapping
value does (`colors`, `contexts` for rules and style attributes, token and property keys), nest anywhere inside an
expression and expand innermost first:

- `system(<with a system>, <without>)`: the first value with a system linked, the second without. Both are roles
  or expressions (`system(muted, fg)`); for the properties in `NUMERIC_PROPERTIES` (`opacity`) both are numbers
  (`"opacity": "system(1, .6)"`). The stager writes `--sw-<hash>: var(--design-system) <with>` beside the rule (or
  into the style attribute) that reads it, so it resolves against that element's roles, section themes included, and
  reads `var(--sw-<hash>, <without>)`; one token per distinct pair. A root rule's tokens go into the defaults layer.
- `fade(<role or expression>, <alpha>)`: without a system exactly the alpha fade the key had
  (`color(from <ink> srgb r g b / calc(alpha * <alpha>))`); with a system the ink's AA-safe tier. The ink `fg` steps
  down one tier of the system: `fg-2` when the fade keeps at least 70 % (halfway between where `fg-2` and `muted`
  sit between `bg` and `fg` in the 72 pack systems: 79 % and 61 %), else `muted`; `fg-2` and `meta` become `muted`
  (`--meta` only reaches the large-text bar); any other ink (an on-role, `bg` on an `fg` ground, an expression)
  stays itself, opaque: a system has no secondary tier for it, and opaque is the only color that is AA wherever
  the ink is. `fade(<role>, …)` also gives the role the literal as its default, like a plain mapping.
  `fade(<ink>, <alpha>, opacity)` is the color half of an element-opacity fade: the ink itself without a system, the
  tier with one; pair it with `"opacity": "system(1, <original>)"` in the same context.
- `on(<expression>)`: as before (black or white, whichever has more contrast), now also nested.

```json
"colors": { "#f0e8d2@58%": "fade(bg, 58%)", "#ffffff@70%": "fade(accent-on, 70%)" },
"contexts": { ".pagenum": { "color": "fade(fg, 60%, opacity)", "opacity": "system(1, .6)" } }
```

Not available: script colors (`__mokunColor` reads a probe element that has no token); they fail staging with a
message. An SVG presentation attribute moves into the `style` attribute (see `contexts`). The marker is also what the link default reads: a page with a link gets `a:link`,
`a:visited`, `a:active` rules in the defaults layer (`scripts/design-pack-page-links.mjs`): the browser's own
`LinkText` / `VisitedText` / `ActiveText` without a system (the page looks as before), the surrounding text color
with one (`currentcolor`, AA wherever the text is; the browser's underline stays). Any rule of the page wins.

**Page background.** A page that paints no background on `<html>`, `<body>` or a rule only they match
(`scripts/design-pack-page-background.mjs`, every example but HTML e-mail) shows the browser's canvas,
which is white in every system. The stager adds `html { background: var(--bg); color: var(--fg) }` in
`@layer defaults`, behind the system switch: any rule of the page wins, and without a system nothing
computes differently (the page's own `--bg` / `--fg` defaults never reach `html`). A page that wants
another canvas without a system paints `html` or `body` itself.

**Systems read well.** A pack system's text roles reach WCAG AA on the grounds they are drawn on, in
every theme block (`repairSystemContrast`, `packages/runtime/src/utils/design-system-contrast.ts`, run
over each staged `tokens.css`, upstream and authored; the stager logs one `contrast:` line per changed
system and the file says so in its first comment): `--fg`, `--fg-2`, `--muted` 4.5:1 on `--bg`,
`--surface`, `--surface-warm`; `--meta`, the faint caption tier, 3:1 (the large-text bar) on `--bg` and
`--surface`; `--accent-on` 4.5:1 on `--accent`, `--accent-hover`, `--accent-active`. Only a role that fails
moves, only in OKLCH lightness and by the least that reaches the bar on all its grounds (hue and chroma
kept, chroma reduced only to stay in sRGB); a failing `--accent-on` becomes black or white, whichever
reads better, and stays when neither improves it (the accent itself is a ground and is not touched).
Grounds, accents, status colors and borders are never changed; a theme block is judged with the roles it
inherits from `:root` and declares a role it needs. A system the user imports is not repaired — it is
their brand — and `repairSystemContrast(css).repairs` lists what falls short.

**The system marker.** Every design system stylesheet that defines roles declares `--design-system:;` (an empty
value) in its first top-level `:root` rule (`withSystemMarker`, `packages/runtime/src/design/design-system-marker.ts`):
the stager adds it to each pack system, and `writeDesignSystem` (and both token writers) to every system the user
brings. A page that declares the same property as `initial` (guaranteed-invalid) in its defaults layer can tell the two
cases apart in plain CSS: `--ink: var(--design-system) var(--muted)` is valid only with a system, and
`color: var(--ink, #999)` then reads the system's value, or `#999` without one. The cascade is the same in
Chromium and WebKit.

The canonical sentence for a template's `GUIDE.md` (quote it exactly):

> Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**`roles.json`** beside a template's `GUIDE.md` makes an upstream example conform without editing
its bytes (an authored example is edited directly and needs none):

```json
{
  "colors": {
    "#f4efe6": "bg",
    "#1b1b1b": "fg",
    "#e8dfcf": "color-mix(in oklab, var(--bg), var(--fg) 8%)"
  },
  "fonts": { "Playfair Display": "display", "Inter": "body" },
  "displaySelectors": [".hero h1", ".logo"]
}
```

A color key is any literal (hex, `rgb()`, `hsl()`, a name — `#FFF`, `white` and `rgb(255 255 255)` are
one key; an alpha variant of a mapped color becomes `color(from <role> srgb r g b / calc(alpha * N))`, which keeps the channels at alpha 0 where `color-mix(… transparent)` is transparent black and darkens a canvas or SVG gradient toward it; for any other alpha it computes to the same color).
A variant that needs its own value is keyed by a literal with that alpha (`rgba(74,246,38,0)`,
`#4af62600`) or by `<color>@<alpha>` (`#4af626@0`, `#4af626@40%`). A key in the form `0xc96442` maps that number literal of a script (the value then becomes `__mokunColor.number(…)`), and `vec3(0.39, 0.996, 0.075)` a GLSL constant in a template literal (`${__mokunColor.vec3(…)}`); a value there is a role or expression like any other. A color whose alpha reads a
custom property (a Tailwind port's `rgb(r g b / var(--tw-bg-opacity, 1))`) is keyed by its base
color; the alpha stays a variable: `color(from <role> srgb r g b / calc(alpha * var(--tw-bg-opacity, 1)))`. A value is a role name or an expression over `var(--<role>)` and the template-private
tokens the page declares (`on(var(--card-bg))`: a name declared nowhere fails staging); `var(--success)` gives
`success` the literal as its default like the bare name does. A key with an alpha
needs an expression. A font key is a family name (a generic such as `ui-monospace` too), its value
`display | body | mono` or a private token name (`"Caveat Brush": "--font-script"`: the stack
becomes `var(--font-script)`, declared in the layer, never overridden by a system; a schema name is
refused); the whole stack of the declaration becomes `var(--font-<role>)`. A role's
default is the stack that styles the page: the family most rules use (a `html` / `body` rule wins a tie,
then the first seen); the Tailwind port's reset block (`data-tailwind-port`) supplies a default only
when no other rule uses the role, so map its sans stack to `body` and its mono stack to `mono`. A font
role the root declares as a bare alias (`--font-display: var(--font-sans)`) keeps it unless more rules
paint with a family mapped to the role than read the role, then that stack becomes its default. `displaySelectors` (optional) lists selectors — headings, the
logo — that use the display font where the example has one family for everything: their
`font-family` becomes `var(--font-display)`, which defaults to the body font (the page looks the same
until a system defines a display font). The stager rewrites the staged page after the deck and
Tailwind rewrites: literals → roles, root custom properties → `@layer defaults`, the defaults the
literals stand for (a literal mapped to a role _name_ is that role's default) added per block, section
themes → snapshots (a literal outside the root rules reads a role that some section re-declares through its `--root-<role>` snapshot: it means the page's color, not the section's). Two different literals mapped to one role in one block fail staging (map the
second to an expression); a page without a `:root` default for a role that two literals claim fails
too. The staged page without a system must look like the original.

Staging throws on any contract finding, for every template (HTML e-mail, which cannot link a
stylesheet, excepted). Helpers: `node scripts/design-pack-template-roles.mjs propose
<stageDir> <skill>/<id>` lists the literals and families of a staged example with counts and
places, and `… check <stageDir> [<skill>/<id>]` prints the findings (`<rule>: <where> <what>`).
`node scripts/design-pack-contrast-audit.mjs <stageDir> [--out report.json] [--summary summary.md] [--systems a,b]
[--templates skill/id,…] [--slides <cap>]` (needs `npx tsc -b`) renders every example plain and with sampled
systems linked (dark variants too, a deck on every slide unless `--slides` caps it; `vendor/…` scripts resolve from the
skill the way a design chat copies them, `design-page-vendor.ts`; text a film paints on a canvas is not DOM text and is
not measured), runs the render check's contrast script
(`LOW_CONTRAST_DETAIL_SCRIPT`) and lists the failures a system introduces, classified by the pack roles of the
failing foreground / background pair; pairs the system's own roles fail are kept apart from template mappings.

Pin options the stager applies to upstream examples: `deck` (rebuild on the deck stage, `keep` its
chart scripts), `port` (Tailwind utilities), `example` (stage another upstream file as
`example.html`).

Pin sections for files that are not guidance text (both listed in `fileDigests` and verified like
every upstream file; a missing upstream file or digest fails staging):

- `libraries` — `{ source, path, files, skills }`: a vendored page library (Anime.js
  `anime.umd.min.js`). Staged byte for byte to `skills/<skill>/references/vendor/<file>` of the
  listed skills only, with the source's license text beside it (`<source>-LICENSE.md`); a page copies
  it with `read_skill_file … to=artifacts/<name>/vendor/…`. NOTICE.md lists it under _Bundled libraries_.
- `fonts` — `{ source, path, files, skills }`: the `.woff` files plus `index.json`, `LICENSES.md` and
  `OFL.txt` of huashu-motion. Staged to `fonts/` and
  to `skills/<skill>/fonts/` of the listed skills. SIL OFL 1.1 with Reserved Font Names: the files are
  never subset, renamed or rewritten, and NOTICE.md carries a _Fonts_ section pointing at `LICENSES.md`.
  The stager also writes `skills/<skill>/fonts/README.md` from `index.json` (`scripts/design-pack-fonts-readme.mjs`): the family
  list, the copy line and an `@font-face` rule, so one `read_skill_file path=fonts/README.md` names every shipped font.
- Libraries, fonts and license texts are verbatim (`isVerbatim`): no markdown sanitising, and the
  host-directive scan skips them (a minified bundle or a license text is not guidance).
- A source may carry `used` — the line NOTICE.md prints for it instead of the template / system / craft text.

Design systems come from two places. Open Design's neutral style systems ship as `DESIGN.md` +
`tokens.css` (comments removed). Systems named after a company's product are not vendored: their
look is that company's trade dress. Real open-source design systems (Carbon, Material 3, USWDS, ...)
are authored in `design-systems/<id>/` from the project's public tokens at a pinned revision —
`DESIGN.md`, `tokens.css`, the project's verbatim `LICENSE` and `source.json` (name, license,
repo, revision, copyright); the stager stages them, lists them in the catalog and in `NOTICE.md`.
Only permissive licenses (MIT, Apache-2.0, CC0) whose terms clearly cover the values qualify; no
logos, brand fonts or other brand assets.

Shared and parts are rewritten for Mokun from huashu-design (MIT), Open Design (Apache-2.0) and
Anthropic's theme-factory, frontend-design, canvas-design and algorithmic-art (Apache-2.0; the
license text ships as `licenses/apache-2.0-LICENSE`); see the pack's `NOTICE.md`.

Model-facing rules apply: name only tools the design surface offers
(`agent/chat-wire-vocabulary.inventory.test.ts`), no per-language word lists, no directives of other
hosts — staging fails when one reaches a staged file (`hostDirectiveFindings`).
