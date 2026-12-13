import SwiftUI

/// Skills → Plugins: install a Claude Code plugin from a GitHub URL without
/// Claude Code. Preview first (components + warnings), install only on confirm.
/// Plugins Claude Code installed itself keep loading as before.
struct ClaudePluginsPanel: View {
    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @State private var model = ClaudePluginsViewModel()

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            urlRow
            if let failure = model.failure {
                Text(failure)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let preview = model.preview {
                previewCard(preview)
            }
            installedList
        }
        .task { model.load(api) }
        .onDisappear { model.cancelPendingWork() }
    }

    private var urlRow: some View {
        HStack(spacing: 8) {
            TextField("https://github.com/owner/repo/tree/main/plugins/name", text: $model.url)
                .textFieldStyle(.plain)
                .settingsTextFieldChrome()
                .onSubmit { model.previewPlugin(api) }
            Button("Preview") { model.previewPlugin(api) }
                .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                .disabled(model.isWorking || model.trimmedURL.isEmpty)
            if model.isWorking { MokunSpinner() }
        }
    }

    private func previewCard(_ preview: ClaudePluginPreview) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(preview.name)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                if let version = preview.version {
                    Text(version)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Spacer(minLength: 8)
                Text(Self.sourceLine(preview.source))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let description = preview.description {
                Text(description)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            ForEach(preview.components, id: \.self) { component in
                Label("\(Self.kindLabel(component.kind)): \(component.name)", systemImage: Self.kindIcon(component.kind))
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
            }
            ForEach(preview.warnings, id: \.self) { warning in
                Label(warning.message, systemImage: "exclamationmark.triangle")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.warning)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 8) {
                Spacer()
                Button("Cancel") { model.clearPreview() }
                    .buttonStyle(MokunSecondaryButtonStyle())
                Button(preview.existing?.unchanged == true ? String(localized: "Already installed") : String(localized: "Install plugin")) {
                    model.install(api, appState: appState)
                }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(model.isWorking || preview.existing?.unchanged == true)
            }
            .mokunActionRow()
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
    }

    @ViewBuilder
    private var installedList: some View {
        if model.plugins.isEmpty {
            MokunEmptyState(
                systemImage: "puzzlepiece.extension",
                title: "No plugins installed by Mokun",
                text: "Paste a GitHub link to a Claude Code plugin above. Plugins you installed in Claude Code load on their own."
            )
        } else {
            ForEach(model.plugins) { plugin in
                HStack(spacing: 10) {
                    MokunIconTile(systemImage: "puzzlepiece.extension")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(plugin.name + (plugin.version.map { " \($0)" } ?? ""))
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Text(plugin.active ? Self.sourceLine(plugin.source) : String(localized: "Claude Code's copy of this plugin is used instead"))
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                    Spacer(minLength: 8)
                    Button {
                        model.uninstall(plugin, api: api, appState: appState)
                    } label: {
                        Text("Uninstall").foregroundStyle(MokunTheme.danger)
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .disabled(model.isWorking)
                }
            }
        }
    }

    static func sourceLine(_ source: ClaudePluginSource) -> String {
        let at = source.commit.map { String($0.prefix(7)) } ?? source.ref
        let dir = source.dir.isEmpty ? "" : "/\(source.dir)"
        return "\(source.owner)/\(source.repo)\(dir) @ \(at)"
    }

    static func kindLabel(_ kind: String) -> String {
        switch kind {
        case "skill": return String(localized: "Skill", comment: "Plugin component kind")
        case "command": return String(localized: "Command", comment: "Plugin component kind")
        case "agent": return String(localized: "Sub-agent", comment: "Plugin component kind")
        case "hook": return String(localized: "Hooks", comment: "Plugin component kind")
        case "mcp": return String(localized: "MCP server", comment: "Plugin component kind")
        default: return String(localized: "Component", comment: "Plugin component kind of a type this app version does not know")
        }
    }

    static func kindIcon(_ kind: String) -> String {
        switch kind {
        case "skill": return MokunSymbol.skill
        case "command": return "slash.circle"
        case "agent": return "person.crop.circle"
        case "hook": return "bolt"
        case "mcp": return "server.rack"
        default: return "puzzlepiece.extension"
        }
    }
}
