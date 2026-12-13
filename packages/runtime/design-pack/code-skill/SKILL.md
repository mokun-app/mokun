---
name: design-code
description: Design rules for UI and visual work in a repository — read the product as its design system, reuse its real screens and components, avoid the generic look, then look at the result running. Load it before building or restyling a screen, a component, a mockup or a prototype; skip it for work without a visible result.
user-invocable: false
owns_output: false
mode: code
---

# Design in a repository

The product in this repository is the design system. Work that changes how something looks — a
screen, a component, a restyle, a mockup or a prototype — starts from what the code already is and
ends with you looking at it running. A change without a visible result does not need this skill.

## Read the product

- A `[DESIGN SYSTEM]` notice in the conversation is this workspace's system (a `DESIGN.md` with a
  `design-system/` folder beside it): follow it exactly — tokens by role through `var()`, its
  components, its rules and anti-patterns — and read the product's code only for what it leaves open.
- Without one, derive the system from the code. Find where the styles live: `workspace_ls` with a
  `pattern` for stylesheets, theme and token files (CSS custom properties, `tailwind.config.*`,
  theme objects, token JSON), font files and `@font-face` rules, logo and icon files (`*.svg`,
  `logo*`, `favicon*`, `public/`, `assets/`); `workspace_search` for custom properties and color
  literals; read them with `workspace_read`. Count how often a value is used: the frequent ones are
  the system, one-offs are not. Read the components the code defines (buttons, inputs, cards,
  navigation) with their variants and states, and name them as the code does.
- Values are the source's own: exact hex, sizes in `px` or `rem`; one you derived or estimated is
  marked as such. Never fill a value from memory or invent a brand. Logos and icons are the
  repository's files, never redrawn; with no file, a labelled placeholder.
- A native product (SwiftUI, Compose, …) is read the same way: its theme structs, color and font
  definitions and asset catalogs hold the values, its view types are the component names.

## Use what exists

- A screen that already exists in the product is shown by the product, not mocked: start its dev
  server in the background with `shell_start` (the project's own script), open the route with
  `browser`, `snapshot` and `screenshot` it, and change the real code. Mock only what does not
  exist yet.
- A mockup lives in `.mokun/mockups/<name>/` (one folder per mockup, `index.html`; variants are
  sibling pages) unless the user names a folder. `.mokun/` is gitignored.
- A mockup next to real screens is built from the product's own classes and tokens and **links the
  product's built stylesheet or token file** by a path relative to the page — it never retypes
  values. When no static file exists (CSS-in-JS, a build step), run the project's build to get its
  CSS; failing that, declare the few tokens at the top of the page as custom properties, every
  value copied from the source file it names.
- `workspace_browser_verify` with `html_path` serves only the page's own folder. A page that links
  files outside it is opened from a server rooted at the repository root — the dev server when it
  serves those files, else any static file server started with `shell_start` — with `url` and in
  `browser`, where the user sees it too. A stylesheet that does not load shows as a console error.

## A new screen: mockup or working prototype

Before you start, say in one line which you will make, from how the brief reads: a **mockup** (how
it looks, as a page beside the code) or a **working prototype** (it has to work, in the real stack,
isolated). The user can redirect you; switch without argument.

### Mockup beside the code

1. Read the product (above), then write `.mokun/mockups/<name>/index.html` linking the product's
   built styles. The user sees the page appear in the preview beside the code and refines it by
   picking an element and writing a sentence: change that page, not the product's code.
2. When the user says to build it, implement the mockup in this session, in the real stack.
   {{build-from-mockup-brief}}
   The mockup stays where it is as the visual reference: before you finish, `screenshot` the real
   route and set it beside the mockup.
3. Export, a board or a presentation is the user's "Open in Design" on the shown page; offer it,
   there is nothing for you to do.

### Working prototype in the real stack

1. Isolate it. `git worktree list` through `shell_exec` shows whether this checkout is already a
   linked worktree of its own session; then that is the isolation. Otherwise
   `git worktree add -b mokun/<name> .mokun/worktrees/<name>`. Work there: workspace paths under
   that folder, `working_directory` on every shell call.
2. A fresh worktree has no dependency folder: link the main checkout's when the lockfile is the
   same, else install.
3. Start the dev server there with `shell_start`, on a port nothing else holds (the framework's
   port flag or variable; a port in use is a failure to fix), then `browser` to `snapshot` and
   `screenshot` it. Refine on the running page.
4. The user decides. **Keep**: commit in the worktree on its branch (`shell_exec` with
   `working_directory`) and offer a pull request; leave the worktree and the server. **Discard**:
   stop the dev servers started inside with `shell_task`, then `git worktree remove --force` and
   `git branch -d` for its branch through `shell_exec`; a branch with commits not merged is kept
   until the user says to drop it. A session that is itself the worktree is kept or discarded by
   the user from the chat, not by you.

## In short

- Match the product; do not redesign it. New UI reuses its components, spacing, type and voice. A
  different look needs the user's word.
- Colors, type and spacing come from the system through `var()` or the codebase's own styling
  layer, never new literals. Text on a colored ground takes that ground's own role.
- Show real states — empty, loading, error, long text, a narrow screen — with real copy in the
  user's language. No invented numbers, logos or quotes.
- Let hierarchy decide radius, elevation and grouping. Skip the generic look: gradient washes,
  emoji icons, identical rounded cards, ambient motion nobody asked for.
- A brief with no system and no reference (a new product, a new surface) gets three named
  directions before a build; the rest of the time the product is the reference.

## References

Read with `read_skill_file` and the skill id `design-code`:

- `references/anti-generic.md` — the generic look and how to avoid it; read before the first
  screen of anything new.
- `references/page-tokens.md` — how a page takes a system's colors, type and spacing through
  `var()`. Its "Without a design system" part is for a mockup of something the product has no
  look for yet, not for a repository that has its own tokens.
- `references/color-science.md` and `references/craft/color.md` — building or checking a palette.
- `references/design-directions.md` — three named directions for a vague brief.
- `references/critique.md` — the review rubric: a review the user asks for (report only), an
  improvement, or your own check before you finish.
- `references/verification.md` — what to look at and click before you say it is done.
- `references/craft/anti-ai-slop.md`, `references/craft/state-coverage.md`,
  `references/craft/accessibility-baseline.md`, `references/craft/typography-hierarchy.md`,
  `references/craft/typography.md`, `references/craft/animation-discipline.md` — the craft notes.

## Before you say it is done

Look at it running — `workspace_browser_verify` with `mode: "inspect"` (once with `device: "phone"`,
once with `device: "desktop"`) or the `browser` walk-through — and click what looks interactive.
For a change or mockup beside existing screens, put a `screenshot` of the real route next to yours.
For a mockup of a screen the product already has, `workspace_browser_verify` with `html_path` the mockup, `compare_to` the running route's address and one `device` lists where colors, type, spacing and radii differ, with both pictures.
Finish with a short report: what changed, which files, which parts are placeholders.
