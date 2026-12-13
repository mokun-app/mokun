import SwiftUI

/// Settings → Shell: skill hooks the user approved for this project, each
/// revocable. Layout only — `SettingsViewModel+SkillHooks` owns the flights.
struct SkillHookApprovalsSection: View {
    let approvals: [SkillHookApproval]
    let isLoading: Bool
    let errorMessage: String?
    let revokingId: String?
    let onRefresh: () -> Void
    let onRevoke: (SkillHookApproval) -> Void

    @State private var pendingRevoke: SkillHookApproval?

    var body: some View {
        settingsSection(
            String(localized: "Approved skill hooks"),
            subtitle: String(localized: "Skills whose hook commands you allowed to run in this project.")
        ) {
            SettingsRow(title: summary) {
                HStack(spacing: 8) {
                    if isLoading {
                        MokunSpinner(tint: MokunTheme.accent)
                    }
                    Button(action: onRefresh) {
                        Label("Refresh", systemImage: "arrow.clockwise")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(isLoading || revokingId != nil)
                }
            }
            settingsNote(String(localized: "Revoking stops the skill's hooks at once and deletes Mokun's pinned copy of the package. The next time the skill is active, Mokun asks again."))

            if let errorMessage {
                Label(errorMessage, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if approvals.isEmpty {
                if errorMessage == nil, !isLoading {
                    MokunEmptyState(
                        systemImage: "checkmark.shield",
                        title: "No skill hooks approved",
                        text: "When an active skill declares hooks, Mokun asks before any of them run."
                    )
                }
            } else {
                ForEach(approvals) { approval in
                    row(approval)
                }
            }
        }
        .mokunAlert(
            .verbatim(pendingRevoke.map { String(localized: "Revoke hooks for \($0.skillId)?") } ?? String(localized: "Revoke hooks for this skill?")), action: .skillHookApprovalRevoke,
            isPresented: Binding(
                get: { pendingRevoke != nil },
                set: { if !$0 { pendingRevoke = nil } }
            ),
            titleVisibility: .visible,
            presenting: pendingRevoke
        ) { approval in
            Button("Revoke", role: .destructive) { onRevoke(approval) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Its hook commands stop running in this project. Mokun asks again the next time the skill is active.")
        }
    }

    private var summary: String {
        let count = approvals.count
        return count == 0 ? String(localized: "None approved") : String(localized: "\(count) skills approved")
    }

    private func row(_ approval: SkillHookApproval) -> some View {
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(approval.skillId)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(approval.sourceDir ?? String(localized: "Package path not recorded yet"))
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(approval.sourceDir ?? "")
                Text("Version \(approval.shortHash)")
                    .font(MokunType.mono(MokunType.badge))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .help(approval.trustHash)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            if revokingId == approval.skillId {
                MokunSpinner(tint: MokunTheme.accent)
            }
            Button {
                pendingRevoke = approval
            } label: {
                Label("Revoke", systemImage: "xmark.shield")
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(revokingId != nil)
            .help("Stop this skill's hooks in this project")
        }
    }
}

#Preview("Approved skill hooks") {
    SkillHookApprovalsSection(
        approvals: (try? PreviewFixtures.decodeSkillHookApprovals()) ?? [],
        isLoading: false,
        errorMessage: nil,
        revokingId: nil,
        onRefresh: {},
        onRevoke: { _ in }
    )
    .frame(width: 640)
    .padding()
    .background(MokunTheme.windowBackground)
}

#Preview("Approved skill hooks — empty") {
    SkillHookApprovalsSection(
        approvals: [],
        isLoading: false,
        errorMessage: nil,
        revokingId: nil,
        onRefresh: {},
        onRevoke: { _ in }
    )
    .frame(width: 640)
    .padding()
    .background(MokunTheme.windowBackground)
}
