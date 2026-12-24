import SwiftUI

/// Settings → Shell & Security: the layered permission rules. Lists the layer
/// files, the rules by decision, ignored allow rules, the default mode and load
/// errors; rules of the user's own layers (user file, project-local file) are
/// added and removed here, every other layer is read-only.
struct PermissionRulesSection: View {
    @Environment(MokunAPIService.self) private var api
    @State private var model = PermissionRulesSettingsModel()

    var body: some View {
        PermissionRulesCard(
            snapshot: model.snapshot,
            isLoading: model.isLoading,
            failure: model.failure,
            onReload: { model.load(api) },
            editor: PermissionRulesEditor(
                draftRule: Binding(get: { model.draftRule }, set: { model.draftRule = $0 }),
                draftDecision: model.draftDecision,
                draftLayer: model.draftLayer,
                blockedReason: model.draftBlockedReason,
                failure: model.editFailure,
                canAdd: model.canAddDraft,
                isSaving: model.isSaving,
                onDecision: { model.draftDecision = $0 },
                onLayer: { model.draftLayer = $0 },
                onAdd: { model.addDraft(api) },
                onRemove: { model.remove($0, api) }
            )
        )
        .task(id: api.isConnected) {
            guard api.isConnected else { return }
            model.load(api)
        }
        .onDisappear { model.cancelPendingWork() }
    }
}

/// The add / remove half of the card; nil renders the card read-only.
struct PermissionRulesEditor {
    var draftRule: Binding<String>
    var draftDecision: PermissionRuleDecision
    var draftLayer: PermissionRuleSource
    var blockedReason: String?
    var failure: String?
    var canAdd: Bool
    var isSaving: Bool
    var onDecision: (PermissionRuleDecision) -> Void
    var onLayer: (PermissionRuleSource) -> Void
    var onAdd: () -> Void
    var onRemove: (PermissionRule) -> Void
}

/// Layout only — `PermissionRulesSettingsModel` owns the flight.
struct PermissionRulesCard: View {
    let snapshot: PermissionRulesSnapshot?
    let isLoading: Bool
    let failure: String?
    let onReload: () -> Void
    var editor: PermissionRulesEditor? = nil

