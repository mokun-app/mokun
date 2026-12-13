/**
 * What the hand-written page families (dashboard, tracker, planner) share: one
 * rulebook plus a compact reference shell, appended to each family's own block
 * in `artifact-craft-page-doctrine.ts`. The shell's colors are rendered from the
 * app palette at module load, so a palette edit reaches it without a second copy.
 */

import { appPaletteTokens } from "../utils/app-palette-css.js";

const LIGHT = appPaletteTokens("light");
const DARK = appPaletteTokens("dark");

/** Tokens, theme control, tolerant state helper, responsive nav and one bar chart. */
export const PAGE_REFERENCE_SHELL = `<!doctype html>
<html lang="LANG-OF-THE-PAGE">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Domain-specific title</title>
<style>
:root{${LIGHT};--nav-w:220px;--nav-h:56px;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${DARK};color-scheme:dark}}
:root[data-theme=dark]{${DARK};color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:1100px;margin:0 auto;padding:16px 16px calc(var(--nav-h) + env(safe-area-inset-bottom) + 24px)}
.card{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:16px}
.muted{color:var(--ink-muted)}
button,input,select{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.nav{position:fixed;inset:auto 0 0 0;display:flex;background:var(--panel);border-top:1px solid var(--border);padding-bottom:env(safe-area-inset-bottom)}
.nav button{flex:1;min-height:var(--nav-h);border:0;background:none}
.nav [aria-current=page]{color:var(--accent);font-weight:600}
@media (min-width:900px){
.nav{inset:0 auto 0 0;width:var(--nav-w);flex-direction:column;justify-content:flex-start;border:0;border-right:1px solid var(--border);padding:16px 0}
.nav button{flex:none;text-align:left;padding:0 20px;min-height:44px}
main{margin-left:var(--nav-w);padding-bottom:32px}}
.bars{display:flex;align-items:flex-end;justify-content:flex-start;gap:8px;height:160px}
.bar{flex:0 1 40px;min-width:8px;background:var(--accent-fill);border-radius:6px 6px 0 0}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style>
</head>
<body>
<nav class="nav" aria-label="Sections"><button data-view="today" aria-current="page">Today</button><button data-view="history">History</button><button id="theme" aria-label="Theme"></button></nav>
<main><section id="today" class="card"><div id="chart" class="bars" role="img" aria-label="Last entries"></div></section></main>
<script>
var KEY = "STATE-KEY-FROM-THE-TOOL-RESULT", VERSION = 2, LANG = document.documentElement.lang;
var nf = new Intl.NumberFormat(LANG, { maximumFractionDigits: 1 });
var df = new Intl.DateTimeFormat(LANG, { day: "numeric", month: "short" });
function fresh() { return { v: VERSION, theme: "system", entries: [] }; }
function migrate(s) { /* map every older shape here; keep unknown fields */ var o = Object.assign(fresh(), s); o.v = VERSION; if (!Array.isArray(o.entries)) o.entries = []; return o; }
function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); return s && typeof s === "object" ? migrate(s) : fresh(); } catch (e) { return fresh(); } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
var state = load();
var THEMES = ["system", "light", "dark"];
function applyTheme() {
  var root = document.documentElement;
  if (state.theme === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", state.theme);
  document.getElementById("theme").textContent = state.theme;
}
document.getElementById("theme").onclick = function () { state.theme = THEMES[(THEMES.indexOf(state.theme) + 1) % 3]; applyTheme(); save(); };
document.querySelector(".nav").onclick = function (e) {
  var b = e.target.closest("[data-view]"); if (!b) return;
  document.querySelectorAll("[data-view]").forEach(function (x) { if (x === b) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
};
function renderChart() {
  var el = document.getElementById("chart"), rows = state.entries.slice(-14);
  if (!rows.length) { el.textContent = "Empty-state copy in the page language: how to add the first entry."; return; }
  var max = Math.max.apply(null, rows.map(function (r) { return r.value; })) || 1;
  el.innerHTML = rows.map(function (r) {
    return '<div class="bar" style="height:' + Math.round((r.value / max) * 100) + '%" title="' + df.format(new Date(r.at)) + ": " + nf.format(r.value) + '"></div>';
  }).join("");
}
applyTheme(); renderChart();
</script>
</body>
</html>`;

