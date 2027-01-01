import SwiftUI

/// "Hooks" of a code project: every command that runs on its own at a point of the agent's work, under the file,
/// plugin or skill that declares it. Here the user allows what is new and switches single hooks, or all, off.
struct ProjectHooksPage: View {
    @Environment(MokunAPIService.self) private var api
    @State private var model: SettingsViewModel
    @State private var isEditing = false
    @State private var pendingRevoke: SkillHookApproval?

    /// A ready-made model is for previews and snapshots.
    init(model: SettingsViewModel = SettingsViewModel()) {
        _model = State(initialValue: model)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
            if let hooks = model.projectHooks {
                settingsSection(String(localized: "Hooks")) { mainSwitch(hooks) }
                // The project's own group stays without hooks: it is where the first one is written.
                if !hooks.sources.contains(where: { $0.kind == "project" }) {
                    settingsSection(String(localized: "Project")) { editRow }
                }
                ForEach(hooks.sources) { group($0, isOn: hooks.enabled) }
                if !model.skillHookApprovals.isEmpty {
                    settingsSection(String(localized: "Skills")) {
                        ForEach(model.skillHookApprovals) { skillRow($0) }
                    }
                }
                if let note = hooks.skippedNote { settingsNote(note) }
            } else if model.projectHooksError == nil {
                MokunSpinner().frame(maxWidth: .infinity).padding(.vertical, 16)
            }
            ForEach([model.projectHooksError, model.skillHookApprovalsError].compactMap { $0 }, id: \.self) { failure in
                MokunNoticeCard(tone: .danger) { MokunNoticeText(failure) }
            }
        }
        .task(id: api.isConnected) {
            guard api.isConnected else { return }
            async let hooks: Void = model.reloadHooks(apiService: api)
            async let approvals: Void = model.reloadSkillHookApprovals(client: api)
            _ = await (hooks, approvals)
        }
        .onDisappear { model.cancelPendingWork() }
        .mokunSheet(isPresented: $isEditing) {
            ProjectHooksEditorSheet(model: model) { isEditing = false }
        }
        .mokunAlert(
            .verbatim(pendingRevoke.map { String(localized: "Revoke hooks for \($0.skillId)?") } ?? ""), action: .skillHookApprovalRevoke,
            isPresented: Binding(get: { pendingRevoke != nil }, set: { if !$0 { pendingRevoke = nil } }),
            titleVisibility: .visible,
            presenting: pendingRevoke
        ) { approval in
            Button("Revoke", role: .destructive) { Task { await model.revokeSkillHookApproval(approval, client: api) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Its hook commands stop running in this project. Mokun asks again the next time the skill is active.")
        }
    }

    private func mainSwitch(_ hooks: ProjectHooksPayload) -> some View {
        SettingsToggleRow(
            title: String(localized: "Run hooks in this project"),
            detail: String(localized: "Commands that run on their own while the agent works, such as a check before every shell command."),
            isOn: Binding(get: { hooks.enabled }, set: { set(nil, on: $0) }),
            isEnabled: !model.hookAnswerPending
        )
    }

    private func group(_ source: ProjectHookSource, isOn: Bool) -> some View {
        settingsSection(source.title, subtitle: source.kind == "project" ? nil : (source.path as NSString).abbreviatingWithTildeInPath) {
            if source.hash != nil {
                Button("Allow hooks") { Task { await model.allowHooks(of: source, apiService: api) } }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                    .disabled(model.hookAnswerPending)
            }
        } content: {
            if let note = source.note {
                Text(note)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.warning)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(source.hooks) { row($0, of: source, isOn: isOn) }
            if source.kind == "project" { editRow }
        }
    }

    private func row(_ hook: ProjectHook, of source: ProjectHookSource, isOn: Bool) -> some View {
        let runs = source.runs && hook.on && (isOn || !source.canSwitch)
        return HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 2) {
                Text([hook.moment, hook.matcher].compactMap { $0 }.joined(separator: " · "))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .help(hook.matcher ?? hook.moment)
                Text(hook.command)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(runs ? MokunTheme.ink : MokunTheme.inkMuted)
                    .lineLimit(source.runs ? 1 : nil)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
                    .help(hook.command)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            // Before the user allowed them nothing here runs, so no switch reads as on.
            if source.canSwitch, source.runs {
                Toggle(hook.command, isOn: Binding(get: { hook.on }, set: { set(hook, on: $0) }))
                    .labelsHidden()
                    .toggleStyle(.mokunSwitch)
                    .disabled(!isOn || model.hookAnswerPending)
                    .opacity(isOn ? 1 : 0.55)
            }
        }
        .frame(minHeight: MokunControlSize.row)
    }

    private var editRow: some View {
        Button("Edit as JSON…") { isEditing = true }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .frame(maxWidth: .infinity, minHeight: MokunControlSize.row, alignment: .leading)
    }

    private func skillRow(_ approval: SkillHookApproval) -> some View {
        HStack(spacing: 12) {
            Text(approval.skillId)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .help(approval.sourceDir ?? approval.skillId)
                .frame(maxWidth: .infinity, alignment: .leading)
            if model.skillHookRevokingId == approval.skillId {
                MokunSpinner(size: .mini)
            } else {
                MokunToolbarButton(systemImage: "xmark", help: "Stop this skill's hooks in this project") { pendingRevoke = approval }
                    .disabled(model.skillHookRevokingId != nil)
            }
        }
        .frame(minHeight: MokunControlSize.row)
    }

    private func set(_ hook: ProjectHook?, on: Bool) {
        Task { await model.switchHook(hook, on: on, apiService: api) }
    }
}
