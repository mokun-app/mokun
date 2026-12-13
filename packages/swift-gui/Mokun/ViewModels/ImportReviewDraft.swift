// ViewModels/ImportReviewDraft.swift
// What the user edits between the preview and the commit: the profile fields, the style chips,
// the memories (kept or not, text possibly edited) and the projects. Pure rules, no runtime.

import Foundation

/// One style chip of the review: a field of the proposed style the user can drop.
enum ImportStyleChip: Hashable, Identifiable {
    case length(AnswerLength)
    case tone(AnswerTone)
    case structure(Bool)
    case emoji(Bool)
    case language(String)

    var id: String {
        switch self {
        case .length(let value): return "length.\(value.rawValue)"
        case .tone(let value): return "tone.\(value.rawValue)"
        case .structure(let value): return "structure.\(value)"
        case .emoji(let value): return "emoji.\(value)"
        case .language(let tag): return "language.\(tag)"
        }
    }

    var label: String {
        switch self {
        case .length(let value): return value.label
        case .tone(let value): return value.label
        case .structure(let on):
            return on ? String(localized: "Headings and lists") : String(localized: "No headings and lists", comment: "Import review: answer style chip")
        case .emoji(let on):
            return on ? String(localized: "Emoji") : String(localized: "No emoji", comment: "Import review: answer style chip")
        case .language(let tag):
            return tag == PersonalizationValues.followUserLanguage
                ? String(localized: "Follow my language", comment: "Answer language: reply in the language the user writes in")
                : AnswerLanguageCatalog.name(forTag: tag)
        }
    }
}

struct ImportMemoryRow: Identifiable, Equatable {
    let candidate: ImportMemoryCandidate
    var text: String
    var keep: Bool

    var id: String { candidate.id }
    /// A secret never stays, and nothing can tick it.
    var isLocked: Bool { candidate.flags.secret }
    var isSuperseded: Bool { candidate.flags.supersededBy != nil }
}

struct ImportReviewDraft: Equatable {
    var preferredName = ""
    var aboutUser = ""
    var responseInstructions = ""
    var style = ImportStyle()
    var rows: [ImportMemoryRow] = []
    /// Projects the review lists (a pasted list that named some); the archive screen picks its own.
    var projects: [ImportPreviewProject] = []
    var selectedProjectIds: Set<String> = []
    var rememberGeneralChats = true

    init() {}

    init(preview: ImportPreview) {
        preferredName = PersonalizationValues.clampedName(preview.profile?.preferredName ?? "")
        aboutUser = PersonalizationValues.clamped(preview.profile?.aboutUser ?? "")
        responseInstructions = PersonalizationValues.clamped(preview.profile?.responseInstructions ?? "")
        style = preview.style ?? ImportStyle()
        rows = preview.memories.map { candidate in
            ImportMemoryRow(
                candidate: candidate,
                text: candidate.text,
                keep: candidate.defaultKeep && !candidate.flags.secret && candidate.flags.supersededBy == nil
            )
        }
        projects = preview.projects
        selectedProjectIds = Set(preview.projects.map(\.id))
    }

    var keptRows: [ImportMemoryRow] {
        rows.filter { $0.keep && !$0.isLocked && !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    var profile: ImportProfile? {
        func line(_ text: String) -> String? {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
        let value = ImportProfile(
            preferredName: line(preferredName),
            aboutUser: line(aboutUser),
            responseInstructions: line(responseInstructions)
        )
        return value.isEmpty ? nil : value
    }

    var hasProfile: Bool { profile != nil || !style.isEmpty }

    var chips: [ImportStyleChip] {
        var result: [ImportStyleChip] = []
        if let raw = style.answerLength, let value = AnswerLength(rawValue: raw) { result.append(.length(value)) }
        if let raw = style.answerTone, let value = AnswerTone(rawValue: raw) { result.append(.tone(value)) }
        if let value = style.answerStructure { result.append(.structure(value)) }
        if let value = style.answerEmoji { result.append(.emoji(value)) }
        if let tag = style.answerLanguage { result.append(.language(tag)) }
        return result
    }

    mutating func remove(_ chip: ImportStyleChip) {
        switch chip {
        case .length: style.answerLength = nil
        case .tone: style.answerTone = nil
        case .structure: style.answerStructure = nil
        case .emoji: style.answerEmoji = nil
        case .language: style.answerLanguage = nil
        }
    }

    /// The line a memory's meta row shows: its month and year, then its category.
    static func meta(for candidate: ImportMemoryCandidate) -> String? {
        let parts = [ImportDates.monthYear(candidate.date), candidate.category.map(memoryCategoryLabel)].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }
}
