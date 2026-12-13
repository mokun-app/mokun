import SwiftUI

/// The plan-approval card on a plan-mode turn. The Mac runtime marks the
/// answer (`planApproval`) and owns the decision (`resolvePlanApproval`):
/// approve leaves plan mode and admits the proceed turn; request-changes
/// stays in plan mode and sends the feedback.
struct PlanApprovalCard: View {
    let messageId: String

    @EnvironmentObject private var api: CompanionAPI
    @State private var busy = false
    @State private var showingFeedback = false
    @State private var feedback = ""
    @State private var errorText: String?

    private var trimmedFeedback: String {
        feedback.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            HStack(spacing: CompanionSpace.s8) {
                Image(systemName: "list.bullet.clipboard")
                    .foregroundStyle(CompanionTheme.inkSecondary)
                Text("Plan approval")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Spacer(minLength: 0)
                Button { resolve(.approve, feedback: nil) } label: {
                    Label(
                        busy ? String(localized: "Approving…") : String(localized: "Approve plan"),
                        systemImage: "checkmark"
                    )
                        .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                        .padding(.horizontal, CompanionSpace.s10)
                        .padding(.vertical, CompanionSpace.s6)
                        .background(Capsule().fill(CompanionTheme.accentWash))
                        .foregroundStyle(CompanionTheme.accent)
                        .hitTarget()
                }
                .buttonStyle(.plain)
                .disabled(busy)
            }
            Text("Changes are paused until you approve the plan.")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
            if showingFeedback {
                HStack(alignment: .bottom, spacing: CompanionSpace.s8) {
                    TextField("What should change in the plan?", text: $feedback, axis: .vertical)
                        .lineLimit(2...4)
                        .textFieldStyle(.plain)
                        .padding(CompanionSpace.s8)
                        .background(
                            RoundedRectangle(cornerRadius: CompanionRadius.control)
                                .fill(CompanionTheme.panelBackground)
                        )
                    Button { resolve(.requestChanges, feedback: trimmedFeedback) } label: {
                        Text(busy ? String(localized: "Sending…") : String(localized: "Request changes"))
                            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                            .padding(.horizontal, CompanionSpace.s10)
                            .padding(.vertical, CompanionSpace.s6)
                            .background(Capsule().fill(CompanionTheme.chromeFill))
                            .foregroundStyle(CompanionTheme.ink)
                            .hitTarget()
                    }
                    .buttonStyle(.plain)
                    .disabled(busy || trimmedFeedback.isEmpty)
                }
            } else {
                Button("Request changes") { showingFeedback = true }
                    .buttonStyle(.plain)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                    .hitTarget()
                    .disabled(busy)
            }
            if let errorText {
                Text(errorText)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                    .foregroundStyle(CompanionTheme.danger)
            }
        }
        .padding(CompanionSpace.s10)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
    }

    private func resolve(_ decision: PlanApprovalDecision, feedback: String?) {
        guard !busy else { return }
        busy = true
        errorText = nil
        Haptics.send()
        Task {
            let refusal = await api.resolvePlanApproval(
                messageId: messageId, decision: decision, feedback: feedback)
            busy = false
            if let refusal {
                Haptics.warning()
                errorText = refusal == "no_reply"
                    ? String(localized: "The \(HostKind.current.name) did not answer.")
                    : String(localized: "Could not approve the plan (\(refusal)).")
            }
        }
    }
}
