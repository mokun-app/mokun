import Foundation

// The refine loop's runtime port (docs/tracker/Design-Everywhere-Plan.md, P18):
// writing into a page (Edit, Tweaks, direct manipulation), its undo / redo history
// and the quick edit of a selection. Its own
// protocol so the stores that use it (`DesignPageHistoryStore`,
// `DesignQuickEditStore`) are testable without the whole Design tab client; the
// Design tab's client inherits it. The runtime owns every rule.

/// A quick edit as `requestDesignAction` takes it (`kind: "quickEdit"`).
struct DesignQuickEditRequest {
    let ref: String
    /// The picks (`DesignPreviewPick.selection`), primary first.
    let elements: [[String: Any]]
    /// The user's sentence.
    let message: String
    /// What the viewer shows when the user sends.
    let view: DesignViewState
    /// `design` (the Design tab) or `canvas` (the chat Canvas).
    let surface: String
    let sessionId: String
    /// One id per user action: the runtime answers a repeat once.
    let clientMessageId: String
}

/// What the runtime did with a quick edit.
enum DesignQuickEditOutcome: Equatable {
    /// The fast lane wrote `edits` replacements as one undoable change; `modifiedAtMs` is the page's new write time
    /// and `runId` the run that wrote it (what "View before" and "Undo" name).
    case applied(edits: Int, modifiedAtMs: Double?, runId: String? = nil)
    /// The lane did not apply: the same request went into the chat as an ordinary turn (nothing to send again).
    case sentToChat

    static func decode(_ result: [String: Any]) -> DesignQuickEditOutcome {
        guard result["fellBack"] as? Bool != true, let edits = (result["edits"] as? NSNumber)?.intValue else { return .sentToChat }
        let runId = (result["runId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return .applied(edits: edits, modifiedAtMs: (result["modifiedAtMs"] as? NSNumber)?.doubleValue, runId: runId)
    }
}

@MainActor
protocol DesignRefineClient: AnyObject {
    /// Edit mode / Tweaks / direct manipulation: write a change into the page (checkpointed), or —
    /// `preview` — get the stylesheet that shows the drafts live (N4).
    /// `expectedModifiedAtMs` is the page's write time as the client last saw it.
    @discardableResult
    func editDesignPage(
        ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String
    ) async throws -> DesignEditAnswer
    /// What undo and redo would take on the page, newest first.
    func designPageHistory(ref: String, sessionId: String) async throws -> DesignPageHistory
    /// Takes the newest change back (or brings the one undone last); `expectedId` names the change the client shows as next.
    func stepDesignPage(
        _ step: DesignHistoryStep, ref: String, expectedId: String?, sessionId: String
    ) async throws -> DesignPageStepAnswer
    /// A small change to a selection, answered by one warm side call on the page's chat. The call is one
    /// request: cancelling the task that awaits it aborts it, and an aborted request writes nothing.
    func requestQuickEdit(_ request: DesignQuickEditRequest) async throws -> DesignQuickEditOutcome
    /// Admits a picture file the user chose to the attachment plane of the page's chat; its id is what an image edit names.
    func attachDesignImage(path: String, sessionId: String) async throws -> AttachActionOutcome
    /// A paint moment (`DesignMomentClock`) in the chat `sessionId`'s trace; best effort, never throws.
    func reportDesignTiming(_ report: DesignMomentReport, sessionId: String) async
}

extension DesignRefineClient {
    func designPageHistory(ref: String, sessionId: String) async throws -> DesignPageHistory { DesignPageHistory() }

    func stepDesignPage(
        _ step: DesignHistoryStep, ref: String, expectedId: String?, sessionId: String
    ) async throws -> DesignPageStepAnswer {
        throw APIError.decodingError
    }

    func requestQuickEdit(_ request: DesignQuickEditRequest) async throws -> DesignQuickEditOutcome {
        throw APIError.decodingError
    }

    func attachDesignImage(path: String, sessionId: String) async throws -> AttachActionOutcome {
        throw APIError.decodingError
    }

    func reportDesignTiming(_ report: DesignMomentReport, sessionId: String) async {}
}
