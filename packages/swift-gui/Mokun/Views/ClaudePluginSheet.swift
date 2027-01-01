import SwiftUI

/// One plugin before it is installed, or what a newer version of it changes.
struct ClaudePluginSheet: View {
    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    let opened: ClaudePluginsViewModel.Opened
    @Bindable var model: ClaudePluginsViewModel
    @State private var allowsHooks: Bool
    @State private var showsFiles = false

    init(opened: ClaudePluginsViewModel.Opened, model: ClaudePluginsViewModel) {
        self.opened = opened
        self.model = model
        _allowsHooks = State(initialValue: opened.preview.keepsHooksAllowed)
    }

    private var preview: ClaudePluginPreview { opened.preview }
    private var isCurrent: Bool { preview.existing?.unchanged == true }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if preview.updates == nil, let description = preview.description {
                        Text(description)
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    facts
                    if !preview.filesToReview.isEmpty { files }
                    if preview.isShadowed {
                        settingsNote(String(localized: "Claude Code's copy of this plugin is used instead"))
                    }
                }
                .padding(1)
            }
            .mokunScrollCue()
            .frame(maxHeight: 420)
            .fixedSize(horizontal: false, vertical: true)
            if let problem = model.failure ?? preview.obstacle { ClaudePluginFailure(text: problem) }
            footer
        }
        .padding(24)
        .frame(width: 600)
        .shellSheetBackground()
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).mokunSectionTitle()
            Text(subtitle)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.middle)
        }
    }

    private var title: String {
        guard preview.updates != nil else { return preview.name }
        return preview.version.map { String(localized: "Update \(preview.name) to \($0)?") }
            ?? String(localized: "Update \(preview.name)?")
    }

    private var subtitle: String {
        if let before = preview.updates?.version, let after = preview.version, before != after {
            return "\(before) → \(after) · \(preview.source.place)"
        }
        let commit = preview.source.commit.map { String($0.prefix(7)) } ?? preview.source.ref
        return ClaudePluginsPanel.line(preview.version, "\(preview.source.place) @ \(commit)")
    }

    private var facts: some View {
        SettingsCard {
            if let changes = preview.updates?.changes {
                fact(String(localized: "New"), Self.list(changes.added))
                fact(String(localized: "Changed"), Self.list(changes.changed))
                fact(String(localized: "Removed"), Self.list(changes.removed))
            } else {
                ForEach([ClaudePluginKind.skill, .command, .agent], id: \.self) { fact($0.title, Self.list(preview.names($0))) }
                servers
            }
            if !preview.hooks.isEmpty {
                hookCommands
                SettingsToggleRow(
                    title: String(localized: "Allow hooks"),
                    detail: String(localized: "They run with your permissions, in every project. A changed version asks again."),
                    isOn: $allowsHooks
                )
            }
        }
    }

    @ViewBuilder private var servers: some View {
        let names = preview.names(.mcp)
        if !names.isEmpty {
            row(ClaudePluginKind.mcp.title) {
                Text(Self.list(names)).foregroundStyle(MokunTheme.ink)
                Text("They start only after you trust them.").foregroundStyle(MokunTheme.inkMuted)
                if !preview.serversToSignIn.isEmpty {
                    Text("\(Self.list(preview.serversToSignIn)) may ask you to sign in.").foregroundStyle(MokunTheme.inkMuted)
                }
            }
        }
    }

    private var hookCommands: some View {
        row(ClaudePluginKind.hook.title) {
            if preview.existing?.changes?.hooksChanged == true {
                Text("Changed. They stay off until you allow them.").foregroundStyle(MokunTheme.ink)
            }
            ForEach(Array(preview.hooks.enumerated()), id: \.offset) { index, hook in
                if index == 0 || preview.hooks[index - 1].event != hook.event {
                    Text(hook.moment).foregroundStyle(MokunTheme.ink)
                }
                Text(hook.command)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
            }
        }
    }

    @ViewBuilder private func fact(_ title: String, _ text: String) -> some View {
        if !text.isEmpty { row(title) { Text(text).foregroundStyle(MokunTheme.ink) } }
    }

    private func row<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 16) {
            Text(title)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: 110, alignment: .leading)
            VStack(alignment: .leading, spacing: 4, content: content)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(MokunType.chrome(MokunType.body))
        .frame(minHeight: MokunControlSize.row)
        .accessibilityElement(children: .combine)
    }

    private var files: some View {
        SettingsCard {
            SettingsDisclosureRow(
                title: String(localized: "\(preview.filesToReview.count) files contain commands worth a look"),
                isExpanded: $showsFiles
            ) {
                ForEach(preview.filesToReview, id: \.self) { file in
                    Text(file)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                }
            }
        }
    }

    private var footer: some View {
        HStack(spacing: 10) {
            if model.isWorking { MokunSpinner() }
            Spacer()
            Button(preview.updates == nil ? String(localized: "Cancel") : String(localized: "Not now")) { model.opened = nil }
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button(action) { model.install(opened, allowHooks: allowsHooks, api: api, appState: appState) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(model.isWorking || isCurrent || preview.obstacle != nil)
        }
        .mokunActionRow()
    }

    private var action: String {
        if isCurrent { return String(localized: "Already installed") }
        return preview.updates == nil ? String(localized: "Install") : String(localized: "Update")
    }

    /// The first names, and how many more there are.
    static func list(_ names: [String]) -> String {
        let shown = 3 // the rest of a long list says less than its length
        guard names.count > shown + 1 else { return names.formatted(.list(type: .and)) }
        return String(localized: "\(names.prefix(shown).joined(separator: ", ")) and \(names.count - shown) more")
    }

    /// Changed parts, each kind under its name.
    static func list(_ parts: [ClaudePluginComponent]) -> String {
        ClaudePluginKind.allCases.filter { $0 != .hook }.compactMap { kind in
            let names = parts.filter { $0.kind == kind }.map(\.name)
            return names.isEmpty ? nil : "\(kind.title): \(list(names))"
        }.joined(separator: "\n")
    }
}
