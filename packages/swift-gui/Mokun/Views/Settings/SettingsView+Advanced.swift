import SwiftUI
import AppKit
import UniformTypeIdentifiers

extension SettingsView {
    // MARK: - Advanced / Reset

    @ViewBuilder
    func advancedSection(_ s: AppSettings) -> some View {
        contextSection(s)

        settingsSection(
            String(localized: "Connection"),
            subtitle: String(localized: "How long Mokun waits for the model provider, and how often it tries again after an error.")
        ) {
            settingsStepperRow(
                SettingsRowLabel.requestTimeout.title,
                value: binding(\.requestTimeoutMs),
                range: 30_000...1_200_000,
                step: 30_000,
                format: { String(localized: "\($0 / 1000)s", comment: "Request timeout in seconds") }
            )
            settingsStepperRow(SettingsRowLabel.retries.title, value: binding(\.maxRetries), range: 0...5)
        }

        settingsSection(String(localized: "Background projects")) {
            settingsPickerRow(
                SettingsRowLabel.projectsKeptReady.title,
                detail: String(localized: "How many projects stay open in the background so switching to them is instant. Automatic follows the memory of this Mac. A project that is working is never closed."),
                selection: $runtimePoolSlots,
                options: RuntimePoolSizing.overrideChoices.map { count in
                    SettingsSegmentOption(value: count, label: count == 0 ? String(localized: "Automatic") : "\(count)")
                }
            )
        }

        settingsSection(
            String(localized: "Save tokens"),
            subtitle: String(localized: "Experimental. Sends table-like tool results in a compact format: cheaper and faster on small context windows.")
        ) {
            settingsSegmentedRow(
                SettingsRowLabel.compactToolData.title,
                selection: binding(\.toonOutput),
                options: SettingsOptionCatalog.toonOutputOptions,
                infoTitle: String(localized: "Compact tool data (TOON)"),
                infoSections: [
                    (title: String(localized: "What it does"), body: String(localized: "Tool results that look like tables are sent to the model in a compact text format instead of JSON, which needs fewer tokens."))
                ]
            )
            if s.toonOutput == "on" {
                settingsSegmentedRow(String(localized: "Column separator"), selection: binding(\.toonDelimiter), options: SettingsOptionCatalog.toonDelimiterOptions)
            }
        }

        projectIndexSection

        forDevelopersDisclosure

        settingsDangerZone {
            SettingsRow(
                title: SettingsRowLabel.resetSettings.title,
                detail: String(localized: "Keeps your providers and API keys. Everything else — including allowed commands — goes back to how Mokun ships.")
            ) {
                Button {
                    showResetConfirm = true
                } label: {
                    HStack(spacing: 6) {
                        if isResetting {
                            MokunSpinner()
                        }
                        Text(isResetting ? String(localized: "Resetting…") : String(localized: "Reset settings to defaults"))
                    }
                }
                .buttonStyle(MokunDangerButtonStyle())
                .disabled(isResetting)
            }
        }
    }

    @ViewBuilder
    private var forDevelopersDisclosure: some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                if runtimeManager.servesAttachedRuntime {
                    settingsSection(String(localized: "Runtime")) {
                        SettingsRow(title: String(localized: "Started by another Mokun client"))
                    }
                }

                settingsSection(
                    String(localized: "Diagnostics"),
                    subtitle: String(localized: "How often the agent harness had to step in during this chat.")
                ) {
                    if let obs = apiService.currentState?.harnessObservability {
                        harnessCounterRow(String(localized: "Normalizations"), obs.normalizations)
                        harnessCounterRow(String(localized: "Fidelity warnings"), obs.fidelityWarnings)
                        harnessCounterRow(String(localized: "Demotions"), obs.demotions)
                        harnessCounterRow(String(localized: "Rollbacks"), obs.rollbacks)
                        harnessCounterRow(String(localized: "Recovery events"), obs.recoveryEvents)
                        harnessCounterRow(
                            String(localized: "Redirect / block / deny"),
                            "\(obs.verdictsSteer) / \(obs.verdictsRecoverableBlock) / \(obs.verdictsDeny)"
                        )
                    } else {
                        SettingsRow(title: String(localized: "No counters"), detail: String(localized: "Connect to a runtime to see harness counters."))
                    }
                }

                settingsSection(
                    String(localized: "Task budget"),
                    subtitle: String(localized: "Tokens and time of the last request as reported by the provider. Costs appear when the provider sends them; hosted endpoints may show a list-price estimate (≈).")
                ) {
                    if let budget = apiService.currentState?.taskBudget {
                        harnessCounterRow(
                            String(localized: "This submit (provider-reported tokens)"),
                            String(localized: "\(budget.totalTokens) (\(budget.promptTokens) prompt + \(budget.completionTokens) completion)")
                        )
                        harnessCounterRow(String(localized: "Turns"), budget.turns)
                        if let activeMs = budget.activeMs {
                            let minutes = activeMs / 60_000
                            harnessCounterRow(
                                String(localized: "Work time"),
                                minutes == 0 ? String(localized: "< 1 min") : String(localized: "\(minutes) min")
                            )
                        }
                    } else {
                        SettingsRow(title: String(localized: "No usage yet"), detail: String(localized: "This fills in during a generation."))
                    }
                    if let submit = apiService.currentState?.usageLedger?.thisSubmit,
                       let cost = UsageHonestyFormat.costDisplay(submit.costUsd, estimated: submit.costEstimated) {
                        harnessCounterRow(cost.label, cost.value)
                            .help(cost.help ?? "")
                    }
                    if let ledger = apiService.currentState?.usageLedger {
                        if ledger.session.incomplete {
                            settingsNote(ledger.session.incompleteReason ?? String(localized: "Incomplete — some turns have no provider usage"))
                        } else if let tokens = UsageHonestyFormat.tokenPair(
                            prompt: ledger.session.promptTokens,
                            completion: ledger.session.completionTokens
                        ) {
                            harnessCounterRow(String(localized: "This session"), tokens)
                        }
                        if !ledger.session.incomplete,
                           let cost = UsageHonestyFormat.costDisplay(
                               ledger.session.costUsd,
                               estimated: ledger.session.costEstimated,
                               session: true
                           ) {
                            harnessCounterRow(cost.label, cost.value)
                                .help(cost.help ?? "")
                        }
                    }
                }
            }
            .padding(.top, 16)
        } label: {
            Text(SettingsRowLabel.forDevelopers.title)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
    }

    var projectIndexSection: some View {
        settingsSection(String(localized: "Project index")) {
            SettingsRow(
                title: SettingsRowLabel.rebuildIndex.title,
                detail: String(localized: "Only needed if projects are missing from the list — rebuilds it from the project folders on disk.")
            ) {
                Button {
                    runRebuildIndex()
                } label: {
                    if viewModel.indexRebuilding {
                        MokunSpinner()
                    } else {
                        Text("Rebuild index")
                    }
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(viewModel.indexRebuilding)
                .help("Scan the Projects folder and rebuild index.json from manifests on disk")
            }
        }
    }

    func deepLinkRow(_ title: String, systemImage: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.accent)
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.accent)
                Spacer()
                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .frame(minHeight: MokunControlSize.row)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
    }

    func resetToDefaults() async {
        await viewModel.resetToDefaults(
            apiService: apiService,
            appState: appState
        ) { next in
            applyLoadedSettings(next)
        }
    }
}
