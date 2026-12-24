import Foundation

/// Discriminant for a `pendingUserInput` step — mirrors `PendingUserInputStepKind`
/// in `runtime/src/agent/store/agent-store-types.ts`. Missing ≡ choice/text back-compat.
public enum UserInputStepKind: String, Codable, Sendable {
    case choice
    case text
    case treeSelect
    case fileSelect
    case form
}

/// After an answer in a walked questionnaire: show the next step or send every answer
/// (`resolveUserInput` `then`).
public enum UserInputMove: String, Sendable {
    case next
    case submit
}

/// Shared presentation rules for the blocking user-input prompt (Mac + Companion).
/// Native UI owns choice + text; tree/file/form fall back to a typed answer the
/// runtime parses (`interaction-processor.ts` `resolveUserInput`).
public struct UserInputStepPresentation: Equatable, Sendable {
    public let kind: UserInputStepKind
    public let hasOptions: Bool
    public let allowFreeform: Bool
    /// Options are ticked, not clicked once: a choice step the model marked `multiSelect`.
    public let isMultiSelect: Bool
    public let stepIndex: Int?
    public let stepCount: Int?

    public init(
        kind rawKind: String?,
        hasOptions: Bool,
        allowFreeform: Bool,
        multiSelect: Bool = false,
        stepIndex: Int?,
        stepCount: Int?
    ) {
        if let rawKind, let parsed = UserInputStepKind(rawValue: rawKind) {
            kind = parsed
        } else {
            kind = hasOptions ? .choice : .text
        }
        self.hasOptions = hasOptions
        self.allowFreeform = allowFreeform
        self.isMultiSelect = multiSelect && hasOptions && kind == .choice
        self.stepIndex = stepIndex
        self.stepCount = stepCount
    }

    public var usesNativeKindUI: Bool {
        switch kind {
        case .choice, .text: return true
        case .treeSelect, .fileSelect, .form: return false
        }
    }

    public var showsOptions: Bool { usesNativeKindUI && hasOptions }

    public var showsFreeformField: Bool {
        allowFreeform || !usesNativeKindUI || kind == .text
    }

    /// The row under the options: the own-answer field and/or the send button of a multi-select step.
    public var showsAnswerRow: Bool { showsFreeformField || (showsOptions && isMultiSelect) }

    /// A questionnaire of several steps: the person walks it back and forth and sends it at the end
    /// (`resolveUserInput` `back` / `then`); a single question answers as it is given.
    public var walksSteps: Bool { (stepCount ?? 0) > 1 }

    public var isFirstStep: Bool { (stepIndex ?? 0) == 0 }

    public var isLastStep: Bool {
        guard let stepCount else { return true }
        return (stepIndex ?? 0) >= stepCount - 1
    }

    /// What the forward button of a walked questionnaire does: the next step, or send them all.
    public var forwardMove: UserInputMove { isLastStep ? .submit : .next }

    /// "2/3" over a questionnaire of several steps; nil for a single question.
    public var progressLabel: String? {
        guard walksSteps, let stepCount else { return nil }
        return "\(((stepIndex ?? 0) + 1).formatted())/\(stepCount.formatted())"
    }

    /// Hint shown when the kind has no native picker yet.
    public var fallbackHint: String? {
        switch kind {
        case .treeSelect:
            return String(localized: "Tree pickers are not available in this build — type the selected value.", bundle: .module)
        case .fileSelect:
            return String(localized: "File pickers are not available in this build — type a project-relative path.", bundle: .module)
        case .form:
            return String(localized: "Form layout is not available in this build — type answers as key=value lines.", bundle: .module)
        case .choice, .text:
            return nil
        }
    }
}
