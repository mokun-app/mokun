import SwiftUI

// The switches of a project's panes (Memory, Index, Connectors, Skills), one view each. An open design's Settings
// window group and a project's home show them for the project; the Settings window's Skills and Connectors pages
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

struct ProjectMemorySettings: View {
    let model: SettingsViewModel
    /// The shared Mokun Chat space has memory only after its opt-in (runtime `memory-feature-gate.ts`);
    /// projects always have it.
    var sharedSpace = false
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        settingsSection(CustomizePane.memory.title) {
            if sharedSpace {
                SettingsToggleRow(
                    title: String(localized: "Use memory in general chats"),
                    detail: String(localized: "Mokun remembers lasting facts and preferences across your general chats, kept apart from projects. Incognito chats never add to it."),
                    isOn: model.binding(\.chatSpaceMemoryEnabled, apiService: apiService)
                )
            }
            SettingsToggleRow(
                title: String(localized: "Remember automatically"),
                detail: String(localized: "After a chat, Mokun saves lasting facts and preferences — your stack, naming rules, decisions — so you don't have to repeat them."),
                isOn: model.binding(\.autoMemoryEnabled, apiService: apiService),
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
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        let s = model.settings
        settingsSection(sharedSpace ? String(localized: "Search") : CustomizePane.index.title) {
            SettingsToggleRow(
                title: String(localized: "Search documents"),
                detail: sharedSpace
                    ? String(localized: "Indexes the working folder of each chat, so answers can look things up and quote them.")
                    : String(localized: "Indexes this project's documents and the working folder of each chat, so answers can look things up and quote them."),
                isOn: model.binding(\.projectKnowledgeEnabled, apiService: apiService)
            )
            SettingsToggleRow(
                title: String(localized: "Sharper search everywhere"),
                detail: String(localized: "Searches in a chat's working folder are double-checked by a reranker on this Mac when it answers in time. Turn this on to do the same for every search. Adds 2–3 s per search and about 3 GB of memory while it runs."),
                isOn: model.binding(\.projectRerankerEnabled, apiService: apiService),
                isEnabled: s?.projectKnowledgeEnabled == true && s?.semanticMemoryEnabled == true
            )
            if s?.projectKnowledgeEnabled == true && s?.semanticMemoryEnabled == false {
                HStack(spacing: 6) {
                    Text("Search by meaning is off on this Mac, so search matches words only and nothing is reranked.")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Open Settings") { appState.presentSettings(.advanced) }
                        .buttonStyle(.plain)
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                }
                .settingsCardRole(.note)
            }
        }
    }
}

/// Where the switches of skills and connectors are shown: the Settings page of the app, or one project's home.
enum SwitchLevel {
    case app
    case project
}

/// Under a project's switch, quiet and once: the app's setting applies here, or this project decides itself and can
/// go back to the app's.
private struct SwitchOriginNote: View {
    let appText: String
    let page: SettingsCategory
    let keys: [SwitchKey]
    let model: SettingsViewModel
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        let own = !apiService.currentSwitchOrigins.overridden(keys).isEmpty
        HStack(spacing: 6) {
            Text(own ? String(localized: "This project uses its own setting.") : appText)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            if own {
                Button("Use the app setting") { model.useAppSetting(keys, apiService: apiService) }
                    .buttonStyle(.plain)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            } else {
                Button("Open Settings") { appState.presentSettings(page) }
                    .buttonStyle(.plain)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            }
        }
        .settingsCardRole(.note)
    }
}

struct ProjectMcpSettings: View {
    let model: SettingsViewModel
    /// The Settings window's page speaks for the app, a project's home for that project.
    var level: SwitchLevel = .project
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let isApp = level == .app
        settingsSection(CustomizePane.mcp.title) {
            SettingsToggleRow(
                title: isApp
                    ? String(localized: "Use connectors")
                    : String(localized: "Use connectors in this project"),
                detail: isApp
                    ? String(localized: "When off, no connector is started in any chat.")
                    : String(localized: "When off, no connector is started in this project."),
                isOn: model.binding(\.mcpEnabled, apiService: apiService)
            )
            if !isApp {
                SwitchOriginNote(
                    appText: String(localized: "Connectors from Settings also apply here."),
                    page: .connectors, keys: [.mcpEnabled], model: model
                )
            }
        }
    }
}

struct ProjectSkillsSettings: View {
    let model: SettingsViewModel
    var level: SwitchLevel = .project
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let isApp = level == .app
        settingsSection(CustomizePane.skills.title) {
            SettingsToggleRow(
                title: isApp
                    ? String(localized: "Use skills")
                    : String(localized: "Use skills in this project"),
                detail: isApp
                    ? String(localized: "When off, no skill is used in any chat.")
                    : String(localized: "When off, no skill is used in this project."),
                isOn: model.binding(\.skillsEnabled, apiService: apiService)
            )
            if !isApp {
                SwitchOriginNote(
                    appText: String(localized: "Skills from Settings also apply here."),
                    page: .skills, keys: [.skillsEnabled], model: model
                )
            }
        }
    }
}

extension View {
    /// A list under its master switch: while the switch is off the rows read inactive and take no input.
    func gatedBySwitch(_ isOn: Bool) -> some View {
        disabled(!isOn).opacity(isOn ? 1 : MokunOpacity.dimmed)
    }
}
