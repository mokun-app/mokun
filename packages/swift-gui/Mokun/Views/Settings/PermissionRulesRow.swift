import SwiftUI

/// "Permission rules" of one level: collapsed to their number, opened to one line per rule and a field to add one.
/// Layout only — `PermissionRulesSettingsModel` owns the flight.
struct PermissionRulesRow: View {
    @Environment(MokunAPIService.self) private var api
    @State private var model: PermissionRulesSettingsModel
    @State private var isExpanded: Bool

    init(level: ShellSecurityLevel, model: PermissionRulesSettingsModel? = nil, isExpanded: Bool = false) {
        _model = State(initialValue: model ?? PermissionRulesSettingsModel(level: level))
        _isExpanded = State(initialValue: isExpanded)
    }

    private var count: Int { model.shownRules.count + model.ignoredRules.count }

    var body: some View {
        SettingsDisclosureRow(
            title: SettingsRowLabel.permissionRules.title,
            value: count > 0 ? count.formatted() : nil,
            isExpanded: $isExpanded
        ) {
            if model.level == .app, let mode = model.snapshot?.defaultMode {
                SettingsRow(title: String(localized: "Default mode")) {
                    Label(mode.title, systemImage: mode.systemImage)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            ForEach(model.shownRules) { ruleRow($0) }
            ForEach(model.ignoredRules, id: \.self) { ignoredRow($0) }
            if !model.draftDecisions.isEmpty { addRow }
            Text("Deny wins over ask, ask wins over allow.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .task(id: api.isConnected) { if api.isConnected { model.load(api) } }
        .onDisappear { model.cancelPendingWork() }
        // A broken file matters while the row is closed too.
        ForEach((model.snapshot?.errors ?? []) + [model.failure, model.editFailure].compactMap { $0 }, id: \.self) { error in
            Label(error, systemImage: "exclamationmark.triangle.fill")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
                .settingsCardRole(.note)
        }
    }

    private func ruleRow(_ rule: PermissionRule) -> some View {
        line(rule.decision.title, raw: rule.raw, note: rule.kept
            ? String(localized: "No longer in its file, still applies on this Mac")
            : rule.source == model.editedLayer ? nil : rule.source.title, path: model.snapshot?.path(of: rule.source)) {
            if model.snapshot?.isRemovable(rule) == true {
                MokunToolbarButton(systemImage: "xmark", help: "Remove rule") { model.remove(rule, api) }
                    .disabled(model.isSaving)
            } else {
                MokunSymbolImage(name: "lock", pointSize: MokunIconSize.caption, weight: .medium)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
                    .help("Edited in its own file")
                    .accessibilityLabel("Read-only rule")
            }
        }
    }

    private func ignoredRow(_ raw: String) -> some View {
        line(PermissionRuleDecision.allow.title, raw: raw, note: String(localized: "No effect: only the app can allow"), path: nil) {
            MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.caption, weight: .medium)
                .foregroundStyle(MokunTheme.warning)
                .frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
                .accessibilityHidden(true)
        }
    }

    private func line(
        _ decision: String, raw: String, note: String?, path: String?, @ViewBuilder trailing: () -> some View
    ) -> some View {
        HStack(spacing: 12) {
            Text(decision)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(minWidth: 64, alignment: .leading)
            Text(raw)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(2)
                .truncationMode(.middle)
                .textSelection(.enabled)
                .help(raw)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let note {
                Text(note)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .help(path ?? note)
            }
            trailing()
        }
    }

    private var addRow: some View {
        HStack(spacing: 8) {
            SettingsMenuButton(
                label: String(localized: "Kind"),
                selection: $model.draftDecision,
                options: model.draftDecisions.map { SettingsSegmentOption(value: $0, label: $0.title) }
            )
            TextField("Rule, e.g. Bash(git push:*) or Read(./secrets/**)", text: $model.draftRule)
                .settingsTextFieldChrome()
                .font(MokunType.mono(MokunType.monoCaption))
                .onSubmit { model.addDraft(api) }
            Button("Add") { model.addDraft(api) }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(!model.canAddDraft)
        }
    }
}
