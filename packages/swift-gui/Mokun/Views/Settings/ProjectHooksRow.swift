import SwiftUI

/// "Hooks" of a code project: every command that runs on its own at a point of the agent's work, whoever declared
/// it, with the way to take a skill's consent back and to edit the project's own as JSON.
struct ProjectHooksRow: View {
    @Environment(MokunAPIService.self) private var api
    @State private var model: SettingsViewModel
    @State private var isExpanded: Bool
    @State private var isEditing = false
    @State private var pendingRevoke: SkillHookApproval?

    init(model: SettingsViewModel = SettingsViewModel(), isExpanded: Bool = false) {
        _model = State(initialValue: model)
        _isExpanded = State(initialValue: isExpanded)
    }

    /// A file without hooks is neither approved nor waiting for it; the runtime then sends a template to fill in.
    private var project: [ProjectHookEntry] {
        guard model.projectHooksAreTrusted || model.projectHooksTrustNote != nil else { return [] }
        return ProjectHookEntry.entries(json: model.hooksJson)
    }
    private var imported: [ProjectHookEntry] { ProjectHookEntry.entries(json: model.importedHooks?.json ?? "") }

    private var activeCount: Int {
        (model.projectHooksAreTrusted ? project.count : 0)
            + (model.importedHooks?.isTrusted == true ? imported.count : 0)
            + model.skillHookApprovals.count
    }

    /// What the closed row says: waiting for the user comes before what already runs.
    private var summary: String? {
        if model.importedHooks?.needsApproval == true { return String(localized: "Not approved") }
        return activeCount > 0 ? String(localized: "\(activeCount) active", comment: "How many hooks run") : nil
    }

    var body: some View {
        SettingsDisclosureRow(
            title: String(localized: "Hooks"),
            value: summary,
            isExpanded: $isExpanded
        ) {
            ForEach(project) { line($0, origin: String(localized: "Project"), isActive: model.projectHooksAreTrusted) }
            ForEach(model.skillHookApprovals) { skillLine($0) }
            ForEach(imported) { line($0, origin: "Claude Code", isActive: model.importedHooks?.isTrusted == true) }
            ForEach(notes, id: \.self) { note in
                Text(note)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let error = model.skillHookApprovalsError {
                Text(error)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 8) {
                if model.importedHooks?.needsApproval == true {
                    Button("Review and approve…") { isEditing = true }
                        .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                }
                Button("Edit project hooks as JSON…") { isEditing = true }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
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

    /// Why listed hooks do not run; the JSON sheet is where they are approved.
    private var notes: [String] {
        [
            project.isEmpty ? nil : model.projectHooksTrustNote,
            imported.isEmpty ? nil : model.importedHooks?.trustNote,
            model.importedHooks?.skippedNote
        ].compactMap { $0 }
    }

    private func line(_ hook: ProjectHookEntry, origin: String, isActive: Bool) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(hook.moment)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                Text(hook.command)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(isActive ? MokunTheme.ink : MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(hook.command)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            originText(origin)
        }
    }

    private func skillLine(_ approval: SkillHookApproval) -> some View {
        HStack(spacing: 12) {
            Text(approval.skillId)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .help(approval.sourceDir ?? approval.skillId)
                .frame(maxWidth: .infinity, alignment: .leading)
            originText(String(localized: "Skill"))
            if model.skillHookRevokingId == approval.skillId {
                MokunSpinner(size: .mini)
            } else {
                MokunToolbarButton(systemImage: "xmark", help: "Stop this skill's hooks in this project") { pendingRevoke = approval }
                    .disabled(model.skillHookRevokingId != nil)
            }
        }
    }

    private func originText(_ origin: String) -> some View {
        Text(origin).font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkMuted)
    }
}
