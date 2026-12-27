# MokunGUIKit

Shared native client core for the macOS app (`packages/swift-gui`) and iOS Companion
(`packages/ios-gui`): wire types, pure presentation helpers, and a small named set of
transport, state and file pieces.

## I/O and state

Only these files may use network, web view bridges, files, defaults, the app bundle,
observable state or timers; `packages/runtime/src/swift-kit-purity.inventory.test.ts` holds
the list with each file's allowed APIs.

- `DesignPreviewTransport.swift`: authenticated loading of design previews into a web view
- `ArtifactLinkTrust.swift`: trusted-click reports of a model-authored page
- `EmailDraftModel.swift`: client edit state of the e-mail draft card, debounced
- `SharedFileHandover.swift`: files from the share sheet and clipboard to the composer
- `UiLanguageChoice.swift`: the stored interface language choice
- `UiLocaleHeader.swift`: the interface language header on runtime requests
- `SlideSwap.swift`, `SlideMorphText.swift`: animation timing

## Authority

| Concern                                                              | Source of truth                                                                                                                                                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Live / finished collapse labels on the wire                          | Runtime `agent/presentation/build-turn-collapse-summary.ts` → `collapseSummary`                                                                                                                                                |
| Shared wire types (message presentation, rail step, turn groups)     | Runtime `agent/presentation/`; the Kit decodes them for both native apps, a wire enum value it does not know reads as `unknown` (`LenientWireEnum`); `contracts/turn-presentation-wire.json` (`PresentationWireContractTests`) |
| Unified diff to rows                                                 | `ToolDiffParser` here (Mac and Companion); `contracts/unified-diff-cases.json` (`ToolDiffParserGoldenTests`), shared with the desktop client                                                                                   |
| Behaviour shared across clients                                      | Tables in `contracts/`, read by the Kit tests through `ContractFile`                                                                                                                                                           |
| Turn step groups (membership, fold, header text)                     | Runtime `agent/presentation/build-turn-groups.ts` → `LiveTurnPresentation.groups`; `TurnGroup` / `TurnRailLayout` here only decode and lay out                                                                                 |
| Diff +/− rail chips                                                  | Runtime presentation scalars; this package’s `DiffStatsPlane` for open-path policy                                                                                                                                             |
| Which link activations in a model-authored page a person really made | `ArtifactLinkTrust` (trusted-click reporter in its own content world) + `ArtifactLinkRule`; Mac `ArtifactNavigationPolicy` and the Companion's artifact view decide with it                                                    |
| E-mail draft card (`presentation.emailDraft`)                        | Runtime `agent/presentation/email-draft.ts` normalizes fields and builds `mailtoUrl`; `EmailDraftModel` here owns the client edit / debounce / adopt rules                                                                     |
| Which `statePatch` frames a client applies                           | Runtime `ipc/state-broadcaster.ts` numbers frames (`rev` / `baseRev`); `StateStreamRevision` here is the one client gate — Mac `MokunAPIService`, Companion `CompanionAPI+StateStream`                                         |

**Do not** add glyph-primary tool-label tables here. Labels come from runtime
`presentation` / `turnPresentation` fields.

## Platforms

macOS 26+ / iOS 26+ (matches Mokun Tahoe floor).
