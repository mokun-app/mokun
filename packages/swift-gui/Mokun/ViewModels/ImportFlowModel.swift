// ViewModels/ImportFlowModel.swift
// State of "bring what other assistants know": chooser, paste or archive, review, commit. The
// onboarding step and the Settings sheet share it; the runtime reads, sorts and stores, this
// model only holds what the user sees and chose in between.

import AppKit
import Foundation
import Observation

enum ImportStage: Equatable {
    case chooser, paste, archive, review
}

/// How an archive's chats get their yes or no for the learning pass. There is no default.
enum ImportLearnAnswer: Equatable {
    case yes, no
}

@MainActor
@Observable
final class ImportFlowModel {
    private(set) var stage: ImportStage = .chooser
    var pasteText = ""
    /// The assistant whose site the user opened for the paste; sent along as the list's source.
    private(set) var pastedFrom: ImportApp?
    private(set) var paths: [String] = []
    private(set) var preview: ImportPreview?
    var draft = ImportReviewDraft()
    var chatChoice: ImportChatChoice?
    var learnAnswer: ImportLearnAnswer?
    private(set) var isWorking = false
    /// The runtime's own words for a refused preview or commit, shown on the stage that asked.
    private(set) var failure: String?
    private(set) var outcome: ImportOutcome?

    /// Called once a commit went through; the host leaves or advances.
    var onFinished: ((ImportOutcome) -> Void)?

    init() {}

    /// The flow with an export already read, as after `readArchive`.
    init(archive preview: ImportPreview, paths: [String]) {
        self.paths = paths
        adopt(preview)
    }

    var cameFromArchive: Bool { !paths.isEmpty }

    // MARK: - Navigation

    func show(_ next: ImportStage) {
        failure = nil
        stage = next
    }

    /// "Import more": back to the chooser with nothing kept.
    func restart() {
        stage = .chooser
        pasteText = ""
        pastedFrom = nil
        paths = []
        preview = nil
        draft = ImportReviewDraft()
        chatChoice = nil
        learnAnswer = nil
        failure = nil
    }

    // MARK: - Paste

    static let promptText = String(
        localized: "I'm moving to a new assistant. List everything you remember about me and every standing instruction I gave you, one item per line, with the date you learned it if you know it. Include my work, projects, preferences and how I like answers. Answer only with the list, in one code block.",
        comment: "Import: the prompt the user copies into their old assistant"
    )

