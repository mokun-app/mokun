import SwiftUI

/// Shell & security: how commands run, what is always allowed, rules and hooks, and the one exception. The same
/// page for the app and for a project (`ShellSecurityLevel`); a project shows what it decides itself and marks it.
struct ShellSecurityPage: View {
    let level: ShellSecurityLevel

    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @State private var model: ShellSecurityModel
    @State private var showsOverrides = false
    private let grants: StandingGrantsModel?

    /// Ready-made models are for previews and snapshots.
    init(level: ShellSecurityLevel, model: ShellSecurityModel? = nil, grants: StandingGrantsModel? = nil) {
        self.level = level
        self.grants = grants
        _model = State(initialValue: model ?? ShellSecurityModel(level: level))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
            if let settings = model.settings {
                commands(settings)
                StandingGrantsSection(level: level, sandboxIsActive: sandboxIsActive(settings), model: grants)
                if level.decidesSandbox { rules }
                if level.decidesSandbox { exception(settings) }
            } else if model.failure == nil {
                MokunSpinner().frame(maxWidth: .infinity).padding(.vertical, 16)
            }
            if let failure = model.failure {
                MokunNoticeCard(tone: .danger) { MokunNoticeText(failure) }
            }
        }
        .task(id: api.isConnected) { if api.isConnected { await model.load(api) } }
        // A switch changed elsewhere, in another window or runtime process.
        .onChange(of: api.currentState?.skillsVersion) { _, _ in Task { await model.load(api) } }
    }

    // MARK: Commands

    private func commands(_ settings: ShellSettings) -> some View {
        let sandbox = presentation(settings)
        let sandboxOff = sandbox.shown == "off"
        return settingsSection(String(localized: "Shell commands")) {
            if level != .app { SettingsAppLink { appState.presentSettings(.shell) } }
        } content: {
            sandboxRow(settings, sandbox)
            toggle(
                SettingsRowLabel.internetAccess.title, .fullNetwork, \.fullNetwork, settings, isEnabled: !sandboxOff,
                info: String(localized: "Off: package registries such as npm, pip and cargo stay reachable, and so do services on this computer. Nothing else is.")
            )
            toggle(
                SettingsRowLabel.localServers.title, .localServers, \.localServers, settings, isEnabled: !sandboxOff,
                info: String(localized: "Commands may start a dev server. One that listens on all interfaces is reachable from your network.")
            )
            if level == .code { projectOnlyRows(settings, sandboxOff: sandboxOff) }
            if level == .app, !model.overrides.isEmpty { overridesRow }
            if !level.decidesSandbox {
                Text("In chat projects the app’s setting always applies.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.horizontal, SettingsMetrics.rowInset)
                    .settingsCardRole(.bare)
            }
        }
    }

    private func sandboxRow(_ settings: ShellSettings, _ sandbox: SandboxModePresentation) -> some View {
        let line = SandboxStatusLine.make(sandbox, status: model.status, autoApprove: settings.autoApprove)
        let marks = (line.map { [SettingsRowMark.status($0)] } ?? []) + (isOwn(.sandboxMode) ? [.onlyHere] : [])
        return SettingsMarkedRow(
            title: SettingsRowLabel.sandbox.title,
            info: String(localized: "A macOS boundary around each command: it can only change files in this project, temporary folders and package caches. “Always” refuses to run a command when the sandbox cannot start."),
            marks: marks,
            isEnabled: level.decidesSandbox && !sandbox.isLocked,
            onFollowApp: { model.followApp(.shellOsSandboxMode, api) }
        ) {
            SettingsMenuButton(
                label: SettingsRowLabel.sandbox.title,
                // A locked picker shows the enforced mode and never writes over the stored one.
                selection: Binding(get: { sandbox.shown }, set: { if !sandbox.isLocked { model.set(.sandboxMode, \.sandboxMode, to: $0, api) } }),
                options: [
                    SettingsSegmentOption(value: "prefer", label: String(localized: "When available")),
                    SettingsSegmentOption(value: "require", label: String(localized: "Always")),
                    SettingsSegmentOption(value: "off", label: String(localized: "Off"))
                ]
            )
        }
    }

    @ViewBuilder
    private func projectOnlyRows(_ settings: ShellSettings, sandboxOff: Bool) -> some View {
        toggle(
            "Docker", .dockerAccess, \.dockerAccess, settings, isEnabled: !sandboxOff,
            info: String(localized: "Gives commands full access to the Docker service. Off: Mokun asks before every Docker command.")
        )
        SettingsMarkedRow(title: String(localized: "Project files"), isEnabled: !sandboxOff) {
            SettingsMenuButton(
                label: String(localized: "Project files"),
                selection: Binding(get: { settings.projectFiles }, set: { model.set(.projectFiles, \.projectFiles, to: $0, api) }),
                options: [
                    SettingsSegmentOption(value: "workspace-write", label: String(localized: "Can be changed")),
                    SettingsSegmentOption(value: "read-only", label: String(localized: "Read-only"))
                ]
            )
        }
        toggle(
            String(localized: "Block npm install scripts"), .npmIgnoreScripts, \.npmIgnoreScripts, settings,
            info: String(localized: "Packages can run their own code while they install. With this on, they do not.")
        )
    }

    private func toggle(
        _ title: String, _ key: ShellSettingKey, _ path: WritableKeyPath<ShellSettings, Bool>, _ settings: ShellSettings,
        isEnabled: Bool = true, info: String? = nil
    ) -> some View {
        SettingsMarkedToggleRow(
            title: title, info: info, isOwn: isOwn(key),
            isOn: Binding(get: { settings[keyPath: path] }, set: { model.set(key, path, to: $0, api) }),
            isEnabled: isEnabled && level.decidesSandbox,
            onFollowApp: { if let switchKey = key.switchKey { model.followApp(switchKey, api) } }
        )
    }

    private var overridesRow: some View {
        SettingsDisclosureRow(
            title: String(localized: "Projects with their own setting"), value: model.overrides.count.formatted(),
            isExpanded: $showsOverrides
        ) {
            ForEach(model.overrides) { project in
                HStack(spacing: 12) {
                    Text(project.name).foregroundStyle(MokunTheme.ink).help(project.workspaceRoot)
                    Spacer(minLength: 16)
                    Text(project.summary).foregroundStyle(MokunTheme.inkMuted).multilineTextAlignment(.trailing)
                }
                .font(MokunType.chrome(MokunType.bodySmall))
            }
        }
    }

    // MARK: Rules, hooks, exception

    @ViewBuilder private var rules: some View {
        if level == .code {
            settingsSection(String(localized: "Rules and hooks")) {
                PermissionRulesRow(level: level)
                ProjectHooksRow()
            }
        } else {
            settingsSection(String(localized: "Rules")) { PermissionRulesRow(level: level) }
        }
    }

    private func exception(_ settings: ShellSettings) -> some View {
        settingsSection(String(localized: "Exception", comment: "Settings section: the switch that turns asking off")) {
            toggle(SettingsRowLabel.runEveryCommand.title, .autoApprove, \.autoApprove, settings)
            if settings.autoApprove {
                MokunNoticeCard(tone: .warning) {
                    MokunNoticeText(level == .app
                        ? String(localized: "In all projects, Mokun only asks about risky commands such as rm -rf. A plain rm deletes without asking.")
                        : String(localized: "Mokun only asks about risky commands such as rm -rf. A plain rm deletes without asking."))
                }
                .settingsCardRole(.note)
            }
        }
    }

    // MARK: Values

    private func presentation(_ settings: ShellSettings) -> SandboxModePresentation {
        SandboxModePresentation.make(stored: settings.sandboxMode, runtimeFloor: runtimeManager.activeSandboxFloor)
    }

    private func sandboxIsActive(_ settings: ShellSettings) -> Bool {
        presentation(settings).shown != "off" && model.status?.ready == true
    }

    private func isOwn(_ key: ShellSettingKey) -> Bool {
        guard level == .code, let switchKey = key.switchKey else { return false }
        return api.currentSwitchOrigins.ownKeys.contains(switchKey)
    }
}
