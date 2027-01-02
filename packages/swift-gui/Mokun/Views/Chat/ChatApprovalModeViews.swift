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
    let steps: [PlanStep]

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(\.chatSessionFacts) private var session
    @State private var busy = false
    @State private var showingFeedback = false
    @State private var feedback = ""
    @State private var leftOut: Set<String> = []
    @State private var isArmed = false
    @FocusState private var feedbackFocused: Bool

    /// Return belongs to the feedback field while it is open, and to the message once one is typed.
    private var returnApproves: Bool { !showingFeedback && !busy }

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
                    HStack(spacing: 6) {
                        Label(busy ? String(localized: "Approving…") : approveLabel, systemImage: "checkmark")
                        if returnApproves {
                            Text(verbatim: "⏎").font(MokunType.chrome(MokunType.caption)).opacity(MokunOpacity.strong)
                                .accessibilityHidden(true)
                        }
                    }
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                .disabled(busy || (!steps.isEmpty && takenCount == 0))
                .keyboardShortcut(returnApproves && isArmed ? KeyboardShortcut(.return, modifiers: []) : nil)
            }
            Text("Changes are paused until you approve the plan.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            if !steps.isEmpty { stepList }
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
        .task { isArmed = await MokunKeyArming.waitUntilArmed() }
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

    private var takenCount: Int { steps.count { !leftOut.contains($0.id) } }

    private var approveLabel: String {
        takenCount == steps.count
            ? String(localized: "Approve plan")
            : String(localized: "Approve \(takenCount) of \(steps.count) steps")
    }

    /// The plan's steps, all ticked at first; an unticked one is left out.
    private var stepList: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Untick a step to leave it out.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
            ForEach(steps) { step in
                let isTaken = Binding(
                    get: { !leftOut.contains(step.id) },
                    set: { if $0 { leftOut.remove(step.id) } else { leftOut.insert(step.id) } }
                )
                Toggle(isOn: isTaken) {
                    Text(verbatim: step.title)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(isTaken.wrappedValue ? MokunTheme.ink : MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .toggleStyle(.mokunCheckbox)
            }
        }
        .disabled(busy)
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
                    feedback: feedback,
                    leaveOut: decision == .approve ? leftOut.sorted() : []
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
