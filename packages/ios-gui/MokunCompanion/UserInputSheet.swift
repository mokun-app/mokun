import MokunGUIKit
import SwiftUI

/// Blocking `pendingUserInput` prompt. Mirrors the Mac composer card: a single question answers on a
/// tap (or ticks into a multi-select answer sent with one button); a questionnaire of several steps
/// shows "2/3", keeps each choice until the person moves on, and walks back and forth with the
/// buttons at the bottom, sending every answer at the end. The runtime holds the walk, so the sheet
/// re-renders in place and a step the person returns to shows its earlier answer.
struct UserInputSheet: View {
    let request: PendingUserInput
    /// An answer is in flight: every control waits for it.
    var busy = false
    /// Why the last answer did not go through.
    var failure: String?
    /// An answer; `move` is set in a walked questionnaire (next step, or send them all).
    let onSubmit: (_ submission: UserInputSubmission, _ move: UserInputMove?) -> Void
    let onBack: () -> Void
    let onCancel: () -> Void

    @State private var freeformAnswer = ""
    @State private var selectedOptionIds: Set<String> = []

    private var presentation: UserInputStepPresentation { request.presentation }

    private var choices: [UserInputChoice] {
        (request.options ?? []).map { UserInputChoice(id: $0.id, label: $0.label) }
    }

    /// Ticked options plus the typed text on a multi-select step; the typed text alone otherwise.
    private var pendingSubmission: UserInputSubmission? {
        guard presentation.isMultiSelect else { return UserInputAnswerComposer.typed(freeformAnswer) }
        return UserInputAnswerComposer.multi(options: choices, selected: selectedOptionIds, text: freeformAnswer)
    }

    /// What the forward button of a walked step sends: the chosen option, the ticked ones or the text.
    private var stepSubmission: UserInputSubmission? {
        UserInputAnswerComposer.stepAnswer(
            options: choices, selected: selectedOptionIds, text: freeformAnswer,
            multiSelect: presentation.isMultiSelect)
    }

