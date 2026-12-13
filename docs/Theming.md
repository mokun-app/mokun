# Theming

Every app palette color of the Mac app, the iOS Companion and the Tauri client comes from one file, `contracts/palette.json`: a few OKLCH **palette knobs**, a role table, the interaction layers, the elevation levels and the categorical tint and syntax colors. A generator turns it into each client's native form, so a design change is one edit and one command.

## Change a color or add a theme

1. Edit `contracts/palette.json`.
   - A different feel ("cooler paper", "stronger accent"): change a knob (`paperHue`, `darkShift`, `warmth`, `inkHue`, `accentHue`, `accentChroma`, `contrast`; meanings in the file's `$comment`). A new theme is another set of knob values.
   - One color off: change that role's `L` (lightness), `C` (chroma) or hue offset `dH` (`H` for a status role, a literal `hex` for a fixed role) in `roles.light` / `roles.dark`.
2. Run `npm run palette:generate`.
3. Run `npx vitest run scripts/palette-generate.test.mjs scripts/palette-clients.test.mjs` and `npx vitest run --root apps/tauri-gui src/ui/theme`. The contrast gate (WCAG pairs, both modes, Increase Contrast) fails when a text pair drops below its floor.
4. Commit the contract and everything the generator wrote. The freshness test fails on a stale file; never edit a generated file by hand.

### Change an interaction alpha

The hover, focus, pressed, scrollbar and selection layers are the `interaction` table: each entry is a base palette role (or a literal `hex`) at an `alpha`. The alpha is a number, the name of a step of the shared `opacity` scale (`"faint"`, `"nearSolid"`, …; use the step when the value equals it) or a `{ "light": …, "dark": … }` pair. The role name becomes the Tauri variable `--mokun-<kebab role>` (`hoverFill` → `--mokun-hover-fill`). Edit the entry, run `npm run palette:generate`; `tokens.ts` (`buttonStateOpacity`) reads the alphas it shares with the stylesheet from the generated table. The Mac does not read this table: its button styles name `MokunOpacity` steps over palette roles, and some differ from the Tauri values, so sharing the numbers would change the Mac look.

### Change a button size or state layer

Sizes (height, side padding per step of the control scale) and the alphas of the primary, secondary, danger-icon and toolbar button states are `contracts/button-spec.json`. Change the number there, in `MokunButtonSpec` (Mac, `App/MokunButtonSpec.swift`) and in `buttonSpec` (Tauri, `ui/theme/button-spec.ts`); `MokunButtonSpecContractTests` and `button-spec.test.tsx` fail while any of the three differ. The alphas that the Tauri stylesheet needs (`--mokun-toolbar-hover`, `--mokun-icon-pressed`, `--mokun-secondary-pressed`, …) are `palette.json` `interaction` entries and the same test pins them to the contract.

### Add or change an elevation level

A drop shadow is a named level, not a per-call-site blur. `elevation` in the contract lists the levels from the quietest to the strongest (`raised`, `float`, `overlay`, `popover`, `modal`); each level is one or two layers (the large soft one first, an optional tight contact layer second) with a `y` offset and `blur` in px and an `alpha` per mode. The color is always the `shadowInk` role. To add a level, add the entry and run the generator: Tauri gets `--mokun-elevation-<level>` (a full `box-shadow`), `elevation("<level>")` in `tokens.ts` and the `ELEVATION_*` constants; the Mac gets the case in `MokunElevation` and `.mokunElevation(.<level>)`. SwiftUI's shadow `radius` equals the CSS `blur` (both are a Gaussian of sigma blur / 2), so one number serves both. The Mac file is generated Swift because the levels are plain numbers: it is type-checked at build time and needs no resource lookup or parsing at runtime. The shell's surfaces rank by tone and level: the window ground is the `sidebarBackground` tone and the side panels (sidebar, inspector) sit flat on it, without fill, hairline or shadow; the centre column is one sheet (`windowBackground`) that takes `float`, the papers (editor, canvas, browser, design preview) take `float` in the brighter `panelBackground`, and the composer card, which holds the dock, takes `float` on `panelBackground` too.

### Change the dialog backdrop

Every dialog, sheet, palette and lightbox sits on one backdrop: the `scrim` role dims the window and `backdrop.blur` (px, one value for both modes) blurs it. Tauri gets `--mokun-backdrop-blur` and `BACKDROP_BLUR`; `ui/primitives/Dialog.tsx` (`MODAL_BACKDROP`) is the only place that turns them into a style, and `ModalSurface` / `ShellModalHost` apply it. The Mac gets `MokunBackdrop.blurRadius`; `ShellBackdrop` (`.shellBackdrop(isActive:)`, in `ShellModal.swift`) applies it together with `MokunTheme.scrim`: the shell takes it while `MokunAppState.dimsShell`, and `.mokunSheet` (the only caller of `.sheet(`) holds it for as long as a native sheet or alert is open. AppKit panels (`NSOpenPanel`, `NSSavePanel`, `NSAlert`, `fileImporter`) are system UI and stay as they are. A new dialog goes through those surfaces and never draws its own scrim or blur.

### Change a tint or a syntax color

`tints` (the nine categorical icon tints) and `syntax` (comment, number, function, type, decorator, property, regexp) are fixed hex colors per mode. `contracts/categorical-tints.json` maps git states and file kinds onto the tint names and stays a separate mapping. Edit the hex, run the generator: Tauri reads `LIGHT_TINTS` / `DARK_TINTS` / `LIGHT_SYNTAX` / `DARK_SYNTAX`, the Apple clients read the `Palette/tint<Name>` and `Palette/syntax<Name>` colorsets (`MokunTheme.tint*`, `MokunTheme.syntax*`; AppKit text views take the `NSColor`). Syntax keyword and string are not entries: they follow the `accent` and `success` roles.

## What the generator writes

| Output                                                                                  | Consumer                                                                                                                       |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `apps/tauri-gui/src/ui/theme/palette.generated.ts`                                      | `tokens.ts` (`lightPalette`, `darkPalette`, Increase Contrast aliases, `opacity`, interaction alphas, tints, elevation levels) |
| `apps/tauri-gui/src/ui/theme/palette-light.generated.css`, `palette-dark.generated.css` | imported by `light.css` / `dark.css` (`--mokun-*` palette, interaction and elevation variables)                                |
| `packages/swift-gui/Mokun/Assets.xcassets/Palette/*.colorset`                           | Mac `MokunTheme` through `MokunPaletteRole` (palette roles, tints, syntax colors)                                              |
| `packages/swift-gui/Mokun/App/MokunElevation+Levels.generated.swift`                    | Mac `MokunElevation` / `.mokunElevation(_:)`                                                                                   |
| `packages/ios-gui/MokunCompanion/CompanionTokens+Generated.swift`                       | Companion `CompanionOpacity` / `CompanionElevation` (`.companionElevation(_:)`)                                                |
| `packages/ios-gui/MokunCompanion/Assets.xcassets/Palette/*.colorset`                    | Companion `CompanionTheme`                                                                                                     |
| `packages/runtime/src/utils/app-palette.generated.ts`                                   | `utils/app-palette-css.ts` (`appPaletteCss`): tokens of the OAuth landing page; transcript export reads `APP_PALETTE`          |
| `design/tokens/palette.tokens.json`                                                     | design tools (W3C Design Tokens format)                                                                                        |

The DTCG file is an output, not an input: a Figma or Tokens Studio exchange reads it, and a change made there comes back as an edit of `contracts/palette.json`.

## Asset catalogs on the Apple clients

One colorset per role (namespace `Palette`, so the asset name is `Palette/<role>`) carries the any (light) and dark appearances. The roles listed in `increasedContrast` also carry the high-contrast light and dark appearances, so the system switches by itself when Increase Contrast is on. Mokun has no in-app contrast preference: the switch is the system setting on every client (macOS reads it through the appearance; Tauri through `prefers-contrast: more`). `MokunContrastPreference` (the system switch, cached) stays only as a cache key for code that resolves colors outside a view (`MarkdownFlowPaletteCache`, Mermaid themes); the colors themselves come from the catalog.

Under Increase Contrast every ink and line role moves one step stronger: `increasedContrast` maps a role to the role whose value it takes (for example `inkSecondary` takes `ink`).

## Motion

Every shared animation duration, curve and spring of the Mac app and the Tauri client comes from `contracts/motion.json`: the timed steps (`quick`, `standard`, `fade`, `zoom`), the springs `press` and `send`, `appear`, `swap` and `alive`. The file's `$comment` says what each entry is for.

1. Edit `contracts/motion.json`.
2. Run `npm run motion:generate`.
3. Run `npx vitest run scripts/motion-generate.test.mjs` and `npx vitest run --root apps/tauri-gui src/ui/theme`. The freshness test fails on a stale file; never edit a generated file by hand.
4. Commit the contract and everything the generator wrote.

| Output                                                            | Consumer                                                                                                                                                                                                 |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/swift-gui/Mokun/App/MokunMotion+Tokens.generated.swift` | Mac `MokunMotion` (`quick`, `standard`, `fade`, `zoom`, `press`, `send`, `pressScale`, `appearRise`); spring `response` and `dampingFraction` go straight into `Animation.spring`                        |
| `apps/tauri-gui/src/ui/theme/motion.generated.ts`                 | `tokens.ts`: `motionDuration` and `motion` for the timed steps, `motionNamed` for `press`, `send`, `appear`, `swap` and `alive`                                                                          |
| `apps/tauri-gui/src/ui/theme/motion.generated.css`                | CSS variables `--mokun-ease-*`, `--mokun-duration-zoom`, `--mokun-spring-<name>` and `-duration`, `--mokun-press-scale`, `--mokun-appear-*`, `--mokun-swap-*`, `--mokun-alive-*`; imported in `main.tsx` |

A spring reaches CSS as a `linear()` easing: the generator samples the damped spring's step response (natural frequency 2π / `response`, damping ratio `damping`) at 40 evenly spaced points over its settle time, to three decimals, and ends the list on exactly 1. The settle time is the first moment the spring's envelope stays within 1 % of its target, rounded up to a millisecond; it is the transition duration to pair with the easing (written in seconds in CSS, which keeps literal `ms` out of the stylesheets). The three step durations `quick`, `standard` and `fade` also exist as `--mokun-duration-*` in `globals.css`, where `motion.test.ts` pins them to the contract.
