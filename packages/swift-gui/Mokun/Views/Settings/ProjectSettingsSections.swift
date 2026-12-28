import SwiftUI

// The switches of a project's panes (Memory, Index, Connectors, Skills), one view each. An open design's Settings
// window group and a project's home show them for the project; the Skills and Connectors pages of the main area
// (`SwitchLevel.app`) for the app and its Memory & search page (`sharedSpace`) for the chats that belong to no
// project. They read and write through `SettingsViewModel`, which speaks for `apiService.projectScopeRoot`
// (nil: the app, or the shared space on the Memory & search page).

/// Loads the settings the open scope owns and hands `content` their model once loaded (nil until then, so a
/// page can show the rest of itself at once); flushes a pending edit when the scope changes or the view goes away.
struct ProjectSettingsHost<Content: View>: View {
    @Environment(MokunAPIService.self) private var apiService
    @State private var model = SettingsViewModel()
    @ViewBuilder let content: (SettingsViewModel?) -> Content

    var body: some View {
        content(model.settings == nil ? nil : model)
            .toggleStyle(.mokunRow)
            .task { await reload() }
            .onChange(of: apiService.projectScopeRoot) { _, _ in
                model.flushPendingSave(apiService: apiService)
                Task { await reload() }
            }
            .onChange(of: apiService.isConnected) { _, connected in
                if connected { Task { await reload() } }
            }
            // A switch changed here or in the other runtime process: its value and who decides it read again.
            .onChange(of: apiService.currentState?.skillsVersion) { _, _ in
                Task {
                    await reload()
                    _ = try? await apiService.listSkills()
                }
            }
            .task { _ = try? await apiService.listSkills() }
            .onDisappear { model.flushPendingSave(apiService: apiService) }
    }

    private func reload() async {
        await model.reload(apiService: apiService) { model.settings = $0 }
    }
}

/// One switch of a project pane: marked and given back where the project decides it itself.
private struct ProjectSwitchRow: View {
    let title: String
    let info: String
    let key: SwitchKey
    let keyPath: WritableKeyPath<AppSettings, Bool>
    let model: SettingsViewModel
    var isEnabled = true
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        SettingsMarkedToggleRow(
            title: title, info: info,
            isOwn: apiService.currentSwitchOrigins.ownKeys.contains(key),
            isOn: model.binding(keyPath, apiService: apiService),
            isEnabled: isEnabled,
            onFollowApp: { model.useAppSetting([key], apiService: apiService) }
        )
    }
}

struct ProjectMemorySettings: View {
    let model: SettingsViewModel
    /// The shared Mokun Chat space has memory only after its opt-in (runtime `memory-feature-gate.ts`);
    /// projects always have it.
    var sharedSpace = false
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        settingsSection(CustomizePane.memory.title) {
            // A code workspace keeps these for itself; there is no app setting behind them.
            if !sharedSpace, apiService.projectScopeRoot != MokunAPIService.codeProjectKey {
                SettingsAppLink { appState.presentSettings(.memory) }
            }
        } content: {
            if sharedSpace {
                SettingsToggleRow(
                    title: String(localized: "Use memory in general chats"),
                    detail: String(localized: "Mokun remembers lasting facts and preferences across your general chats, kept apart from projects. Incognito chats never add to it."),
                    isOn: model.binding(\.chatSpaceMemoryEnabled, apiService: apiService)
                )
            }
            ProjectSwitchRow(
                title: String(localized: "Remember automatically"),
                info: String(localized: "After a chat, Mokun saves lasting facts and preferences — your stack, naming rules, decisions — so you don't have to repeat them."),
                key: .autoMemoryEnabled, keyPath: \.autoMemoryEnabled, model: model,
                // Presence with a lock (GUI rule P4): the switch above unlocks it.
                isEnabled: !sharedSpace || model.settings?.chatSpaceMemoryEnabled == true
            )
        }
    }
}

