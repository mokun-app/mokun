import SwiftUI
import AppKit
import UniformTypeIdentifiers

/// Settings → Backup: share skills, commands, agents, MCP servers (no secrets)
/// and optionally hooks as one `.mokun-setup` file, or import one after a preview.
struct ShareSetupSettingsSection: View {
    @Environment(MokunAPIService.self) private var api
    @State private var model = ShareSetupViewModel()

    static var bundleType: UTType { UTType(filenameExtension: "mokun-setup") ?? .zip }

    var body: some View {
        settingsSection(String(localized: "Share setup")) {
            SettingsRow(
                title: String(localized: "Skills, commands, sub-agents and connectors"),
                detail: String(localized: "Pass them to someone else — without your keys. Secrets are checked before the file is written: connector keys and tokens never travel, anything else that looks secret is up to you. Imported hooks and connectors stay off until you approve them.")
            ) {
                HStack(spacing: 8) {
                    Button("Export setup…") { model.beginExport(api) }
                        .buttonStyle(MokunSecondaryButtonStyle())
                    Button("Import setup…") { presentImport() }
                        .buttonStyle(MokunSecondaryButtonStyle())
                }
                .disabled(model.isWorking)
            }
        }
        .mokunSheet(isPresented: $model.showingExport) {
            ShareSetupExportSheet(model: model, onClose: { model.showingExport = false })
        }
        .mokunSheet(isPresented: $model.showingImport) {
            ShareSetupImportSheet(model: model, onClose: { model.showingImport = false })
        }
        .onDisappear { model.cancelPendingWork() }
    }

    private func presentImport() {
        let panel = NSOpenPanel()
        panel.title = String(localized: "Import a Mokun setup")
        panel.allowedContentTypes = [Self.bundleType, .zip]
        panel.allowsMultipleSelection = false
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            model.beginImport(from: url, api: api)
        }
    }
}

/// One tickable row: name, optional detail.
private struct SetupPickRow: View {
    let title: String
    var detail: String? = nil
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) {
            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                if let detail, !detail.isEmpty {
                    Text(detail)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(2)
                        .truncationMode(.middle)
                }
            }
        }
        .toggleStyle(.mokunCheckbox)
    }
}

@MainActor private func setupGroupTitle(_ text: String) -> some View {
    Text(text)
        .mokunSectionLabel()
}

private func membership(_ set: Binding<Set<String>>, _ key: String) -> Binding<Bool> {
    Binding(
        get: { set.wrappedValue.contains(key) },
        set: { on in
            if on { set.wrappedValue.insert(key) } else { set.wrappedValue.remove(key) }
        }
    )
}

