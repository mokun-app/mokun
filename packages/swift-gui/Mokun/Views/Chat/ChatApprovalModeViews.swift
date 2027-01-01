// Chat/ChatApprovalModeViews.swift
// Approval-mode popover rows and the plan-approval card shown on the plan turn.

import SwiftUI

struct ComposerApprovalModePopover: View {
    let selected: ApprovalMode
    let onSelect: (ApprovalMode) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(ApprovalMode.allCases) { mode in
                ComposerPickerRow(
                    selected: mode == selected,
                    icon: mode.systemImage,
                    title: mode.title,
                    subtitle: mode.subtitle
                ) {
                    onSelect(mode)
                }
            }
        }
    }
}

/// Plan mode finished an answer: the runtime marked the turn (`planApproval`)
/// and owns the decision — approve leaves plan mode and admits the proceed
/// turn; request-changes stays in plan mode and sends the feedback.
struct PlanApprovalCard: View {
    let messageId: String

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(\.chatSessionFacts) private var session
    @State private var busy = false
    @State private var showingFeedback = false
    @State private var feedback = ""
    @FocusState private var feedbackFocused: Bool

    private var answerable: Bool { session.answerablePlanMessageId == messageId }

    var body: some View {
        if answerable { card }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                MokunIconTile(systemImage: ApprovalMode.plan.systemImage, size: 28)
                Text("Plan approval")
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Spacer(minLength: 8)
                Button(action: { resolve(.approve, feedback: nil) }) {
                    Label(
                        busy ? String(localized: "Approving…") : String(localized: "Approve plan"),
                        systemImage: "checkmark"
                    )
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                .disabled(busy)
                // Return belongs to the feedback field while it is open.
                .keyboardShortcut(showingFeedback ? nil : KeyboardShortcut(.return, modifiers: []))
            }
            Text("Changes are paused until you approve the plan.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            if showingFeedback {
                HStack(alignment: .bottom, spacing: 8) {
                    TextField(
                        String(localized: "What should change in the plan?"),
                        text: $feedback,
                        axis: .vertical
                    )
                    .lineLimit(2...4)
                    .focused($feedbackFocused)
                    .mokunFocusOnAppear { feedbackFocused = true }
                    .onSubmit(sendFeedback)
                    .padding(8)
                    .background(
                        MokunTheme.chromeRaised.opacity(MokunOpacity.dimmed),
                        in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    )
                    Button(action: sendFeedback) {
                        Text(busy ? String(localized: "Sending…") : String(localized: "Request changes"))
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                    .disabled(busy || trimmedFeedback.isEmpty)
                }
            } else {
                Button(String(localized: "Request changes")) { showingFeedback = true }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                    .disabled(busy)
            }
        }
        .padding(12)
        .background(
            MokunTheme.panelBackground,
            in: RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .stroke(MokunTheme.borderSoft, lineWidth: 1)
        )
    }

    private var trimmedFeedback: String { feedback.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func sendFeedback() {
        guard !trimmedFeedback.isEmpty else { return }
        resolve(.requestChanges, feedback: trimmedFeedback)
    }

    private func resolve(_ decision: PlanApprovalDecision, feedback: String?) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let result = try await apiService.resolvePlanApproval(
                    messageId: messageId,
                    decision: decision,
                    feedback: feedback
                )
                if !result.success {
                    appState.showToast(
                        result.reason ?? String(localized: "Could not approve the plan."),
                        isError: true
                    )
                }
            } catch {
                appState.showToast(
                    String(localized: "Could not approve the plan — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }
}
