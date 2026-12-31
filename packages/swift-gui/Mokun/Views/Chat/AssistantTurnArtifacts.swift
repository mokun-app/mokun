import MokunGUIKit
import Foundation

/// Derives chat artifacts in one transcript pass. Files and cards are the turn
/// rail's; diff sources accumulate from the tool rows of the current user turn. In a code chat a turn is
/// the whole run: a message sent into it (`continuesRun`) starts none.
func assistantTurnArtifactSnapshots(
    messages: [StoreMessage],
    mode: MokunSurfaceMode,
    workspaceRoot: String,
    sessionId: String,
    keptRedirects: [String: String],
    yieldsWhenCancelled: Bool
) -> [String: AssistantTurnArtifacts] {
    var snapshots: [String: AssistantTurnArtifacts] = [:]
    var diffs = TurnDiffSources()
    var rail: LiveTurnPresentation?
    var answerId: String?
    var runId: String?

    // What the rail lists shows once, on the turn's last answer, whichever row carries the rail.
    func settleTurn() {
        guard let rail, let answerId else { return }
        snapshots[answerId]?.checkpointRunId = runId
        snapshots[answerId]?.filesChanged = rail.filesChanged.flatMap { $0.files.isEmpty ? nil : $0 }
        snapshots[answerId]?.diffPreviews = diffs.previews
        snapshots[answerId]?.diffHydrationSources = diffs.hydrationSources
        guard mode == .chat else { return }
        snapshots[answerId]?.createdFiles = ChatCreatedFileScan.cards(
            for: rail.deliverableFiles,
            workspaceRoot: workspaceRoot,
            sessionId: sessionId,
            keptRedirects: keptRedirects
        )
    }

    for message in messages {
        if yieldsWhenCancelled, Task.isCancelled { return snapshots }
        if message.isUser {
            if mode == .code, message.continuesRun == true { continue }
            settleTurn()
            diffs = TurnDiffSources()
            rail = nil
            answerId = nil
            runId = message.checkpointRunId
            continue
        }
        if message.audience == .control { continue }
        if mode == .code { diffs.collect(message) }
        guard message.isAssistant else { continue }

        if let own = message.turnPresentation { rail = own }
        if message.text.containsNonWhitespace { answerId = message.id }
        snapshots[message.id] = AssistantTurnArtifacts(
            diffPreviews: diffs.previews,
            diffHydrationSources: diffs.hydrationSources
        )
    }
    settleTurn()
    return snapshots
}

/// The diff bodies of one user turn's write rows, one per path.
private struct TurnDiffSources {
    var previews: [ToolDiffPreviewData] = []
    var hydrationSources: [DiffStatsPlane.HydrationSource] = []
    private var previewPaths = Set<String>()
    private var hydrationPaths = Set<String>()

    mutating func collect(_ message: StoreMessage) {
        guard message.isTool || message.toolName != nil else { return }
        if let source = DiffStatsPlane.hydrationSource(for: message, seenPaths: &hydrationPaths) {
            hydrationSources.append(source)
        }
        guard let structured = message.presentation?.diff,
              !structured.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              message.textDeferred != true else { return }
        for preview in ToolDiffPreviewData.parseAll(
            toolName: message.toolName,
            text: "",
            structuredDiff: structured
        ) where previewPaths.insert(preview.path).inserted {
            previews.append(preview)
        }
    }
}

struct AssistantTurnArtifacts {
    var createdFiles: [ChatCreatedFile] = []
    var filesChanged: TurnFilesChangedSummary? = nil
    var checkpointRunId: String? = nil
    var diffPreviews: [ToolDiffPreviewData] = []
    var diffHydrationSources: [DiffStatsPlane.HydrationSource] = []
}
