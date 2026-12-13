# Sub-agent icons

Canonical full-colour icons (64x64 viewBox) for spawned sub-agents, one per drink in `contracts/sub-agent-icons.json`. The file name is the contract key.

One camera for all icons: every horizontal circle (rim, liquid level, layer boundary, base, saucer) is an ellipse with `ry = 0.25 × rx`, the ratio of the pet's rim; only the liquid inside a ceramic rim is a little flatter, so it stays inside the thick outline. Steam, straws and saucers carry the brand apricot: the light `accentFillTop` / `accentFill` / `accentFillBottom` values from `design/tokens/palette.tokens.json`, unmodified. The desk pet's steam uses the same three values.

Shading follows one light from the upper left: a gradient on body, saucer and liquid, one highlight streak on the lit side, a shade band on the right, a soft ground shadow. Keep to gradients and opacity — those are verified to draw the same in the Mac and iOS asset catalogs and in the Tauri web view.

To refine an icon, edit the SVG here and run `node scripts/sync-sub-agent-icons.mjs`. That copies it into the Mac and iOS asset catalogs and the Tauri `public/sub-agent-icons/` folder. A test fails when a copy is out of date.
