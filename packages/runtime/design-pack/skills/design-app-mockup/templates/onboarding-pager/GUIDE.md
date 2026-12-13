---
title: Welcome carousel
description: Swipeable onboarding slides with dots, skip, a final call to action and two permission screens — flat colour blocks and bold rounded type.
---

# Welcome carousel

**Look.** Flat, saturated colour blocks that change with each slide (ochre, leaf green, cream, tomato), heavy rounded sans with tight tracking, big geometric illustrations built from CSS shapes, pill buttons, ink-on-colour. A balcony-garden app called Loam; replace the subject and the palette, keep the mechanics.

**Best for.** a first-run welcome of three to five slides that ends in a call to action and the permissions an app really needs (notifications, location, camera, tracking); a splash-to-first-screen flow the user clicks through.

**Structure of the example.** `welcome` screen: one swipe pager (drag with a rubber band, arrow keys, dots you can tap, the background and the status bar follow the slide) with Skip, a "Next" button that becomes the final action on the last slide, and a choice slide whose answer is carried through the flow → `perm-notify` and `perm-location` pre-permission screens, each opening an iOS-style system alert (Allow / Don’t Allow / Allow Once) → `home`, which reads the choices back (setup, each permission's status) and can replay the welcome. Skip jumps straight to `home`.

## Use it

- Read `references/prototype-shell.md`, then copy `templates/onboarding-pager/example.html` to `artifacts/<name>/<name>.html` (`read_skill_file` with `to`). Change the slides' copy and scenes, the number of slides (the dots, `pager.intro.last` and the final button follow), the palette (`--ochre`, `--leaf`, `--cream`, `--tomato`, one `tone-N` rule per slide) and the permission screens the brief needs.
- A second direction must differ in structure, not only colour: `templates/onboarding-stories` is the tap-through, auto-advancing version. Others worth proposing: one long scrolling intro, a quiz that builds a profile, a sign-in-first flow.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Each slide has one message; dots are honest (count = slides); a pre-permission screen says what the user gets before the system alert appears and offers a real "not now"; no invented ratings, download counts or testimonials; the final action must lead somewhere (`Proto.audit()` ok).
