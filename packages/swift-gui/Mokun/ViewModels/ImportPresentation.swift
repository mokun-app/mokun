// ViewModels/ImportPresentation.swift
// The words of the import flow that depend on numbers and settings: counts as natural lists,
// the archive summary line, and the model a "learn from these chats" pass would use.

import Foundation

enum ImportCountText {
    static func memories(_ count: Int) -> String {
        String(localized: "\(count) memories", comment: "Import: a number of memories")
    }

    static func projects(_ count: Int) -> String {
        String(localized: "\(count) projects", comment: "Import: a number of projects")
    }

    static func chats(_ count: Int) -> String {
        String(localized: "\(count) chats", comment: "Import: a number of chats")
    }

    /// "5 memories, 3 projects and 12 chats"; zero counts stay out.
    static func list(_ counts: ImportCounts, profile: Bool = false) -> String {
        var parts: [String] = []
        if profile { parts.append(String(localized: "Profile", comment: "Import: the profile Mokun keeps")) }
        if counts.memories > 0 { parts.append(memories(counts.memories)) }
        if counts.projects > 0 { parts.append(projects(counts.projects)) }
        if counts.chats > 0 { parts.append(chats(counts.chats)) }
        return parts.formatted(.list(type: .and, width: .standard))
    }

    /// "5 memories and 3 projects from ChatGPT"; what the last onboarding step says it brought along.
    static func brought(_ outcome: ImportOutcome) -> String {
        let list = list(outcome.counts, profile: outcome.profileKept)
        let base = String(localized: "\(list) from \(outcome.app.displayName)", comment: "Onboarding summary: what an import brought; first a list of counts, then the assistant")
        guard let learning = outcome.learningChats, learning > 0 else { return base }
        let still = String(localized: "still learning from \(learning) chats", comment: "Onboarding summary: the background pass over imported chats")
        return "\(base) · \(still)"
    }

    /// "120 chats from March 2024 to May 2025 · 3 projects · Custom instructions".
    static func archiveLine(_ preview: ImportPreview) -> String {
        var parts: [String] = []
        let chats = preview.totalChats
        if chats > 0 {
            let from = ImportDates.monthYear(preview.looseConversations.earliest)
            let to = ImportDates.monthYear(preview.looseConversations.latest)
            if let from, let to {
                parts.append(String(localized: "\(chats) chats from \(from) to \(to)", comment: "Import archive: the chats an export holds and their time span"))
            } else {
                parts.append(Self.chats(chats))
            }
        }
        if !preview.projects.isEmpty { parts.append(projects(preview.projects.count)) }
        if !preview.memories.isEmpty { parts.append(memories(preview.memories.count)) }
        if preview.customInstructions != nil { parts.append(String(localized: "Custom instructions")) }
        return parts.joined(separator: " · ")
    }

    /// "12 chats · Instructions · 3 files" under a project of the archive.
    static func projectLine(_ project: ImportPreviewProject) -> String {
        var parts: [String] = []
        if project.conversationCount > 0 { parts.append(chats(project.conversationCount)) }
        if project.hasInstructions { parts.append(String(localized: "Instructions", comment: "Import archive: the project carries instructions")) }
        if project.fileCount > 0 { parts.append(files(project.fileCount)) }
        return parts.joined(separator: " · ")
    }

    private static func files(_ count: Int) -> String {
        String(localized: "\(count) files", comment: "Import archive: files of a project")
    }

    /// What the export does not say about its projects, so a gap is not taken for an import mistake.
    static func projectsNote(_ preview: ImportPreview) -> String? {
        let app = preview.app.displayName
        if preview.projectChatsUnknown == true {
            return String(localized: "The \(app) export does not say which chat belongs to which project, so the chats come along outside the projects.")
        }
        guard preview.projects.contains(where: { $0.nameFromChat == true }) else { return nil }
        return String(localized: "The \(app) export does not include project names. Mokun uses the title of each project’s latest chat; you can rename the projects after the import.")
    }

    /// "Not included: 3 images · 1 file"; nil when the whole export comes along.
    static func leftOutLine(_ preview: ImportPreview) -> String? {
        var parts: [String] = []
        if let leftOut = preview.leftOut {
            if leftOut.images > 0 {
                parts.append(String(localized: "\(leftOut.images) images", comment: "Import archive: pictures of an export that are not imported"))
            }
            if leftOut.files > 0 { parts.append(files(leftOut.files)) }
            if leftOut.chats > 0 {
                parts.append(String(localized: "\(leftOut.chats) group or Codex chats", comment: "Import archive: chats of an export that are not imported"))
            }
        }
        if preview.skipped > 0 {
            parts.append(String(localized: "\(preview.skipped) unreadable items", comment: "Import archive: items of an export that could not be read"))
        }
        guard !parts.isEmpty else { return nil }
        let list = parts.joined(separator: " · ")
        return String(localized: "Not included: \(list)", comment: "Import archive: what an export holds that is not imported, as a list of counts")
    }
}

/// The one model a learning pass can use: the chat's own, named as local or hosted.
struct ImportLearnOption: Equatable {
    let provider: String
    let model: String
    let label: String
}

enum ImportLearnPolicy {
    static func option(settings: AppSettings?, catalog: [ProviderInfo]) -> ImportLearnOption? {
        guard let settings, settings.hasSelectedProvider, !settings.defaultModel.isEmpty else { return nil }
        let provider = settings.liveProviderId
        let info = catalog.first { $0.id == provider }
        let isLocal = ProviderSourceRows.kind(of: provider, info: info) == .local
        let modelName = settings.shownModelName(provider: provider, model: settings.defaultModel)
        let label: String
        if isLocal {
            label = String(localized: "Yes, on this Mac with \(modelName). Nothing leaves this Mac.", comment: "Import: learn from the chats with a local model")
        } else {
            let providerName = ProviderLabels.label(for: provider, slots: settings.customProviders, catalog: catalog)
            label = String(localized: "Yes, with \(modelName). Faster; your chats are sent to \(providerName).", comment: "Import: learn from the chats with a hosted model")
        }
        return ImportLearnOption(provider: provider, model: settings.defaultModel, label: label)
    }
}