    func copyPrompt() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(Self.promptText, forType: .string)
    }

    func openSite(of app: ImportApp) {
        pastedFrom = app
        if let url = app.webAddress { NSWorkspace.shared.open(url) }
    }

    var pasteLineCount: Int {
        pasteText.split(whereSeparator: \.isNewline).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.count
    }

    var canSort: Bool { !isWorking && !pasteText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    func sortPaste(apiService: MokunAPIService) async {
        guard canSort else { return }
        await run(apiService) {
            try await apiService.previewImport(pasteText: self.pasteText, pasteApp: self.pastedFrom, paths: nil, sort: true)
        }
    }

    // MARK: - Archive

    /// Reads these exports (all of them, so a second file merges with the first).
    func readArchive(adding newPaths: [String], apiService: MokunAPIService) async {
        let merged = paths + newPaths.filter { !paths.contains($0) }
        guard !merged.isEmpty, !isWorking else { return }
        let before = paths
        paths = merged
        let ok = await run(apiService) {
            try await apiService.previewImport(pasteText: nil, pasteApp: nil, paths: merged, sort: false)
        }
        if !ok { paths = before }
    }

    var hasLooseChats: Bool { (preview?.looseConversations.count ?? 0) > 0 }

    var selectedProjectChats: Int {
        preview?.projects.filter { draft.selectedProjectIds.contains($0.id) }.reduce(0) { $0 + $1.conversationCount } ?? 0
    }

    /// The learning question matters when any chat comes along.
    var asksToLearn: Bool { hasLooseChats || selectedProjectChats > 0 }

    func learnOption(apiService: MokunAPIService) -> ImportLearnOption? {
        ImportLearnPolicy.option(settings: apiService.cachedSettings, catalog: apiService.cachedProviderCatalog)
    }

    /// Both questions of the archive are answered (a question the export does not raise needs none).
    func archiveIsAnswered(apiService: MokunAPIService) -> Bool {
        let chatsOk = !hasLooseChats || chatChoice != nil
        let learnOk = !asksToLearn || learnOption(apiService: apiService) == nil || learnAnswer != nil
        return chatsOk && learnOk && bringsSomething
    }

    private var bringsSomething: Bool {
        !draft.selectedProjectIds.isEmpty || (hasLooseChats && chatChoice != .leaveOut)
            || !(preview?.memories.isEmpty ?? true) || draft.hasProfile
    }

    /// A memory file or a profile in the export is reviewed first; chats and projects alone are committed.
    func continueFromArchive(apiService: MokunAPIService) async {
        guard let preview else { return }
        if !preview.memories.isEmpty || draft.hasProfile {
            show(.review)
        } else {
            await commit(apiService: apiService)
        }
    }

    // MARK: - Review and commit

    /// The chat-space memory is off, so the review offers to turn it on.
    func asksToRememberGeneralChats(apiService: MokunAPIService) -> Bool {
        apiService.cachedSettings?.chatSpaceMemoryEnabled == false
    }

    var keptCount: Int { draft.keptRows.count }

    func commit(apiService: MokunAPIService) async {
        guard let preview, !isWorking else { return }
        isWorking = true
        failure = nil
        defer { isWorking = false }
        var request = ImportCommitRequest(previewId: preview.previewId)
        request.profile = draft.profile
        request.style = draft.style
        request.memories = draft.keptRows.map { (id: $0.id, text: $0.text.trimmingCharacters(in: .whitespacesAndNewlines)) }
        request.projectIds = preview.projects.map(\.id).filter { draft.selectedProjectIds.contains($0) }
        request.chats = hasLooseChats ? (chatChoice ?? .leaveOut) : .leaveOut
        if asksToRememberGeneralChats(apiService: apiService) && !draft.keptRows.isEmpty {
            request.rememberGeneralChats = draft.rememberGeneralChats
        }
        if learnAnswer == .yes, let option = learnOption(apiService: apiService) {
            request.learn = (provider: option.provider, model: option.model)
        }
        do {
            switch try await apiService.commitImport(request) {
            case .committed(let result):
                _ = try? await apiService.refreshSettingsCache()
                finish(result, preview: preview)
            case .refused(let refusal):
                refuse(refusal)
            }
        } catch {
            failure = error.localizedDescription
        }
    }

    private func finish(_ result: ImportCommitResult, preview: ImportPreview) {
        let made = ImportOutcome(
            app: preview.app,
            profileKept: draft.hasProfile,
            counts: result.counts,
            learningChats: result.learning == true ? preview.totalChats : nil
        )
        outcome = made
        let finished = onFinished
        restart()
        finished?(made)
    }

    // MARK: - Preview plumbing

    /// Runs a preview call; true when it produced a preview and the stage moved on.
    @discardableResult
    private func run(_ apiService: MokunAPIService, _ call: () async throws -> ImportPreviewOutcome) async -> Bool {
        isWorking = true
        failure = nil
        defer { isWorking = false }
        do {
            switch try await call() {
            case .preview(let result):
                adopt(result)
                return true
            case .refused(let refusal):
                refuse(refusal)
            }
        } catch {
            failure = error.localizedDescription
        }
        return false
    }

    private func adopt(_ result: ImportPreview) {
        preview = result
        draft = ImportReviewDraft(preview: result)
        chatChoice = nil
        learnAnswer = nil
        if cameFromArchive {
            stage = .archive
        } else {
            stage = .review
        }
    }

    private func refuse(_ refusal: ImportRefusal) {
        failure = refusal.message
        if refusal.isExpired { stage = .chooser }
    }
}
