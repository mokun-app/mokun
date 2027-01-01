import MokunGUIKit
import SwiftUI

/// The agent's question as a section of the composer dock: the question, its
/// options or a free-text answer, Cancel (Esc) and Send. A questionnaire of several
/// steps shows "‹ 2/3 ›" beside its question: a pick answers the step and moves on,
/// the arrows walk back and forth, and the last question's Send sends every answer.
struct ComposerUserInputBar: View {
    let request: PendingUserInput
    /// Esc cancels only while the draft is empty, so typing is never hijacked.
    var armsKeys = true
    @Environment(\.chatEscapeClaimed) private var escapeClaimed
    /// An answer; `move` is set in a walked questionnaire (next step, or send them all).
    let onSubmit: (_ submission: UserInputSubmission, _ move: UserInputMove?) -> Void
    let onBack: () -> Void
    let onCancel: () -> Void

    @State private var freeformAnswer = ""
    @State private var selectedOptionIds: Set<String> = []
    /// The digits count only after `MokunKeyArming.delay`, like the keys of a permission.
    @State private var isArmed = false

    private var presentation: UserInputStepPresentation { request.presentation }

    /// Ticked options plus the typed text on a multi-select step; the typed text alone otherwise.
    private var pendingSubmission: UserInputSubmission? {
        guard presentation.isMultiSelect else { return UserInputAnswerComposer.typed(freeformAnswer) }
        return UserInputAnswerComposer.multi(
            options: request.options.map { UserInputChoice(id: $0.id, label: $0.label) },
            selected: selectedOptionIds,
            text: freeformAnswer
        )
    }

    /// What the forward button of a walked step sends: the chosen option, the ticked ones or the text.
    private var stepSubmission: UserInputSubmission? {
        UserInputAnswerComposer.stepAnswer(
            options: request.options.map { UserInputChoice(id: $0.id, label: $0.label) },
            selected: selectedOptionIds, text: freeformAnswer, multiSelect: presentation.isMultiSelect)
    }

    private func submitPending() {
        if presentation.walksSteps {
            guard let stepSubmission else { return }
            onSubmit(stepSubmission, presentation.forwardMove)
            return
        }
        guard let pendingSubmission else { return }
        onSubmit(pendingSubmission, nil)
    }

    /// A new step starts empty, or with the answer the person gave it before.
    private func resetAnswer() {
        let restored = request.answered?.restored
        freeformAnswer = restored?.text ?? ""
        selectedOptionIds = restored?.selected ?? []
    }

    private static let questionBodyMaxHeight: CGFloat = 300

    /// Code blocks wrap: the user approves exactly the command text they can see.
    private var questionBody: some View {
        VStack(alignment: .leading, spacing: 4) {
            MarkdownText(request.question)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .environment(\.markdownProseForeground, MokunTheme.ink)
                .markdownPreferUiFont(true)
                .fixedSize(horizontal: false, vertical: true)
            if let reason = request.reason, !reason.isEmpty {
                MarkdownText(reason)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .environment(\.markdownProseForeground, MokunTheme.inkMuted)
                    .markdownPreferUiFont(true)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .markdownWrapsCodeBlocks()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            // The body scrolls; options and the answer field below stay put, so a
            // tall consent question never pushes Cancel out of reach.
            ScrollView(.vertical, showsIndicators: true) {
                HStack(alignment: .top, spacing: 8) {
                    questionBody
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if presentation.walksSteps { stepStepper }
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxHeight: Self.questionBodyMaxHeight)
            .fixedSize(horizontal: false, vertical: true)
            .onAppear(perform: resetAnswer)
            .onChange(of: request.stepIndex) { _, _ in resetAnswer() }
            .onChange(of: request.question) { _, _ in resetAnswer() }
            .onChange(of: request.id) { _, _ in resetAnswer() }

            // Composer owns ask-user interaction end-to-end. Do not hide the options when a
            // live turn step exists — TurnSegmentedTimeline has no option surface, so that
            // split left options unreachable until cancel cleared liveTurnPresentation.
            if presentation.showsOptions {
                UserInputOptionList(
                    options: request.options,
                    isMultiSelect: presentation.isMultiSelect,
                    selectedIds: selectedOptionIds,
                    armsDigits: armsKeys && isArmed,
                    onTap: { option in
                        if presentation.isMultiSelect {
                            selectedOptionIds = UserInputAnswerComposer.toggled(selectedOptionIds, option.id)
                        } else if presentation.walksSteps {
                            // A pick on an earlier step answers it and moves on, as a click answers a single
                            // question; the last step keeps the pick until Send, so it can still change.
                            selectedOptionIds = [option.id]
                            if !presentation.isLastStep {
                                onSubmit(UserInputAnswerComposer.single(UserInputChoice(id: option.id, label: option.label)), .next)
                            }
                        } else {
                            onSubmit(UserInputAnswerComposer.single(UserInputChoice(id: option.id, label: option.label)), nil)
                        }
                    }
                )
            }

            if let hint = request.presentation.fallbackHint {
                Text(hint)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }

            if presentation.showsFreeformField {
                TextField(request.placeholder ?? String(localized: "Type your answer…"), text: $freeformAnswer, axis: .vertical)
                    .textFieldStyle(.plain)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1...3)
                    .onSubmit(submitPending)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                            .fill(MokunTheme.panelBackground)
                            .overlay(
                                RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                                    .stroke(MokunTheme.borderSoft, lineWidth: 1)
                            )
                    )
            }

            actions
        }
        .task(id: "\(request.id)-\(request.stepIndex ?? 0)") {
            isArmed = false
            isArmed = await MokunKeyArming.waitUntilArmed()
        }
    }

