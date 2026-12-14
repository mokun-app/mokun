import SwiftUI
import AppKit
import UniformTypeIdentifiers

extension SettingsView {
    // MARK: - Advanced / Reset

    @ViewBuilder
    func advancedSection(_ s: AppSettings) -> some View {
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

        settingsSection(String(localized: "Updates")) {
            UpdatesSettingsRow()
        }

        settingsSection(String(localized: "Welcome")) {
            SettingsRow(
                title: String(localized: "Show welcome again"),
                detail: String(localized: "Replays the first-launch tour. Changes no settings.")
            ) {
                Button("Show") {
                    appState.dismissModal()
                    appState.isOnboardingPresented = true
                }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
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
            String(localized: "On-device search models"),
            subtitle: String(localized: "Small models on this Mac that search by meaning. Applies to every project.")
        ) {
            SettingsToggleRow(
                title: SettingsRowLabel.searchByMeaning.title,
                detail: String(localized: "Finds memories and document passages that mean the same thing, not just matching words, and double-checks searches in working folders. Turn off to save up to about 3 GB of memory; search then matches words only."),
                isOn: binding(\.semanticMemoryEnabled)
            )
        }

        settingsSection(
            String(localized: "Save tokens"),
            subtitle: String(localized: "Experimental. Both make conversations cheaper and faster on small context windows, at some cost to readability.")
        ) {
            settingsSegmentedRow(
                SettingsRowLabel.terseAnswers.title,
                selection: binding(\.cavemanLevel),
                options: SettingsOptionCatalog.cavemanOptions,
                infoTitle: String(localized: "Terse answers (caveman mode)"),
                infoSections: [
                    (title: String(localized: "Lite"), body: String(localized: "Drops filler words and pleasantries.")),
                    (title: String(localized: "Full"), body: String(localized: "Short sentences, only what matters.")),
                    (title: String(localized: "Ultra"), body: String(localized: "Telegraph style — as few words as possible."))
                ]
            )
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

        settingsSection(String(localized: "Settings file")) {
            SettingsRow(
                title: SettingsRowLabel.moveSettings.title,
                detail: String(localized: "API keys are never written to the file. Importing merges the file into your current settings and keeps your saved API keys.")
            ) {
                HStack(spacing: 8) {
                    Button("Export settings…") { exportSettingsJSON() }
                        .buttonStyle(MokunSecondaryButtonStyle())
                    Button("Import settings…") { importSettingsJSON() }
                        .buttonStyle(MokunSecondaryButtonStyle())
                }
            }
        }

        DisclosureGroup {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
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
                            String(localized: "Steer / block / deny"),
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

    func exportSettingsJSON() {
        guard let settings else { return }
        do {
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let encoded = try JSONSerialization.jsonObject(with: encoder.encode(settings)) as? [String: Any] ?? [:]
            let payload = KeychainService.sanitizedForExport(encoded)
            let data = try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.json]
            panel.nameFieldStringValue = "mokun-settings.json"
            panel.begin { response in
                guard response == .OK, let url = panel.url else { return }
                do {
                    try data.write(to: url, options: .atomic)
                    appState.showToast(String(localized: "Settings exported"), isError: false)
                } catch {
                    appState.showToast(String(localized: "Export failed — \(error.localizedDescription)"), isError: true)
                }
            }
        } catch {
            appState.showToast(String(localized: "Export failed — \(error.localizedDescription)"), isError: true)
        }
    }

    func importSettingsJSON() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            pendingSettingsImport = url
        }
    }

    func runSettingsImport(from url: URL) async {
        await viewModel.importSettings(from: url, apiService: apiService, appState: appState) { merged in
            applyLoadedSettings(merged)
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