    /// A new step starts empty, or with the answer the person gave it before.
    private func resetAnswer() {
        let restored = request.answered?.restored
        freeformAnswer = restored?.text ?? ""
        selectedOptionIds = restored?.selected ?? []
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: CompanionSpace.s14) {
                    Text(request.question ?? String(localized: "Mokun needs your input"))
                        .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                        .foregroundStyle(CompanionTheme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                    if let reason = request.reason, !reason.isEmpty {
                        Text(reason)
                            .companionFont(CompanionTheme.chrome(CompanionType.body))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let hint = presentation.fallbackHint {
                        Text(hint)
                            .companionFont(CompanionTheme.chrome(CompanionType.caption))
                            .foregroundStyle(CompanionTheme.inkMuted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if presentation.showsOptions {
                        VStack(spacing: CompanionSpace.s8) {
                            ForEach(request.options ?? []) { option in
                                optionRow(option)
                            }
                        }
                    }
                    if presentation.walksSteps {
                        if presentation.showsFreeformField { answerField }
                        if presentation.isLastStep { sendAllButton }
                    } else if presentation.showsAnswerRow {
                        answerRow
                    }
                    if let failure {
                        Text(failure)
                            .companionFont(CompanionTheme.chrome(CompanionType.caption))
                            .foregroundStyle(CompanionTheme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.horizontal, CompanionSpace.s20)
                .padding(.vertical, CompanionSpace.s16)
            }
            .companionBackground()
            .navigationTitle("Input Needed")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { onCancel() }
                        .disabled(busy)
                }
                if presentation.walksSteps {
                    ToolbarItem(placement: .topBarTrailing) { stepStepper }
                }
            }
        }
        .onAppear(perform: resetAnswer)
        .onChange(of: request.stepIndex) { _, _ in resetAnswer() }
        .onChange(of: request.question) { _, _ in resetAnswer() }
    }

    private func optionRow(_ option: PendingUserInputOption) -> some View {
        let isSelected = selectedOptionIds.contains(option.id)
        return Button {
            if presentation.isMultiSelect {
                selectedOptionIds = UserInputAnswerComposer.toggled(selectedOptionIds, option.id)
            } else if presentation.walksSteps {
                // A pick on an earlier step answers it and moves on, as a tap answers a single question;
                // the last step keeps the pick until Send, so the person can still change it.
                Haptics.selection()
                selectedOptionIds = [option.id]
                if !presentation.isLastStep, !busy {
                    onSubmit(UserInputAnswerComposer.single(UserInputChoice(id: option.id, label: option.label)), .next)
                }
            } else {
                onSubmit(UserInputAnswerComposer.single(UserInputChoice(id: option.id, label: option.label)), nil)
            }
        } label: {
            HStack(alignment: .top, spacing: CompanionSpace.s10) {
                // A single choice answers on tap: the row is the button, so it carries no mark. Only a
                // multiple choice shows what is ticked, as on the Mac.
                if presentation.isMultiSelect {
                    Image(systemName: isSelected ? "checkmark.square.fill" : "square")
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                        .foregroundStyle(isSelected ? CompanionTheme.ink : CompanionTheme.inkMuted)
                        .padding(.top, CompanionSpace.s1)
                }
                VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                    Text(option.label)
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                        .foregroundStyle(CompanionTheme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let description = option.description, !description.isEmpty {
                        Text(description)
                            .companionFont(CompanionTheme.chrome(CompanionType.label))
                            .foregroundStyle(CompanionTheme.inkMuted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, CompanionSpace.s14)
            .padding(.vertical, CompanionSpace.s12)
            // With no mark on a pick-one row, the chosen row is told by its accent edge and tint.
            .background(
                RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                    .fill(isSelected ? CompanionTheme.accentFill.opacity(CompanionOpacity.tint) : CompanionTheme.panelMuted)
            )
            .overlay(
                RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                    .stroke(isSelected ? CompanionTheme.accentFill : CompanionTheme.borderSoft, lineWidth: isSelected ? 1.5 : 1)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var answerField: some View {
        TextField(request.placeholder ?? String(localized: "Type your answer…"), text: $freeformAnswer, axis: .vertical)
            .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
            .lineLimit(1...5)
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.vertical, CompanionSpace.s10)
            .background(
                RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                    .fill(CompanionTheme.chromeRaised)
            )
            .submitLabel(presentation.walksSteps ? .next : .send)
            .onSubmit(presentation.walksSteps ? moveForward : submitPending)
    }

    /// "‹ 2/3 ›" in the title bar: icon-only steps back and forward. Forward records the step's answer and
    /// shows the next question; it waits for an answer and stops at the last question, whose Send
    /// sends them all.
    private var stepStepper: some View {
        HStack(spacing: CompanionSpace.s4) {
            stepperButton("chevron.left", label: String(localized: "Previous question"),
                          enabled: !presentation.isFirstStep, action: onBack)
            Text(presentation.progressLabel ?? "")
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(CompanionTheme.inkSecondary)
            stepperButton("chevron.right", label: String(localized: "Next question"),
                          enabled: !presentation.isLastStep && stepSubmission != nil, action: moveForward)
        }
    }

    private func stepperButton(
        _ symbol: String, label: String, enabled: Bool, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                .foregroundStyle(enabled && !busy ? CompanionTheme.ink : CompanionTheme.inkMuted)
        }
        .buttonStyle(.plain)
        .hitTarget()
        .disabled(!enabled || busy)
        .accessibilityLabel(label)
    }

    /// The last question's button: sends every answer of the questionnaire.
    private var sendAllButton: some View {
        Button(action: moveForward) {
            Text("Send")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                .frame(maxWidth: .infinity, minHeight: OpaqueChromeMetrics.side)
                .background {
                    if stepSubmission == nil {
                        Capsule().fill(CompanionTheme.chromeFill)
                    } else {
                        CompanionAccentFill(shape: Capsule())
                    }
                }
                .foregroundStyle(stepSubmission == nil ? CompanionTheme.inkMuted : CompanionTheme.onAccent)
        }
        .buttonStyle(.plain)
        .disabled(stepSubmission == nil || busy)
        .accessibilityHint(Text("Sends every answer"))
        .padding(.top, CompanionSpace.s4)
    }

    private func moveForward() {
        guard let stepSubmission, !busy else { return }
        onSubmit(stepSubmission, presentation.forwardMove)
    }

    private var answerRow: some View {
        HStack(alignment: .bottom, spacing: CompanionSpace.s8) {
            if presentation.showsFreeformField {
                answerField
            } else {
                Spacer(minLength: 0)
            }
            Button(action: submitPending) {
                Image(systemName: "arrow.up")
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .bold))
                    .foregroundStyle(pendingSubmission == nil ? CompanionTheme.inkMuted : CompanionTheme.onAccent)
                    .frame(width: OpaqueChromeMetrics.side, height: OpaqueChromeMetrics.side)
                    .background {
                        if pendingSubmission == nil {
                            Circle().fill(CompanionTheme.chromeFill)
                        } else {
                            CompanionAccentFill(shape: Circle())
                        }
                    }
            }
            .buttonStyle(.plain)
            .hitTarget()
            .disabled(pendingSubmission == nil || busy)
            .accessibilityLabel("Send answer")
        }
    }

    private func submitPending() {
        guard let pendingSubmission, !busy else { return }
        onSubmit(pendingSubmission, nil)
    }
}

