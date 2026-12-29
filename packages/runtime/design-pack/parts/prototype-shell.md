# Prototype shell — a clickable app inside one phone frame

A prototype is **one working app in one iPhone frame**: the user taps tabs, pushes a detail,
fills a form, swipes a carousel, opens a sheet. Several static frames side by side are only for an
overview board the user asks for. Use the multi-screen runtime when the brief asks for flows,
navigation or a prototype; a brief for one screen gets that screen in the frame — the shell's
frame and styles stay, but no extra screens, tabs, pushes or sheets the brief did not name.

`references/prototype-shell.html` is the starter: the iPhone frame from `device-frames.html`, a
small runtime (`window.Proto`) and a three-tab demo app. **Copy it** (`read_skill_file` with `path`
`references/prototype-shell.html` and `to` `artifacts/<name>/<name>.html`), then replace the demo
screens and the script at the bottom. Never retype or edit the two blocks marked
`data-mokun-shell` (the stylesheet in `<head>` and the runtime before your script): read the API
here, not in the 40 KB of source. One file, no library, no network except the icon stylesheet.

You replace five places of the copy and read nothing else of it: the `<title>`, the
`mokun-tweaks` block, the `<style>` that starts with "Starter defaults", the sections and layers
between `<div class="df-screen ps-app">` and `<div class="ps-toast"` (each demo part starts with a
`<!-- Tab root … -->`, `<!-- Pushed screen … -->` or `<!-- Layers … -->` comment), and the last
`<script>`. One search for those comments, `Starter defaults` and `const esc = Proto.esc` gives
their lines. Replace a demo part per call, the styles and the first screen first.

Ready-made parts, styled from the page's tokens — use them or your own classes beside them:

- layout: `ps-nav` (`ps-back`, `ps-icon-btn`), `ps-body`, `ps-bleed`, `ps-tabbar` / `ps-tab`,
  `ps-sheet` with `ps-grab` and `ps-scrim`;
- content: `ps-list` / `ps-row` (`ps-grow`, `ps-chev`), `ps-chip`, `ps-badge`, `ps-empty`,
  `ps-banner`, `ps-skeleton`, `ps-spinner`;
- controls: `ps-btn` (`ps-ghost`, `ps-danger`, `ps-text`), `ps-switch`, `ps-field`, `ps-label`,
  `ps-input`, `ps-input-wrap`, `ps-help`, `ps-error`, `ps-reveal`;
- spacing variables: `--ps-gutter` (20px), `--ps-top`, `--ps-bottom`, `--ps-tabbar`, `--ps-r`.

## The frame and the screens

```html
<main class="ps-stage">
  <div class="ps-fit">
    <div class="df-iphone">
      <div class="df-status">…</div>
      <div class="df-island"></div>
      <div class="df-screen ps-app">
        <!-- every screen, the tab bar, layers and the toast live here -->
        <section class="ps-screen" data-screen="home" data-tab="home">…</section>
        <section class="ps-screen" data-screen="detail">…</section>
        <!-- no data-tab: pushed -->
        <nav class="ps-tabbar">…</nav>
        <div class="ps-layer" data-layer="filters" data-kind="sheet">…</div>
        <div class="ps-toast" role="status"></div>
      </div>
      <div class="df-home"></div>
    </div>
  </div>
</main>
```

- The status bar, island and home indicator come from the frame; never draw them. Screens start
  below it: a screen is `.ps-nav` (back button, title, one action — 98 px tall, already clear of the
  status bar) plus `.ps-body` (scrolls), or a full-bleed `.ps-body.ps-bleed` for a screen that has
  its own header. The tab bar and the home indicator are accounted for in `.ps-body`'s padding.
- The status bar turns light or dark by itself from the current screen's background.
- A **tab root** carries `data-tab="<id>"` and matches one `.ps-tab[data-tab-btn="<id>"]`. A screen
  without `data-tab` is pushed on the current tab's stack; the tab bar stays unless the screen
  says `data-tabbar="off"` (a full-screen mode, a splash before the tabs). An app with no tab bar (onboarding, a flow) has only screens; `Proto.start({ initial })` names the first.
