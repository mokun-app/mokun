# Mokun cover-art direction

A design exploration: could Mokun use bold, flat, cover-art style illustrations, and where? The reference was a phone cover-screen collection (flat botanical vector art, a lavender label card, a black band across the screen). This folder holds the three artboards built from it, the style vocabulary and the open decisions.

Status: **exploration, not adopted.** Nothing here is wired into the website (`marketing/mokun_website`, direction B, Palatino + espresso/peach) or the apps.

## Style name

No official name. Search terms that find references: _flat vector botanical illustration_, _mid-century modern geometric illustration_, _bold flat editorial illustration_. Roots: Matisse cut-outs, Bauhaus and 1950s/60s posters; today common in editorial and app-brand work.

The reference art belongs to one illustrator. Use it as a mood, not a template: production art should be drawn from Mokun's own motifs.

## Where it fits

| Place                                          | Fit                                                           |
| ---------------------------------------------- | ------------------------------------------------------------- |
| Landing page (hero, mode cards, CTA)           | Strongest fit                                                 |
| Empty states, onboarding                       | Best place in the app: there is room and mood to spare        |
| Cover art and wallpapers (shareable series)    | Good: one cover per mode (Code, Chat, Design, Local)          |
| Chat transcript, diffs, tool cards, file lists | No. The work surface stays calm; decoration competes with it. |

## Artboards

Source lives in [`canvas/project/`](canvas/project/); `canvas.json` is the canvas index.

| File             | Size      | What it shows                                                                                                                               |
| ---------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Main.dc.html`   | 1440 page | Landing page: hero cover card, three mode cards, "why" block with spot icons, orange CTA, footer. Copy comes from the root `README.md`.     |
| `Covers.dc.html` | 1640x900  | Collection 01: four 350x622 covers (Code, Chat, Design, Local), each with scene, label card, arrow button and the black band.               |
| `InApp.dc.html`  | 1280x780  | Chat window empty state: small cover illustration, heading, suggestion chips, composer. Uses invented chat titles.                          |
| `Window.dc.html` | 1600x900  | The real Chat-mode window (sidebar, mode switch, transcript with a failed step, composer, Overview panel) restyled. Content is invented; the cover art sits only in the empty Overview panel. |

The files are Design-canvas components (`.dc.html`) and need the canvas runtime (`support.js`) to render, so they do not open by double click. To view or edit: publish the `project/` folder to a Design artifact, or open the artifact this was built in (private, link only for the owner): <https://claude.ai/artifact/7kkMmmoKuSCoFZqbj17CLL>.

## Vocabulary

**Palette** (hex as used in the artboards; the cover colors are not in `contracts/palette.json`)

| Role                          | Hex       |
| ----------------------------- | --------- |
| Orange (panels, sun, buttons) | `#F26A1B` |
| Blush (backgrounds)           | `#F7C7BA` |
| Cherry yellow                 | `#F6C21B` |
| Leaf blue / mid blue          | `#8DB8E3` / `#5C8FC9` |
| Label lavender                | `#EDE7F7` |
| Ink                           | `#1C1A1D` |
| Cream (page, cup)             | `#FFF3E3` / `#FFF6E8` |
| Heart red                     | `#E63E5C` |
| Coffee                        | `#3B1D0E` |

Text on orange and blush is ink only. Orange text is large-size decoration on cream (about 3:1), never body copy.

**Motifs**: striped coffee cup with a `>_` badge (the logo's cup, restyled), coffee branches with blue and ink leaves, yellow coffee cherries with a highlight arc and orange dots, a sliced cherry, steam, heart, cream arches along the bottom, white grid lines, a black rounded band tilted 3 degrees across the card, the lavender label card with name, dotted handwriting line and arrow button.

**Type**: Bricolage Grotesque (display, 700/800), DM Sans (body), Caveat 600 (handwriting line). All loaded from Google Fonts inside the canvas.

**Cover recipe** (360x640 viewBox): scene to y=470, solid block with arches below, label card at y=440..540, band over the card.

## Open decisions

- **Typography clash.** The shipped site uses Palatino as brand voice; this exploration uses Bricolage Grotesque. Picking this direction means choosing one.
- **Palette.** The cover colors extend the logo's peach/espresso with pink, yellow and blue. If adopted, add them as roles to `contracts/palette.json` and generate, instead of copying hex values (see `docs/Theming.md`).
- **Copy.** Landing copy is English. The Design-mode card ("briefs into visuals") is inferred, not taken from docs.
- **Art.** The SVGs are a motif kit built in code, good enough for a direction check. Production art should be drawn properly, with a small rule set for which motif goes where.
- **Tauri, Mac and iOS clients.** Empty-state art would be a new asset kind in all three; check `docs/GUI-Design-Rules.md` before building any of it.