    /// "‹ 2/3 ›": icon-only steps back and forward. Forward records the step's answer and shows the
    /// next question; it waits for an answer and stops at the last question, whose Send sends them all.
    private var stepStepper: some View {
        HStack(spacing: 2) {
            stepperButton("chevron.left", help: String(localized: "Previous question"),
                          enabled: !presentation.isFirstStep, action: onBack)
            Text(presentation.progressLabel ?? "")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize()
            stepperButton("chevron.right", help: String(localized: "Next question"),
                          enabled: !presentation.isLastStep && stepSubmission != nil, action: submitPending)
        }
        .fixedSize()
    }

    private func stepperButton(
        _ symbol: String, help: String, enabled: Bool, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            MokunSymbolImage(name: symbol, pointSize: MokunIconSize.control, weight: .semibold)
        }
        .buttonStyle(MokunIconButtonStyle(size: MokunControlSize.miniIcon, cornerRadius: MokunRadius.row))
        .disabled(!enabled)
        .help(help)
        .accessibilityLabel(help)
    }

    private var actions: some View {
        HStack(spacing: 8) {
            Button(action: onCancel) {
                HStack(spacing: 6) {
                    Text("Cancel")
                    Text("esc")
                        .font(MokunType.mono(MokunType.badge, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
            .keyboardShortcut(armsKeys && !escapeClaimed ? KeyboardShortcut(.escape, modifiers: []) : nil)
            .help("Cancel")

            Spacer(minLength: 0)

            if presentation.walksSteps {
                if presentation.isLastStep {
                    Button(action: submitPending) { Text("Send") }
                        .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                        .disabled(stepSubmission == nil)
                        .keyboardShortcut(.return, modifiers: .command)
                        .help("Send every answer")
                }
            } else if presentation.showsAnswerRow {
                Button(action: submitPending) { Text("Send") }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                    .disabled(pendingSubmission == nil)
                    .help("Send answer")
            }
        }
    }
}

/// Options of the composer ask-user bar (`pendingUserInput`): one full-width row each.
/// A pick-one row answers on click; a multi-select row toggles a checkmark.
struct UserInputOptionList: View {
    let options: [PendingUserInputOption]
    let isMultiSelect: Bool
    let selectedIds: Set<String>
    /// The digit at a row's end picks it.
    var armsDigits = false
    let onTap: (PendingUserInputOption) -> Void

    static let digits = (1...9).map(String.init)
    private static let maxHeight: CGFloat = 220

    var body: some View {
        ScrollView(.vertical, showsIndicators: true) {
            VStack(spacing: 6) {
                ForEach(Array(options.enumerated()), id: \.element.id) { index, option in
                    row(option, digit: Self.digits.indices.contains(index) ? Self.digits[index] : nil)
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: Self.maxHeight)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func row(_ option: PendingUserInputOption, digit: String?) -> some View {
        let isSelected = selectedIds.contains(option.id)
        return Button {
            onTap(option)
        } label: {
            HStack(alignment: .top, spacing: 8) {
                if isMultiSelect {
                    Image(systemName: isSelected ? "checkmark.square.fill" : "square")
                        .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                        .foregroundStyle(isSelected ? MokunTheme.accent : MokunTheme.inkMuted)
                        .padding(.top, 1)
                        .accessibilityLabel(isSelected ? String(localized: "On", comment: "Toggle state") : String(localized: "Off", comment: "Toggle state"))
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(option.label)
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .multilineTextAlignment(.leading)
                    if let description = option.description, !description.isEmpty {
                        Text(description)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .multilineTextAlignment(.leading)
                    }
                }
                Spacer(minLength: 0)
                if let digit {
                    Text(verbatim: digit)
                        .font(MokunType.mono(MokunType.badge, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                    .fill(isSelected ? MokunTheme.accentFill.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                            .stroke(isSelected ? MokunTheme.accentFill : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
            )
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
        }
        .buttonStyle(.plain)
        .keyboardShortcut(armsDigits ? digit.map { KeyboardShortcut(KeyEquivalent(Character($0)), modifiers: []) } : nil)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

