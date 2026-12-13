# The motion library

Four layers, chosen in this order. Keeping them apart lets one product get a film that fits it
instead of the house style every generated film shares.

1. **Format** — what kind of film: length, frame, structure, ending (`library/formats.md`).
2. **Language** — how things move and what that says (`library/languages/<id>.md`, below).
3. **Techniques** — the moves, each with a meaning and a recipe (`library/techniques.md`).
4. **Look** — palette, type, material; it comes from the product, not from the library.

`library/product-fit.md` shows what real launches used per product category, with evidence strength.
Read the format and one language file before drawing the storyboard; read techniques while building.

## Message shapes

Name the message first; the language follows. **Claim**: one statement with conviction.
**Workflow**: do this, then that, and it works. **Mechanism**: why it works. **Evidence**: a number,
trend or comparison. **List**: parallel items. **Transformation**: before becomes after. **Story**:
something happens to someone. **Showcase**: look what this can do.

## Languages

Format: language — what it says; best for.

- **cursor-demo** (`library/languages/cursor-demo.md`) — it works, here is how; features, workflows, SaaS, AI apps.
- **continuous-morph** (`library/languages/continuous-morph.md`) — one crafted system; consumer apps, small UI features, stings, loops.
- **card-montage** (`library/languages/card-montage.md`) — step by step, finished and real; small-team promos.
- **kinetic-type** (`library/languages/kinetic-type.md`) — a claim with conviction; slogans, lists, hooks, endings.
- **modular-grid** (`library/languages/modular-grid.md`) — precise, engineered; dev tools, infra, fintech, specs.
- **data-story** (`library/languages/data-story.md`) — here is the evidence; metrics, reports, milestones.
- **mechanism** (`library/languages/mechanism.md`) — why it works; AI/ML, algorithms, science.
- **system-diagram** (`library/languages/system-diagram.md`) — how parts connect; infra, agents, pipelines.
- **flat-world** (`library/languages/flat-world.md`) — wonder and scale; science, health, education.
- **editorial-collage** (`library/languages/editorial-collage.md`) — it is real, look at this line; news, commentary, case studies.
- **hand-drawn** (`library/languages/hand-drawn.md`) — human, thinking aloud; teaching, friendly brands, annotations.
- **character** (`library/languages/character.md`) — emotion, personality; stories, consumer, agents as actors.
- **3d-object** (`library/languages/3d-object.md`) — tangible, premium; hardware, logos, devices, the interface in space.
- **generative-field** (`library/languages/generative-field.md`) — intelligence, mood; model teasers, music, loops.
- **liquid-glass** (`library/languages/liquid-glass.md`) — premium consumer; phone apps, photo and media.
- **photo-led** (`library/languages/photo-led.md`) — the real world; travel, food, fashion, ads.
- **showreel** (`library/languages/showreel.md`) — range and mastery; capability showcases, "made with X".
- **retro-digital** (`library/languages/retro-digital.md`) — culture, edge; dev culture, games, CLI tools; mostly a seasoning on kinetic-type or showreel.
- **talking-head** (`library/languages/talking-head.md`) — a real person behind it; founders, creators.

Build notes: most languages are HTML and CSS under one Anime.js timeline (`references/animejs.md`). `3d-object` and `mechanism`
may use Three.js or canvas; `generative-field` is canvas with a seeded generator; `liquid-glass` is
SVG filters over cloned layers. All obey `references/video-export.md`. `character` and
`talking-head` need artwork or footage the user supplies; without it, pick another language.

## Choosing: message shape by personality

Per message shape, the best fit first, then alternatives. Columns are the dominant personality:
precise, calm, playful, human.

- **Claim** — precise: kinetic-type, modular-grid, system-diagram ident. Calm: 3d-object, generative-field, photo-led. Playful: kinetic-type (slams), showreel, retro-digital. Human: hand-drawn, kinetic-type, character.
- **Workflow** — precise: cursor-demo, system-diagram, continuous-morph. Calm: cursor-demo, continuous-morph, card-montage. Playful: continuous-morph, cursor-demo, card-montage. Human: cursor-demo, talking-head, hand-drawn.
- **Mechanism** — precise: mechanism, system-diagram, modular-grid. Calm: mechanism, 3d-object, flat-world. Playful: flat-world, character. Human: hand-drawn, flat-world, character.
- **Evidence** — precise: data-story, modular-grid, kinetic-type. Calm: data-story, editorial-collage, 3d-object (map to city). Playful: data-story (bold), kinetic-type. Human: data-story, editorial-collage, talking-head.
- **List** — precise: modular-grid, kinetic-type, continuous-morph. Calm: card-montage, continuous-morph, kinetic-type. Playful: continuous-morph, card-montage, 3d-object. Human: card-montage, hand-drawn, character.
- **Transformation** — precise: continuous-morph, data-story. Calm: continuous-morph, photo-led. Playful: continuous-morph, character. Human: photo-led, hand-drawn.
- **Story** — precise: system-diagram (agent as packet), talking-head, character. Calm: photo-led, talking-head, flat-world. Playful: character, photo-led. Human: talking-head, photo-led, character.
- **Showcase** — precise: one deep artifact (mechanism, 3d-object), showreel, generative-field. Calm: one deep artifact, 3d-object, showreel (restrained). Playful: showreel, retro-digital. Human: character, the product demoing itself.

Then set the parameters from the personality sentence: tempo, easing family, palette energy, type
contrast, amount on screen. Launch films (`library/product-fit.md`): stories were told by real
people, not animated characters; showcases were one deeply made artifact (a working simulation, a
long drawing), not reels; a calm premium claim moved an object or a field, not words.

## The house style

Many generated films look alike: warm off-white or near-black ground, one orange-red or lime accent,
a giant grotesk with mono labels, one-second modules, a dot that opens the film. The pattern is the
problem, not the names in it: a dark ground, one warm accent and bone-coloured serif type is the
same look with the font swapped. After choosing a language, state in one line how this film's look
differs from that pattern, or that the brand really looks like that. The look comes from the
product's own colours, type and material; the library supplies motion only.

## Mixing languages

A film may switch language when the switch means something: open in `character` (the problem,
emotionally), move to `cursor-demo` (the product), close in `kinetic-type` (the claim). Carry a spine
across every switch: a palette, a shape, the cursor. Three languages in 30 s is the most that still
reads as one film.