    var body: some View {
        settingsSection(
            SettingsRowLabel.permissionRules.title,
            subtitle: String(localized: "Allow, ask and deny rules from Mokun's permission files and Claude Code settings. Deny wins over ask, ask wins over allow — the order of the rules does not matter.")
        ) {
            SettingsRow(title: summary) {
                HStack(spacing: 8) {
                    if isLoading {
                        MokunSpinner(tint: MokunTheme.accent)
                    }
                    Button(action: onReload) {
                        Label(MokunAction.pageReload.label, systemImage: MokunAction.pageReload.symbol)
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(isLoading)
                }
            }
            settingsNote(String(localized: "Rules of your user file and this project's local file are edited here. Managed, shared project and Claude Code files are read-only — edit them by hand. Only user or managed settings may grant access: allow rules and the default mode in project, local or imported files are ignored."))

            if let failure {
                errorLine(failure)
            }
            if let snapshot {
                ForEach(snapshot.errors, id: \.self) { error in
                    errorLine(error)
                }
                if let mode = snapshot.defaultMode {
                    SettingsRow(title: String(localized: "Default mode")) {
                        Label(mode.title, systemImage: mode.systemImage)
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
            }
        }

        if let snapshot {
            if !snapshot.files.isEmpty {
                settingsSection(String(localized: "Files")) {
                    ForEach(snapshot.files) { file in
                        fileRow(file)
                    }
                }
            }

            if snapshot.rules.isEmpty {
                settingsSection(String(localized: "Rules")) {
                    MokunEmptyState(
                        systemImage: "list.bullet.rectangle",
                        title: "No permission rules",
                        text: "Approvals follow the session's approval mode and the allowed commands above."
                    )
                }
            } else {
                ForEach(PermissionRuleDecision.allCases, id: \.self) { decision in
                    let rules = snapshot.rules(decision)
                    if !rules.isEmpty {
                        settingsSection(String(localized: "\(decision.title) (\(rules.count))", comment: "Permission rules section: decision, rule count")) {
                            ForEach(rules) { rule in
                                ruleRow(rule, decision: decision, removable: snapshot.isRemovable(rule))
                            }
                        }
                    }
                }
            }

            if let editor, !snapshot.editableLayers.isEmpty {
                settingsSection(String(localized: "Add rule")) {
                    addRuleRows(editor, layers: snapshot.editableLayers)
                }
            }

            if !snapshot.ignoredAllowRules.isEmpty {
                settingsSection(
                    String(localized: "Ignored allow rules (\(snapshot.ignoredAllowRules.count))"),
                    subtitle: String(localized: "Found in project or imported files. Only user or managed settings may grant, so these have no effect.")
                ) {
                    ForEach(snapshot.ignoredAllowRules, id: \.self) { raw in
                        HStack(spacing: 10) {
                            MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.control, weight: .semibold)
                                .foregroundStyle(MokunTheme.warning)
                            ruleText(raw)
                                .foregroundStyle(MokunTheme.inkMuted)
                                .strikethrough(true, color: MokunTheme.inkMuted)
                            Spacer(minLength: 0)
                        }
                        .frame(minHeight: MokunControlSize.row)
                    }
                }
            }
        }
    }

    private var summary: String {
        guard let snapshot else {
            return isLoading ? String(localized: "Loading…") : String(localized: "Not loaded")
        }
        let count = snapshot.rules.count
        return count == 0 ? String(localized: "No rules") : String(localized: "\(count) rules")
    }

    private func fileRow(_ file: PermissionRuleFile) -> some View {
        HStack(spacing: 10) {
            Text(file.path)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(file.exists ? MokunTheme.ink : MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.head)
                .textSelection(.enabled)
                .help(file.path)
                .frame(maxWidth: .infinity, alignment: .leading)
            McpScopeBadge(title: file.source.title, tint: sourceTint(file.source))
            Text(file.exists ? String(localized: "status.file.present", defaultValue: "Exists", comment: "Status: the settings file exists") : String(localized: "Not present"))
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(file.exists ? MokunTheme.success : MokunTheme.inkMuted)
                .frame(minWidth: 72, alignment: .trailing)
        }
        .frame(minHeight: MokunControlSize.row)
    }

    private func ruleRow(_ rule: PermissionRule, decision: PermissionRuleDecision, removable: Bool) -> some View {
        HStack(spacing: 10) {
            MokunSymbolImage(name: decision.systemImage, pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(tint(decision))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                ruleText(rule.raw)
                    .foregroundStyle(MokunTheme.ink)
                if rule.kept {
                    Text("No longer in the project's file, still applies on this Mac")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            McpScopeBadge(title: rule.source.title, tint: sourceTint(rule.source))
            if let editor, removable {
                MokunToolbarButton(systemImage: "minus.circle", help: "Remove rule") {
                    editor.onRemove(rule)
                }
                .disabled(editor.isSaving)
            } else if editor != nil {
                MokunSymbolImage(name: "lock.fill", pointSize: MokunIconSize.control, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
                    .help("Read-only — this layer is not edited from Settings")
                    .accessibilityLabel("Read-only rule")
            }
        }
        .frame(minHeight: MokunControlSize.row)
    }

    @ViewBuilder
    private func addRuleRows(_ editor: PermissionRulesEditor, layers: [EditablePermissionLayer]) -> some View {
        SettingsRow(title: String(localized: "Kind")) {
            MokunSegmentedControl(
                segments: PermissionRuleDecision.allCases.map {
                    .init(value: $0, title: .verbatim($0.title), help: "\($0.title) rule")
                },
                selection: editor.draftDecision,
                scale: .settings,
                accessibilityLabel: "Rule kind",
                onSelect: editor.onDecision
            )
        }
        SettingsRow(title: String(localized: "Settings file")) {
            MokunSegmentedControl(
                segments: layers.map {
                    .init(value: $0.source, title: .verbatim($0.source.editTitle), help: "Write to \($0.path)")
                },
                selection: editor.draftLayer,
                scale: .settings,
                accessibilityLabel: "Settings file",
                onSelect: editor.onLayer
            )
        }
        HStack(spacing: 8) {
            TextField("Rule (e.g. Bash(npm test:*), Read(./secrets/**), mcp__github)", text: editor.draftRule)
                .settingsTextFieldChrome()
                .font(MokunType.mono(MokunType.monoCaption))
                .onSubmit { editor.onAdd() }
            if editor.isSaving {
                MokunSpinner(tint: MokunTheme.accent)
            }
            Button("Add", action: editor.onAdd)
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(!editor.canAdd)
        }
        if let reason = editor.blockedReason {
            Label(reason, systemImage: "exclamationmark.triangle")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.warning)
                .fixedSize(horizontal: false, vertical: true)
                .settingsCardRole(.note)
        }
        if let failure = editor.failure {
            errorLine(failure)
                .settingsCardRole(.note)
        }
    }

    private func ruleText(_ raw: String) -> some View {
        Text(raw)
            .font(MokunType.mono(MokunType.monoCaption))
            .lineLimit(2)
            .truncationMode(.middle)
            .textSelection(.enabled)
            .help(raw)
    }

    private func errorLine(_ text: String) -> some View {
        Label(text, systemImage: "exclamationmark.triangle.fill")
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.danger)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func tint(_ decision: PermissionRuleDecision) -> Color {
        switch decision {
        case .deny: return MokunTheme.danger
        case .ask: return MokunTheme.warning
        case .allow: return MokunTheme.success
        }
    }

    /// Granting layers in accent; restricting-only layers muted.
    private func sourceTint(_ source: PermissionRuleSource) -> Color {
        source.mayGrant ? MokunTheme.accent : MokunTheme.inkMuted
    }
}

#Preview("Permission rules") {
    PermissionRulesCard(
        snapshot: PermissionRulesSnapshot.decode(from: [
            "files": [
                ["path": "/Library/Application Support/Mokun/managed-permissions.json", "source": "managed", "exists": false],
                ["path": "~/Library/Application Support/mokun/permissions.json", "source": "user", "exists": true],
                ["path": "/ws/.mokun/permissions.json", "source": "project", "exists": true],
                ["path": "/ws/.claude/settings.json", "source": "claude-import", "exists": true]
            ],
            "editableLayers": [
                ["source": "user", "path": "~/Library/Application Support/mokun/permissions.json", "allowHonored": true],
                ["source": "local", "path": "/ws/.mokun/permissions.local.json", "allowHonored": false]
            ],
            "rules": [
                ["raw": "Read(./secrets/**)", "decision": "deny", "source": "project"],
                ["raw": "Bash(git push:*)", "decision": "ask", "source": "user"],
                ["raw": "Bash(npm test:*)", "decision": "allow", "source": "user"],
                ["raw": "WebFetch(domain:example.com)", "decision": "allow", "source": "managed"]
            ],
            "ignoredAllowRules": ["Bash(rm:*)"],
            "defaultMode": "accept-edits",
            "errors": []
        ] as [String: Any]),
        isLoading: false,
        failure: nil,
        onReload: {},
        editor: PermissionRulesEditor(
            draftRule: .constant("Bash(rm:*)"),
            draftDecision: .allow,
            draftLayer: .local,
            blockedReason: "Allow rules in the project (local) file are ignored — a project cannot grant itself access. Add allow rules to User instead.",
            failure: nil,
            canAdd: false,
            isSaving: false,
            onDecision: { _ in },
            onLayer: { _ in },
            onAdd: {},
            onRemove: { _ in }
        )
    )
    .frame(width: 640)
    .padding()
    .background(MokunTheme.windowBackground)
}
