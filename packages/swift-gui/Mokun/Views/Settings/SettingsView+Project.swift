import SwiftUI

/// Per-project settings of the Settings window's project group. Stored in the
/// project's `.mokun/settings.json`; the app-wide slice is the first group.
extension SettingsView {
    @ViewBuilder
    func projectLayout(_ pane: CustomizePane, settings: AppSettings) -> some View {
        if pane.hasResourceView {
            // Sits above the pane's own list (memories, servers, skills, docs).
            SettingsPage(scrolls: false) {
                projectContent(pane, settings: settings)
            }
        } else {
            SettingsPage {
                projectContent(pane, settings: settings)
            }
            .overlay(alignment: .topTrailing) { statusOverlay }
        }
    }

    @ViewBuilder
    func projectContent(_ pane: CustomizePane, settings s: AppSettings) -> some View {
        switch pane {
        case .memory:
            ProjectMemorySettings(model: viewModel)
        case .index:
            ProjectIndexSettings(model: viewModel)
        case .subAgents:
            subAgentsSection(s)
        case .security:
            shellSandboxSection(s)
            supplyChainSection(s)
            projectHooksSection
            skillHookApprovalsSection
        case .mcp:
            ProjectMcpSettings(model: viewModel)
        case .skills:
            ProjectSkillsSettings(model: viewModel)
        case .docsync:
            settingsSection(pane.title) {
                SettingsToggleRow(
                    title: String(localized: "Fetch docs for this project's stack"),
                    detail: String(localized: "Mokun detects the libraries and versions this project uses and downloads their documentation, so the agent looks things up in the right docs instead of guessing from memory."),
                    isOn: binding(\.docSyncEnabled)
                )
            }
        }
    }

    // MARK: - Sub-agents

    @ViewBuilder
    func subAgentsSection(_ s: AppSettings) -> some View {
        settingsSection(CustomizePane.subAgents.title) {
            SettingsToggleRow(
                title: String(localized: "Let the agent start sub-agents"),
                detail: String(localized: "Sub-agents explore the codebase, research a question or work on separate parts in parallel, each in its own context; reports come back as a summary. When off, the agent does everything itself in the main chat."),
                isOn: binding(\.subAgentsEnabled)
            )
        }

        settingsSection(
            String(localized: "Sub-agent model"),
            subtitle: String(localized: "Sub-agents can run on a different model than the main chat — often a smaller, faster one keeps them quick and cheap. Pick from the models checked in Providers, the same list as the composer.")
        ) {
            SettingsRow(
                title: String(localized: "Model"),
                detail: String(localized: "Sub-agents will use: \(effectiveRoleLabel(provider: s.subAgentProvider, model: s.subAgentModel, defaultProvider: s.provider, defaultModel: s.defaultModel, settings: s))")
            ) {
                SettingsCatalogModelPicker(
                    label: String(localized: "Sub-agent model"),
                    settings: s,
                    provider: s.subAgentProvider,
                    model: s.subAgentModel,
                    onSelect: { provider, model in
                        updateSettings { current in
                            current.subAgentProvider = provider
                            current.subAgentModel = model
                        }
                    },
                    onManageModels: { appState.presentSettings(.providers) }
                )
            }
        }
        .disabled(!s.subAgentsEnabled)
        .opacity(s.subAgentsEnabled ? 1 : 0.55)

        settingsSection(
            String(localized: "Parallel work"),
            subtitle: String(localized: "How many sub-agents may run at the same time. More finish sooner but put more load on your Mac or provider; extra sub-agents wait in line.")
        ) {
            settingsStepperRow(
                String(localized: "Sub-agents at once"),
                value: binding(\.maxConcurrentSubAgents),
                range: 1...16
            )
            settingsNote(
                String(localized: "Sub-agents on the same local server as the main model slow it down unless the server serves several requests at once (llama.cpp --parallel 2 or more). A separate provider or a remote model avoids this.")
            )
        }
        .disabled(!s.subAgentsEnabled)
        .opacity(s.subAgentsEnabled ? 1 : 0.55)
    }

    /// "Provider · model" a helper runs on; an empty model inherits the chat's.
    func effectiveRoleLabel(
        provider: String,
        model: String,
        defaultProvider: String,
        defaultModel: String,
        settings: AppSettings
    ) -> String {
        let p = provider.isEmpty ? defaultProvider : provider
        let pLabel = ProviderLabels.label(
            for: p,
            slots: settings.customProviders,
            catalog: apiService.cachedProviderCatalog
        )
        let cross = !provider.isEmpty && provider != defaultProvider
        if model.isEmpty {
            if cross {
                return String(localized: "\(pLabel) · model required")
            }
            return "\(pLabel) · \(defaultModel.isEmpty ? String(localized: "default model") : defaultModel)"
        }
        return "\(pLabel) · \(model)"
    }
}

extension CustomizePane {
    /// Panes whose settings sit above an existing list view.
    var hasResourceView: Bool {
        switch self {
        case .memory, .index, .mcp, .skills, .docsync: return true
        case .subAgents, .security: return false
        }
    }
}