struct ShareSetupExportSheet: View {
    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @Bindable var model: ShareSetupViewModel
    let onClose: () -> Void

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "square.and.arrow.up",
            title: String(localized: "Export setup"),
            subtitle: model.findings.isEmpty ? String(localized: "Choose what to share") : String(localized: "Review possible secrets")
        ) {
            if model.decisionFindings.isEmpty {
                picker
            } else {
                findingsList
            }
            if let failure = model.failure {
                Text(failure)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        } footer: {
            if model.isWorking { MokunSpinner() }
            Spacer()
            Button("Cancel", action: onClose)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button(model.exportDestination == nil ? String(localized: "Export…") : MokunAction.designExport.text()) { exportAction() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(model.isWorking || !model.hasSelection || model.undecidedCount > 0)
        }
    }

    @ViewBuilder
    private var picker: some View {
        let candidates = model.candidates
        if candidates.skills.isEmpty && candidates.commands.isEmpty && candidates.agents.isEmpty
            && candidates.mcpServers.isEmpty && candidates.hooks == nil {
            MokunEmptyState(
                systemImage: "tray",
                title: .verbatim(model.isWorking ? String(localized: "Loading…") : String(localized: "Nothing to share yet")),
                text: "Your own skills, command files, sub-agents, connectors and hooks show up here."
            )
        }
        if !candidates.skills.isEmpty {
            setupGroupTitle(String(localized: "Skills"))
            ForEach(candidates.skills) { skill in
                SetupPickRow(title: skill.name, detail: skill.description, isOn: membership($model.selectedSkills, skill.id))
            }
        }
        if !candidates.commands.isEmpty {
            setupGroupTitle(String(localized: "Commands"))
            ForEach(candidates.commands) { command in
                SetupPickRow(title: "/\(command.name)", isOn: membership($model.selectedCommands, command.name))
            }
        }
        if !candidates.agents.isEmpty {
            setupGroupTitle(String(localized: "Sub-agents"))
            ForEach(candidates.agents) { agent in
                SetupPickRow(title: agent.name, isOn: membership($model.selectedAgents, agent.name))
            }
        }
        if !candidates.mcpServers.isEmpty {
            setupGroupTitle(String(localized: "Connectors"))
            ForEach(candidates.mcpServers) { server in
                SetupPickRow(
                    title: server.name,
                    detail: server.url ?? server.command,
                    isOn: membership($model.selectedMcpServers, server.name)
                )
            }
        }
        if let hooks = candidates.hooks {
            setupGroupTitle(String(localized: "Hooks"))
            SetupPickRow(
                title: String(localized: "\(hooks.commandCount) hook commands"),
                detail: String(localized: "The receiver has to approve them before they run."),
                isOn: $model.includeHooks
            )
        }
    }

    @ViewBuilder
    private var findingsList: some View {
        if !model.decisionFindings.isEmpty {
            Text("These look like they contain a secret. Choose for each one whether it goes into the file.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            ForEach(model.decisionFindings) { finding in
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(finding.itemName.isEmpty ? finding.kind : finding.itemName) · \(finding.location)")
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Text(finding.message)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    Spacer(minLength: 8)
                    MokunSegmentedControl(
                        segments: [
                            .init(value: "exclude", title: "Leave out", help: "Leave it out of the file"),
                            .init(value: "include", title: "Include", help: "Put it into the file as it is")
                        ],
                        selection: model.decisions[finding.id] ?? "",
                        accessibilityLabel: "Decision for \(finding.location)",
                        onSelect: { model.decisions[finding.id] = $0 }
                    )
                }
            }
        }
        if !model.blockedFindings.isEmpty {
            setupGroupTitle(String(localized: "Always left out"))
            ForEach(model.blockedFindings) { finding in
                Label(finding.message, systemImage: "key.slash")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }

    private func exportAction() {
        if let destination = model.exportDestination {
            model.export(to: destination, api: api, appState: appState)
            return
        }
        let panel = NSSavePanel()
        panel.title = String(localized: "Export Mokun setup")
        panel.allowedContentTypes = [ShareSetupSettingsSection.bundleType]
        panel.nameFieldStringValue = "my-mokun-setup.mokun-setup"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            model.export(to: url, api: api, appState: appState)
        }
    }
}

struct ShareSetupImportSheet: View {
    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @Bindable var model: ShareSetupViewModel
    let onClose: () -> Void

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "square.and.arrow.down",
            title: model.preview?.name ?? String(localized: "Import setup"),
            subtitle: model.previewURL?.lastPathComponent
        ) {
            if let preview = model.preview {
                if preview.items.isEmpty {
                    MokunEmptyState(systemImage: "tray", title: "Empty setup", text: "This file carries nothing to import.")
                }
                ForEach(preview.items) { item in
                    itemRow(item)
                }
            } else if model.failure == nil {
                MokunSpinner()
            }
            if let failure = model.failure {
                Text(failure)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        } footer: {
            if model.isWorking { MokunSpinner() }
            Spacer()
            Button("Cancel", action: onClose)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button("Import") { model.confirmImport(api: api, appState: appState) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(model.isWorking || model.preview == nil)
        }
    }

    private func itemRow(_ item: SetupPreviewItem) -> some View {
        let included = Binding(
            get: { !model.skipped.contains(item.id) },
            set: { on in
                if on { model.skipped.remove(item.id) } else { model.skipped.insert(item.id) }
            }
        )
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                SetupPickRow(title: "\(Self.kindLabel(item.kind)) · \(item.name)", detail: item.detail, isOn: included)
                    .disabled(item.status == "unchanged")
                Spacer(minLength: 8)
                Text(Self.statusLabel(item.status))
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(item.status == "conflict" ? MokunTheme.warning : MokunTheme.inkMuted)
            }
            if item.status == "conflict" {
                Toggle("Replace my version", isOn: membership($model.replaced, item.id))
                    .toggleStyle(.mokunCheckbox)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .padding(.leading, 24)
            }
            ForEach(item.warnings, id: \.self) { warning in
                Label(warning, systemImage: "exclamationmark.triangle")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.leading, 24)
            }
        }
    }

    static func kindLabel(_ kind: String) -> String {
        switch kind {
        case "skill": return String(localized: "Skill")
        case "command": return String(localized: "Command", comment: "Setup item kind: a slash-command file")
        case "agent": return String(localized: "Sub-agent")
        case "mcp": return String(localized: "MCP server")
        default: return String(localized: "Hooks")
        }
    }

    static func statusLabel(_ status: String) -> String {
        switch status {
        case "unchanged": return String(localized: "Already here")
        case "conflict": return String(localized: "Differs from yours")
        default: return String(localized: "New", comment: "Setup import item status: not on this Mac yet")
        }
    }
}
