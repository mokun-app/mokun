// DesignHandoffModel.swift
// "In a chat project": a design goes to a chat project as a copy in its library.
// The model owns the choice and the one call; the runtime owns the copy.
// `ChatPageRevisionStore` is the other direction: when a chat's page has changed
// enough to deserve the Design tab, and what the Canvas may export.

import Foundation
import Observation

/// One chat project a design can be copied to.
struct DesignHandoffChatTarget: Identifiable, Equatable {
    let project: ChatProject
    /// The chat project the design was started from.
    let isOrigin: Bool

    var id: String { project.id }

    /// Chat projects that are not designs, the origin first, the rest as the
    /// Projects page lists them (pinned, then recent). The shared chat space is
    /// one of them: it is a chat project like the others.
    static func list(projects: [ChatProject], design: ChatProject) -> [DesignHandoffChatTarget] {
        let originId = design.design?.origin?.projectId
        let candidates = ChatProject.pinnedThenRecent(projects.filter { $0.design == nil && $0.id != design.id })
        let origin = candidates.filter { $0.id == originId }
        return (origin + candidates.filter { $0.id != originId }).map {
            DesignHandoffChatTarget(project: $0, isOrigin: $0.id == originId)
        }
    }

    /// The origin; else the chat project the Chat tab shows; else the first.
    static func preselection(_ targets: [DesignHandoffChatTarget], activeProjectId: String?) -> String? {
        targets.first(where: \.isOrigin)?.id
            ?? targets.first(where: { $0.id == activeProjectId })?.id
            ?? targets.first?.id
    }
}

/// The open "In a chat project" sheet of one design.
@MainActor
@Observable
final class DesignHandoffModel: Identifiable {
    enum Phase: Equatable {
        case choosing
        case running
        /// The copy is in `project`'s library at `path`.
        case done(project: String, path: String)
        case failed(String)
    }

    let design: ChatProject
    let targets: [DesignHandoffChatTarget]
    var selection: String?
    private(set) var phase: Phase = .choosing
    /// The copy's first page (a ref inside the chat project), once the copy is done.
    private(set) var handedOffPageRef: String?

    let id: String

    init(design: ChatProject, projects: [ChatProject], activeProjectId: String?) {
        self.design = design
        id = design.id
        targets = DesignHandoffChatTarget.list(projects: projects, design: design)
        selection = DesignHandoffChatTarget.preselection(targets, activeProjectId: activeProjectId)
    }

    var selectedTarget: DesignHandoffChatTarget? { targets.first { $0.id == selection } }
    var isRunning: Bool { phase == .running }

    /// The chat project the finished copy went to (the sheet's "Open" button).
    var handedOffProject: ChatProject? {
        guard case .done = phase else { return nil }
        return selectedTarget?.project
    }

    var canConfirm: Bool { selectedTarget != nil && !isRunning && handedOffProject == nil }

    /// Copies the design into the selected chat project's library. A refusal
    /// stays in the sheet with the runtime's reason.
    func handOffToChat(using api: any DesignFolderHandoffProviding) async {
        guard let target = selectedTarget, !isRunning else { return }
        phase = .running
        do {
            let result = try await api.handOffDesignToChatProject(designId: design.id, targetProjectId: target.id)
            handedOffPageRef = result.openRef
            phase = .done(project: target.project.name, path: result.path)
        } catch {
            phase = .failed(DesignFailure.text(error))
        }
    }

    /// A new choice clears the last result.
    func select(_ id: String) {
        guard !isRunning else { return }
        selection = id
        handedOffPageRef = nil
        phase = .choosing
    }
}

/// What one `listChatArtifactPreviews` answer says about the pages of a chat (by page ref).
struct ChatPageListing: Equatable {
    /// The pages the runtime says can go to Design (`canOpenInDesign`), whatever their age or medium.
    var openable: Set<String> = []
    /// The formats the runtime offers for the design a page belongs to.
    var exports: [String: [DesignExportFormat]] = [:]
    /// What changed in the design's source since each outdated page was written.
    var drift: [String: DesignPageDrift] = [:]
    /// The design medium the runtime names for each page that has one (the Canvas's review follows it).
    var mediums: [String: String] = [:]
}

/// Which pages of the displayed chat can go to Design (`canOpenInDesign` of its
/// listing, the one gate file cards share), and the export formats of each page
/// (`exports`), for the Canvas's Export menu. A listing is only accepted for the
/// chat it was asked for.
@MainActor
@Observable
final class ChatPageRevisionStore {
    private(set) var sessionId: String?
    private(set) var listing = ChatPageListing()

    /// Whether the runtime says the page can go to Design; false until the chat's listing has named it.
    func canOpenInDesign(sessionId: String?, ref: String?) -> Bool {
        guard let sessionId, sessionId == self.sessionId, let ref else { return false }
        return listing.openable.contains(ref)
    }

    /// The formats the runtime offers for the page; nil until the chat's listing has named it.
    func exports(sessionId: String?, ref: String?) -> [DesignExportFormat]? {
        guard let sessionId, sessionId == self.sessionId, let ref else { return nil }
        return listing.exports[ref]
    }

    /// The design medium the runtime names for the page; nil until the chat's listing has named it, and for a page that declares none.
    func medium(sessionId: String?, ref: String?) -> String? {
        guard let sessionId, sessionId == self.sessionId, let ref else { return nil }
        return listing.mediums[ref]
    }

    /// What changed in the design's source since the page was written; nil when it is up to date.
    func drift(sessionId: String?, ref: String?) -> DesignPageDrift? {
        guard let sessionId, sessionId == self.sessionId, let ref else { return nil }
        return listing.drift[ref]
    }

    func refresh(sessionId: String?, using api: any DesignFolderHandoffProviding) async {
        if self.sessionId != sessionId {
            self.sessionId = sessionId
            listing = ChatPageListing()
        }
        guard let sessionId else { return }
        guard let next = try? await api.chatPageListing(sessionId: sessionId),
              !Task.isCancelled, self.sessionId == sessionId else { return }
        listing = next
    }
}
