---
name: design-object-3d
description: Design project skill for 3D objects — a 3D object or small scene in one HTML page, built with CSS 3D transforms or three.js from a CDN, that the user can orbit and inspect.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# 3D object

The output is **a 3D object or small scene in one HTML file** — a product shot, a logo in space, an interactive model, a hero visual — that the user can turn and inspect in the preview, and export as a video or GIF. The project's design system, when it
has one, is used in full as `references/page-tokens.md` says — for the surrounding page and for
the scene's materials and lights.

## Files in this skill (read with `read_skill_file`)

- `references/craft/animation-discipline.md` — motion and restraint for idle spins and transitions.
- `references/craft/color.md`, `references/craft/accessibility-baseline.md`.
- `references/motion.md` — rhythm, easing and the pitfalls that break animations.
- `references/threejs.md` and `references/threejs-starter.html` — how a three.js scene is built here, and a working scene to start from.
- `references/video-export.md` — what a page needs so the video / GIF export records it exactly.
- `references/animejs.md` — one Anime.js timeline registered with the motion kit (`references/vendor/motion-kit.js`, copied beside the page with `references/vendor/anime.umd.min.js`) when the scene is a film with beats.
- `references/motion-rhythm.md` — route (continuous, montage, hybrid), energy curve, events per bar, the rhythm sheet.
- `references/motion-depth.md` — camera moves on arcs, planned poses, a studio that reads as a place, real material in 3D (when the scene moves or is exported as a film).
- `references/motion-colour.md` — finding the product's colours and building the palette of a film.
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/tweaks.md` — the 2–6 controls (density, accent, layout variant, motion…) the page declares for the user to turn; the Design tab's Change panel shows one control for each under Controls, elsewhere they stay the page's declared choices.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

## Templates

When the chat has a project line that names a template (a Design project), read its `templates/<id>/GUIDE.md`. The page `artifacts/<id>/<id>.html` is already
the template's example, with its assets beside it: build on it — edit it in place with `workspace_replace` (rename the
folder with `workspace_move` if you want another name), and never retype or recreate it, nor copy GUIDE.md or a second
copy of the example into `artifacts/`. Only when that page is not in this chat's `artifacts/` (a later chat of the
design), start the page as a copy of the example: `read_skill_file` with `path` the example file (or the template's
folder: its example page becomes the named file, the assets sit beside it, GUIDE.md stays behind) and `to`
`artifacts/<id>/<id>.html` — byte for byte, no tokens, so even a 500 KB example is no problem. Read the parts you
change from the page.
Without one, start from the template that fits the brief — or from scratch when none does:

- `templates/webgl-experience` — WebGL field: a full-screen real-time shader scene with a typographic overlay — no libraries needed.
- `templates/studio-object` — Studio object: a product as objects in a lit studio — a device with its screen, an extruded logo and floating cards, filmed by one camera that swings, pushes in and lands.

## Before you build

When the brief leaves open the object, the look (realistic, stylised, low-poly, glass, clay) or
how it is used (a standalone viewer, a hero on a page, a loop), ask those decisions once with
`request_user_input` — a `questions` list of up to three `choice` steps with 2–4 options each —
before writing anything. A brief that already answers them goes straight to building; never ask
in prose and never ask twice.

## Choose the technique

- **CSS 3D** (`perspective`, `transform-style: preserve-3d`, faces as elements) for boxes, cards,
  cubes, layered logos and simple extrusions — no library, crisp text.
- **three.js** for curved or organic geometry, real lighting and materials, or many objects:
  start from `references/threejs-starter.html` and follow `references/threejs.md` — a pinned
  version from the usual CDN through an import map, geometry built in code, no remote model,
  texture or HDR files (the preview cannot load them), colors read from the page's tokens.

## Build

1. Write to `artifacts/<short-name>/<short-name>.html` with `workspace_create`; grow long scenes
   with `workspace_append`.
2. Scene: one clear subject, a camera framed so it fills about two thirds of the view, a ground
   or backdrop that gives it a place (a soft shadow, a gradient floor).
3. Lighting: a key light, a softer fill and a rim or environment light; tone mapping and sRGB
   output in three.js. Avoid flat ambient-only lighting.
4. Interaction: drag to orbit (with damping), wheel or pinch to zoom within limits, a reset-view
   control that shows on hover and focus; an optional slow idle rotation that stops on
   interaction. Keyboard: arrow keys turn the object.
5. Motion is a function of time: the idle turn (and any other movement) is computed from the
   animation loop's timestamp, completes one cycle per `data-duration` seconds declared on
   `<html>`, starts on load and uses no unseeded randomness — so the turntable loops seamlessly
   and the video export records it exactly (`references/video-export.md`).
6. Performance: cap the device pixel ratio at 2, keep polygon counts modest, render on demand or
   pause the loop when the tab is hidden, resize the renderer with its container, and dispose
   nothing you still need.
7. `prefers-reduced-motion: reduce`: no idle rotation; the object stays still until dragged.
8. Fallback: when WebGL is unavailable or the script fails, a styled static frame with the
   object's name stays visible — never a blank page.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — directions differ in material, lighting mood or camera. Never
start a new folder for a variant.

## Edit

A comment or a picked element names one part (a material, a light, the camera): change it with `artifact action=patch` or
`workspace_replace`; keep the rest of the scene as it is.

## Check before you finish

Read the render check line in the conversation: a script error means a blank canvas — fix that
first; its `film:` part names what a machine caught. `artifact action=validate` with `at_seconds`
returns one image of the scene at those times (a turntable at 0, 2, 4 s) — look before you reply.
`workspace_browser_verify` can drag and check the console stays clean. Run
`references/critique.md` (craft and function first: the object reads instantly and turns
smoothly). Reply briefly: technique used, how to interact, what is a stand-in, and
2–3 concrete next steps.
