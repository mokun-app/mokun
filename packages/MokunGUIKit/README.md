# MokunGUIKit

Shared **pure** presentation and wire helpers for the macOS app (`packages/swift-gui`) and
iOS Companion (`packages/ios-gui`).

## Authority

| Concern                                                              | Source of truth                                                                                                                                                                        |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live / finished collapse labels on the wire                          | Runtime `agent/presentation/build-turn-collapse-summary.ts` → `collapseSummary`                                                                                                        |
| Turn step groups (membership, fold, header text)                     | Runtime `agent/presentation/build-turn-groups.ts` → `LiveTurnPresentation.groups`; `TurnGroup` / `TurnRailLayout` here only decode and lay out                                         |
| Diff +/− rail chips                                                  | Runtime presentation scalars; this package’s `DiffStatsPlane` for open-path policy                                                                                                     |
| Which link activations in a model-authored page a person really made | `ArtifactLinkTrust` (trusted-click reporter in its own content world) + `ArtifactLinkRule`; Mac `ArtifactNavigationPolicy` and the Companion's artifact view decide with it            |
| E-mail draft card (`presentation.emailDraft`)                        | Runtime `agent/presentation/email-draft.ts` normalizes fields and builds `mailtoUrl`; `EmailDraftModel` here owns the client edit / debounce / adopt rules                             |
| Which `statePatch` frames a client applies                           | Runtime `ipc/state-broadcaster.ts` numbers frames (`rev` / `baseRev`); `StateStreamRevision` here is the one client gate — Mac `MokunAPIService`, Companion `CompanionAPI+StateStream` |

**Do not** add glyph-primary tool-label tables here. Labels come from runtime
`presentation` / `turnPresentation` fields.

## Platforms

macOS 26+ / iOS 26+ (matches Mokun Tahoe floor).