export const PAGE_SHARED_DOCTRINE = `## Shared rules (all hand-written pages)
You write the whole page; nothing is generated for you. Read these before the first line.

### Write it
- One self-contained HTML file: inline CSS and JS, one \`<script>\`. Long page: create it small, then append in sections, each append a complete block.
- Data you already have goes into the page as real rows and figures. A table that lives in a workbook or CSV is read first, then written in; never invented sample data, never "Item 1".
- Large data (hundreds of rows or more): the page's \`connect-src\` is \`none\`, so \`fetch\` and XHR to the page's own folder fail. Inline it as \`<script type="application/json" id="data">\` and \`JSON.parse\` it, or write it as a sibling \`data.js\` (\`window.DATA = [...]\`) and load it with a relative \`<script src="data.js">\`. Aggregate before inlining when the page only shows aggregates.
- Libraries: chat pages allow scripts and styles only from cdn.jsdelivr.net, cdnjs.cloudflare.com, unpkg.com, esm.sh and Google Fonts; images only from the page itself or \`data:\`. Charts default to inline SVG/CSS (see the shell); name an exact library version if you take one from those hosts, and keep the page readable if it fails to load.
- Icons: inline SVG or text labels. No emoji as icons. A Phosphor stylesheet is optional, never required.
- Copy: real, specific, in the language of the user's request; set \`<html lang>\` to it. No placeholder text, no dead controls: every button, tab, chip and sort header does what it says.

### Tokens and theme
- All colors are CSS custom properties on \`:root\`, light plus dark. The shell below carries the Mokun app palette; keep its token names and use \`--accent\` for text and lines, \`--accent-fill\` with \`--on-accent\` for filled buttons.
- Dark mode is styled, not inverted: dark tokens under \`prefers-color-scheme\` and under \`[data-theme=dark]\`.
- A theme control cycles system, light, dark, persists the choice and follows \`prefers-color-scheme\` while it is "system".
- No accent-colored side stripes on cards: shift the background and use a hairline border.

### State
- Everything the user edits (entries, checks, settings, theme) lives in one object under one localStorage key. Use the key the artifact tool result names as the preferred state key (it is derived from the file path); do not invent another.
- Load tolerantly: wrap the read in try/catch, accept missing or older fields, fall back to defaults. Keep a version number inside the stored object; when the shape changes, bump it and map the old shape in \`migrate()\` so saved data survives. Save after every change, guarded by try/catch.
- Realistic defaults make the first open feel alive, but never invent the user's own data.
- Every visual that shows logged or edited data has the input that produces it on the same page; a chart without a way to add its numbers is decoration.

### Layout
- Mobile first at 390px, then a desktop layout from about 900px. No horizontal scroll at any width: grids use \`repeat(auto-fit,minmax(...,1fr))\`, tables sit in an \`overflow-x:auto\` wrapper, long words wrap.
- A fixed bottom nav needs bottom padding on the content (nav height plus \`env(safe-area-inset-bottom)\` plus a gap) so the last card is never covered; at the desktop breakpoint it becomes a sidebar. Use \`viewport-fit=cover\` with the safe-area insets.
- An input row with a unit and a button: the input flexes (\`flex:1;min-width:0\`), the unit goes into the hint or label text, the button keeps its size. Check it at 390px.
- A sheet or dialog: use \`role="dialog"\` with \`aria-modal\`, focus the panel itself (\`tabindex="-1"\`, \`outline:none\` on the panel), close on Escape and backdrop, return focus to the opener. Do not focus the close button on open.
- Touch targets at least 44px. Visible \`:focus-visible\` outline on every control. Form fields have a \`<label>\`; icon-only buttons have \`aria-label\`.
- Wrap transitions and animation in \`prefers-reduced-motion\`.

### Numbers, dates, charts
- Format with the page language: \`new Intl.NumberFormat(lang)\` / \`toLocaleString(lang)\` for decimals, grouping, percent and currency; \`Intl.DateTimeFormat(lang)\` for dates and weekdays. Never hand-build "1.5" or "03/04".
- Units sit next to the number (header or suffix), numbers right-aligned in tables with tabular figures.
- One bar of a bar chart must not become a full-width block: cap bar width, align from the start, size heights from the max of the visible values. Zero entries show an empty state that tells how to add the first one. One entry shows a single bar plus the value.
- Every chart has a text equivalent (\`role="img"\` with \`aria-label\`, or the value printed on or beside the mark) and no mark without a value.
- Chart color: one hue for one series; status colors (\`--success\`, \`--warning\`, \`--danger\`) only for status.

### Verify before you say done
- The page check is \`workspace_browser_verify\`; it takes a viewport size and evaluate assertions.
- After writing, run the page check on a phone viewport (390px wide) and on a desktop viewport (1280px wide), with evaluate assertions: \`document.documentElement.scrollWidth <= innerWidth\` (no horizontal overflow); the nav is visible; the main log or edit action runs, then the new value is in the DOM and in \`localStorage\` under the state key; the theme control changes \`data-theme\`.
- A full-page screenshot shows a fixed bar in the middle of the page; judge the bottom padding from a viewport screenshot scrolled to the end, not from that.
- Fix what the check reports and re-run it. The tool result's quality report (viewport, theme, dark mode, persistence, state key, responsive CSS, accessibility, reduced motion, icons, placeholders) must have no warnings left that apply.

### Reference shell
A starting skeleton, not a template to paste: rename, restructure and extend it for the domain. Replace the placeholder words, the state key and the language.
\`\`\`html
${PAGE_REFERENCE_SHELL}
\`\`\``;