struct ProjectIndexSettings: View {
    let model: SettingsViewModel
    /// The Settings window's page for general chats: no project documents, and the page is called Search.
    var sharedSpace = false
    /// On a project's home: where the index stands, and the way to it under Knowledge.
    var index: KnowledgeIndexViewModel?
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        let s = model.settings
        settingsSection(sharedSpace ? String(localized: "Search") : CustomizePane.index.title) {
            ProjectSwitchRow(
                title: String(localized: "Search documents"),
                info: sharedSpace
                    ? String(localized: "Indexes the working folder of each chat, so answers can look things up and quote them.")
                    : String(localized: "Indexes this project's documents and the working folder of each chat, so answers can look things up and quote them."),
                key: .projectKnowledgeEnabled, keyPath: \.projectKnowledgeEnabled, model: model
            )
            ProjectSwitchRow(
                title: String(localized: "Sharper search everywhere"),
                info: String(localized: "Searches in a chat's working folder are double-checked by a reranker on this Mac when it answers in time. Turn this on to do the same for every search. Adds 2–3 s per search and about 3 GB of memory while it runs."),
                key: .projectRerankerEnabled, keyPath: \.projectRerankerEnabled, model: model,
                isEnabled: s?.projectKnowledgeEnabled == true && s?.semanticMemoryEnabled == true
            )
            if s?.projectKnowledgeEnabled == true && s?.semanticMemoryEnabled == false { meaningIsOff }
            if let index, s?.projectKnowledgeEnabled == true {
                Button { appState.showProjectHomeSection(.sources) } label: {
                    SettingsRowLink(
                        title: String(localized: "Indexed files"),
                        value: index.status.map {
                            KnowledgeIndexPresentation.statusLine($0, progress: apiService.workspace.folderIndexProgress)
                        }
                    )
                }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                .task(id: apiService.projectScopeRoot) { await index.load(apiService: apiService) }
            }
        }
    }

    private var meaningIsOff: some View {
        HStack(spacing: 6) {
            Text("Search by meaning is off on this Mac, so search matches words only and nothing is reranked.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            Button("Open Settings") { appState.presentSettings(.memory) }
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
        }
        .settingsCardRole(.note)
    }
}

/// Where the switches of skills and connectors are shown: the app's own page, or one project's home.
enum SwitchLevel {
    case app
    case project
}

/// The master switch above a list of connectors or skills, with the way to the app's list from a project.
private struct ProjectListSwitch: View {
    let title: String
    let page: ChatDestination
    let level: SwitchLevel
    let row: ProjectSwitchRow
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        if level == .app {
            settingsSection(title) { row }
        } else {
            settingsSection(title) {
                SettingsAppLink { appState.presentAppPage(page) }
            } content: {
                row
            }
        }
    }
}

struct ProjectMcpSettings: View {
    let model: SettingsViewModel
    /// The app's page speaks for the app, a project's home for that project.
    var level: SwitchLevel = .project

    var body: some View {
        ProjectListSwitch(title: CustomizePane.mcp.title, page: .connectors, level: level, row: ProjectSwitchRow(
            title: level == .app ? String(localized: "Use connectors") : String(localized: "Use connectors in this project"),
            info: level == .app
                ? String(localized: "When off, no connector is started in any chat.")
                : String(localized: "When off, no connector is started in this project."),
            key: .mcpEnabled, keyPath: \.mcpEnabled, model: model
        ))
    }
}

struct ProjectSkillsSettings: View {
    let model: SettingsViewModel
    var level: SwitchLevel = .project

    var body: some View {
        ProjectListSwitch(title: CustomizePane.skills.title, page: .skills, level: level, row: ProjectSwitchRow(
            title: level == .app ? String(localized: "Use skills") : String(localized: "Use skills in this project"),
            info: level == .app
                ? String(localized: "When off, no skill is used in any chat.")
                : String(localized: "When off, no skill is used in this project."),
            key: .skillsEnabled, keyPath: \.skillsEnabled, model: model
        ))
    }
}

extension View {
    /// A list under its master switch: while the switch is off the rows read inactive and take no input.
    func gatedBySwitch(_ isOn: Bool) -> some View {
        disabled(!isOn).opacity(isOn ? 1 : MokunOpacity.dimmed)
    }
}
