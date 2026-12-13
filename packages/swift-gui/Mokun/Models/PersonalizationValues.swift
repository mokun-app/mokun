// Models/PersonalizationValues.swift
// The answer-style and about-you fields of AppSettings as one value the
// Settings pane and the onboarding steps both edit. Defaults are the
// runtime's: a field the runtime does not send stays nil and is not written.

import Foundation

enum AnswerLength: String, CaseIterable, Identifiable {
    case brief, balanced, thorough
    var id: String { rawValue }

    var label: String {
        switch self {
        case .brief: return String(localized: "Brief", comment: "Answer length")
        case .balanced: return String(localized: "Balanced", comment: "Answer length")
        case .thorough: return String(localized: "Thorough", comment: "Answer length")
        }
    }
}

enum AnswerTone: String, CaseIterable, Identifiable {
    case playful, warm, neutral
    var id: String { rawValue }

    var label: String {
        switch self {
        case .playful: return String(localized: "Playful", comment: "Answer tone")
        case .warm: return String(localized: "Warm", comment: "Answer tone")
        case .neutral: return String(localized: "Neutral", comment: "Answer tone")
        }
    }
}

struct PersonalizationValues: Equatable {
    static let textLimit = 1_500
    /// The runtime's cap of the preferred name (`PERSONALIZATION_NAME_MAX_CHARS`).
    static let nameLimit = 60
    /// `answerLanguage` value for "reply in the language I write in".
    static let followUserLanguage = "auto"

    var length: AnswerLength?
    var tone: AnswerTone?
    var structure: Bool?
    var emoji: Bool?
    var language: String?
    /// What the start pages call the user; one line, at most `nameLimit` characters.
    var preferredName = ""
    var aboutUser = ""
    var responseInstructions = ""
    /// The existing memory opt-in (`chatSpaceMemoryEnabled`).
    var remembersChats = false

    init() {}

    init(settings: AppSettings) {
        length = settings.answerLength.flatMap(AnswerLength.init(rawValue:))
        tone = settings.answerTone.flatMap(AnswerTone.init(rawValue:))
        structure = settings.answerStructure
        emoji = settings.answerEmoji
        language = settings.answerLanguage
        preferredName = settings.preferredName ?? ""
        aboutUser = settings.aboutUser ?? ""
        responseInstructions = settings.responseInstructions ?? ""
        remembersChats = settings.chatSpaceMemoryEnabled
    }

    /// Writes the fields back; a nil field leaves the runtime's value alone.
    func apply(to settings: inout AppSettings) {
        if let length { settings.answerLength = length.rawValue }
        if let tone { settings.answerTone = tone.rawValue }
        if let structure { settings.answerStructure = structure }
        if let emoji { settings.answerEmoji = emoji }
        if let language { settings.answerLanguage = language }
        if settings.preferredName != nil || !preferredName.isEmpty { settings.preferredName = Self.clampedName(preferredName) }
        if settings.aboutUser != nil || !aboutUser.isEmpty { settings.aboutUser = Self.clamped(aboutUser) }
        if settings.responseInstructions != nil || !responseInstructions.isEmpty {
            settings.responseInstructions = Self.clamped(responseInstructions)
        }
        settings.chatSpaceMemoryEnabled = remembersChats
    }

    var followsUserLanguage: Bool { language == nil || language == Self.followUserLanguage }

    /// Neither free-text field has content.
    var hasNoFreeText: Bool {
        preferredName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && aboutUser.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && responseInstructions.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// At most `textLimit` characters — by user-perceived characters and by
    /// UTF-16 units, the two ways the limit is counted.
    static func clamped(_ text: String) -> String {
        var result = text.count > textLimit ? String(text.prefix(textLimit)) : text
        while result.utf16.count > textLimit { result.removeLast() }
        return result
    }

    /// One line of at most `nameLimit` characters; a line break becomes a space.
    static func clampedName(_ name: String) -> String {
        let line = name.split(whereSeparator: \.isNewline).joined(separator: " ")
        return line.count > nameLimit ? String(line.prefix(nameLimit)) : line
    }

    /// A starter line added under what is already written.
    static func inserting(_ line: String, into text: String) -> String {
        guard !text.isEmpty else { return clamped(line) }
        let separator = text.hasSuffix("\n") ? "" : "\n"
        return clamped(text + separator + line)
    }
}

/// Languages offered next to "Follow my language": BCP-47 tags, shown by the
/// system's own display names.
enum AnswerLanguageCatalog {
    static let tags = ["en", "de", "es", "fr", "it", "pt", "nl", "pl", "tr", "ja", "ko", "zh-Hans"]

    static func name(forTag tag: String, in locale: Locale = .current) -> String {
        locale.localizedString(forIdentifier: tag)?.localizedCapitalized ?? tag
    }

    /// The tags to list: the catalog, plus the stored tag when it is not in it.
    static func options(including stored: String?) -> [String] {
        guard let stored, stored != PersonalizationValues.followUserLanguage, !tags.contains(stored) else { return tags }
        return tags + [stored]
    }
}