- Backgrounds are opaque and come from the page's tokens (`--bg --surface --fg --muted --border
--accent --accent-on --danger --success --radius --font-body`). Re-skin the app by changing the
  tokens and the screens' own classes, not the shell.

## Actions in markup (no script needed)

| Attribute                                         | Does                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| `data-go="screen"` (+ `data-id="3"` …)            | push; the other `data-*` become the screen's params                      |
| `data-back`                                       | pop (also: Escape, Alt+←, edge swipe, closes a layer first)              |
| `data-tab-btn="tab"`                              | switch tab; tapping the active tab pops to its root                      |
| `data-reset="screen"`                             | replace the whole stack with a cross-fade (finish onboarding → the app)  |
| `data-open="layer"` / `data-close`                | bottom sheet (`data-kind="sheet"`) or modal (`"modal"`)                  |
| `data-set="path=value"`, `data-toggle="path"`     | write the store                                                          |
| `data-do="name"` (+ `data-arg`)                   | run `Proto.action("name", ({ el, arg, state }) => …)`                    |
| `data-pager-next="id"` / `-prev` / `-goto="id:2"` | drive a pager                                                            |
| `data-leads-to="a b"`                             | declares where a `data-do` control navigates from script (for the audit) |

Bindings re-run on every store change: `data-bind="path"` (text, `data-fmt` names a
`Proto.format`), `data-show="path"` / `"!path"` / `"path=value"` (hidden attribute),
`data-class="cls:path; other:!path"`, `data-attr="aria-pressed:path; disabled:!ok"`, `data-style="--pct:progress.pct"` (a custom property or style property from the store), and `data-model="path"` on
an input, checkbox, radio or range (two-way). `Proto.derive("cart.total", s => …)` keeps a computed
value in the store. `Proto.view(el, s => htmlString)` re-renders a list or any region from the state
(escape text with `Proto.esc`); event attributes inside it keep working.

## Script API

```js
Proto.set("path", v) / get / update("path", fn) / state()      // the store; set returns Proto
Proto.go("detail", {id}) / back() / tab("search") / reset("home") / visit("any-screen")
Proto.screen("detail", { enter(params, el) {…}, leave(el) {…} })  // fill a pushed screen from params
Proto.on("enter:detail" | "tab" | "pager" | "pager-end" | "submitted:form", fn)
Proto.open("sheet") / close() / closeAll() / toast("Saved", { action: { label: "Undo", run } })
Proto.guard("edit", () => !dirty)   // returning false keeps the screen on back
Proto.action(name, fn), Proto.format(name, fn), Proto.wait(ms), Proto.esc(s)
Proto.start({ initial: "home", state: {…} })                    // last line of your script
```

`route.id`, `route.tab`, `route.depth`, `route.params` are in the store, so a title can bind to
them. A screen element exists once: pushing a screen that is already on the stack pops back to it.

## Pagers — swipe carousels, dots, story progress

`<div class="ps-pager" data-pager="intro"><div class="ps-track"><section>…</section>…</div></div>`
swipes with a drag (rubber band at the ends, velocity snap, ←/→ keys, `touch-action: pan-y`).
`<div class="ps-dots" data-dots-for="intro">` and `<div class="ps-segments" data-segments-for="intro">`
are filled in for you. The store gets `pager.intro.{index,n,count,first,last}`: bind the button
(`data-show="pager.intro.last"`) so the last slide shows the final call to action.
`Proto.pager("intro")` gives `go(i)`, `next()`, `prev()` and `refresh()` (call it after you changed the slides from script). `data-mode="fade"` stacks the slides and cross-fades them; `data-autoplay="5000"` on a fade pager
with segments advances when the segment's fill animation ends (it pauses while pressed, and never
runs under reduced motion). `Proto.on("pager-end", id => …)` fires when "next" is pressed on the
last slide.

## Forms with real states

`<form data-form="profile" novalidate>` with named fields, native rules (`required`, `type="email"`,
`minlength`, `pattern`, `min`, `max`), `data-match="otherField"`, `data-rule="name"`
(`Proto.rule("name", (value, values) => "message" or "")`) and your own messages
(`data-msg-required="…"`, `data-msg-email`, … in the user's language). Each field has
`<p class="ps-error" data-error-for="field"></p>`; the wrapper `.ps-field` gets
`data-state="invalid|valid"`. Validation runs on blur, then on every input; submit validates all,
focuses the first invalid field, and otherwise runs `Proto.submit("profile", async values => {…})`
(throw `Error(message)`, or set `err.fields = { email: "…" }` for a server-side field error). The
form carries `data-state="idle|invalid|submitting|success|error"` and `data-dirty`; the store has
`forms.profile.{state,dirty}`. A submit button with `data-needs-dirty` stays off until something
changed; `[data-form-error]` is the banner for a failed submit; `data-reveal="password"` on a button
toggles that field's visibility. `Proto.failNext("profile", "message")` makes the next submit fail
(to see the error state), `Proto.form("profile").set({…}) / values() / reset() / revert()` (revert = back to the last saved
values, errors cleared — use it behind a "discard changes?" dialog, with `Proto.guard("screen", () =>
!dirty)` stopping Back, the edge swipe and Escape while there are unsaved changes).

## What every screen needs

- A believable state for each: **empty** (title, one line, the action that fills it), **loading**
  (`.ps-skeleton` rows, or `.ps-spinner`, for the 600–900 ms a real fetch takes — drive it with
  `Proto.wait`), **error** (what failed, a retry control that works).
- Every control does something: navigates, changes state, opens a layer or says why it cannot
  (a toast). Nothing is decorative: a heart toggles and persists across screens, a stepper changes
  the total, a filter changes the list. Toggle state lives in the store, not in the DOM only.
- 44 px targets, visible focus, `aria-current` on the active tab (done for you), labels on
  icon-only buttons, text at least 15 px, a transition under 400 ms and none at all under reduced
  motion (the shell does that; do not add `setTimeout` animations).
- No invented facts: counts, prices, ratings and testimonials come from the brief or are labelled
  placeholders.

## Verify by clicking through

After the write: `workspace_browser_verify` with `mode: "inspect"`, then one `evaluate` of
`JSON.stringify(Proto.audit())`. It must report `ok: true` — no `unreachable` screen, no `dead`
control, no `missing` target. Then click what the brief asked for in `click` steps with
`post_click_evaluate` (`Proto.current().id`, `Proto.get("…")`): the controls it names, and for a
multi-screen prototype its paths — tabs, pushes and back, sheets, forms filled wrongly then rightly,
the carousel to its last slide and the final action — not every control of every screen.
Give each path its own verify call and send them all in one message; then fix what they found
together and run the failed ones again. Use `Proto.failNext(form)` once to see the error state. `Proto.visit("screen-id")` jumps straight to
any screen for a screenshot. Check at `device: "phone"` too: the frame scales to fit.
