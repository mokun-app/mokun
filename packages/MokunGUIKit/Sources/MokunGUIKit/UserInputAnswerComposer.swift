import Foundation

/// One option of a choice step, as the answer composer needs it.
public struct UserInputChoice: Equatable, Sendable {
    public let id: String
    public let label: String

    public init(id: String, label: String) {
        self.id = id
        self.label = label
    }
}

/// What a client sends for one step (`resolveUserInput` params). The runtime
/// re-checks the ids against the step and re-composes `answer`
/// (`runtime/src/tools/user-input-answer.ts`); the same composition here keeps an
/// older runtime's tool result readable.
public struct UserInputSubmission: Equatable, Sendable {
    /// Readable answer: the picked labels, then the typed text.
    public let answer: String
    /// Single choice.
    public let optionId: String?
    /// Multi-select choice, in option order.
    public let optionIds: [String]?
    /// Text typed next to ticked options.
    public let customText: String?

    public init(answer: String, optionId: String? = nil, optionIds: [String]? = nil, customText: String? = nil) {
        self.answer = answer
        self.optionId = optionId
        self.optionIds = optionIds
        self.customText = customText
    }
}

/// The answer a walked questionnaire's step already holds (`pendingUserInput.answered`), shown as chosen
/// when the person comes back to it.
public struct UserInputAnswered: Codable, Equatable, Sendable {
    public let answer: String
    public let optionId: String?
    public let optionIds: [String]?
    public let customText: String?

    public init(answer: String, optionId: String? = nil, optionIds: [String]? = nil, customText: String? = nil) {
        self.answer = answer
        self.optionId = optionId
        self.optionIds = optionIds
        self.customText = customText
    }

    /// The picked options and the typed text to put back into the step's controls: an answer
    /// without picked options was typed.
    public var restored: (selected: Set<String>, text: String) {
        let picked = Set(optionIds ?? optionId.map { [$0] } ?? [])
        return (picked, picked.isEmpty ? answer : (customText ?? ""))
    }
}

/// Pure answer composition for the blocking user-input prompt (Mac + Companion).
public enum UserInputAnswerComposer {
    /// A click on one option of a pick-one step answers at once.
    public static func single(_ option: UserInputChoice) -> UserInputSubmission {
        UserInputSubmission(answer: option.label, optionId: option.id)
    }

    /// The own answer typed instead of an option; nil while the field is blank.
    public static func typed(_ text: String) -> UserInputSubmission? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : UserInputSubmission(answer: trimmed)
    }

    /// The ticked options plus the typed text; nil while there is nothing to send.
    public static func multi(
        options: [UserInputChoice],
        selected: Set<String>,
        text: String
    ) -> UserInputSubmission? {
        let picked = options.filter { selected.contains($0.id) }
        guard !picked.isEmpty else { return typed(text) }
        let custom = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let labels = picked.map(\.label).joined(separator: ", ")
        return UserInputSubmission(
            answer: custom.isEmpty ? labels : "\(labels); \(custom)",
            optionIds: picked.map(\.id),
            customText: custom.isEmpty ? nil : custom
        )
    }

    /// The answer a walked step sends: the chosen option of a pick-one step, else what `multi` or
    /// `typed` composes; nil while nothing is chosen or typed.
    public static func stepAnswer(
        options: [UserInputChoice],
        selected: Set<String>,
        text: String,
        multiSelect: Bool
    ) -> UserInputSubmission? {
        if multiSelect { return multi(options: options, selected: selected, text: text) }
        if let picked = options.first(where: { selected.contains($0.id) }) { return single(picked) }
        return typed(text)
    }

    /// `selected` with `id` flipped.
    public static func toggled(_ selected: Set<String>, _ id: String) -> Set<String> {
        var next = selected
        if next.remove(id) == nil { next.insert(id) }
        return next
    }
}
