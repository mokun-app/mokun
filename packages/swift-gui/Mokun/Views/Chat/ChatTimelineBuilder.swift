import MokunGUIKit
import Foundation

struct UserMessagePresentation: Identifiable {
    let message: StoreMessage
    let footerTimestamp: String
    /// Trimmed once when the row is built, not on every body pass.
    let trimmedText: String
    /// "Conversation · N min." above the first message of a talk session.
    let talkDivider: String?

    var id: String { message.id }

    init(message: StoreMessage, footerTimestamp: String, talkDivider: String? = nil) {
        self.message = message
        self.footerTimestamp = footerTimestamp
        self.talkDivider = talkDivider
        trimmedText = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

struct AssistantMessagePresentation: Identifiable {
    let message: StoreMessage
    let precedingUserMessage: StoreMessage?
    let citations: [MessageCitation]
    let markdownText: String
    let copyText: String
    let footerTimestamp: String
    /// Baked at timeline build — AssistantRow must not scan AgentState in body.
    var createdFiles: [ChatCreatedFile] = []
    var filesChanged: TurnFilesChangedSummary? = nil
    /// Seed hunks when already local (rare on light wire). Prefer hydrationSources.
    var diffPreviews: [ToolDiffPreviewData] = []
    /// Write-tool message ids for Review-sheet on-demand `fetchMessageDetails`.
    var diffHydrationSources: [DiffStatsPlane.HydrationSource] = []
    var isLatestInSession: Bool = false

    var id: String { message.id }

    /// The answer markdown for an assistant body: XML tool markup stripped,
    /// citations linked. The timeline build and a hydrated body share it.
    static func answerMarkdown(from text: String, citations: [MessageCitation]) -> String {
        let clean = stripXmlToolMarkup(text.trimmingCharacters(in: .whitespacesAndNewlines))
        return ChatCitationFormatter.markdownWithInlineCitations(clean, citations: citations)
    }

    /// This presentation for the whole body of a message the wire cut short
    /// (`textDeferred`): markdown and copy text from `fullText`, all else as is.
    func hydrated(fullText: String) -> AssistantMessagePresentation {
        let markdown = Self.answerMarkdown(from: fullText, citations: citations)
        var copy = AssistantMessagePresentation(
            message: message,
            precedingUserMessage: precedingUserMessage,
            citations: citations,
            markdownText: markdown,
            copyText: ChatCitationFormatter.plainText(from: markdown, citations: citations),
            footerTimestamp: footerTimestamp
        )
        copy.createdFiles = createdFiles
        copy.filesChanged = filesChanged
        copy.diffPreviews = diffPreviews
        copy.diffHydrationSources = diffHydrationSources
        copy.isLatestInSession = isLatestInSession
        return copy
    }
}

struct WorkActivityPresentation: Identifiable {
    let block: WorkActivityBlock

    var id: String { block.id }
}

enum ChatTimelineItem: Identifiable {
    case user(UserMessagePresentation)
    case assistant(AssistantMessagePresentation)
    case workActivity(WorkActivityPresentation)
    case subAgent(name: String, startMessage: StoreMessage, content: [StoreMessage], endMessage: StoreMessage?)
    case system(StoreMessage)
    /// Chapter divider / side-task card (`ChatOutlineRows.swift`).
    case outline(OutlineRowPresentation)

    var id: String {
        switch self {
        case .user(let presentation): return "u_\(presentation.id)"
        case .assistant(let presentation): return "a_\(presentation.id)"
        case .workActivity(let presentation): return presentation.id
        case .subAgent(_, let startMessage, _, _): return "sa_\(startMessage.id)"
        case .system(let message): return "sys_\(message.id)"
        case .outline(let presentation): return "ol_\(presentation.id)"
        }
    }

    var messageIds: [String] {
        switch self {
        case .user(let presentation):
            return [presentation.message.id]
        case .assistant(let presentation):
            return [presentation.message.id]
        case .workActivity(let presentation):
            return presentation.block.messageIds
        case .subAgent(_, let startMessage, let content, let endMessage):
            return [startMessage.id] + content.map(\.id) + (endMessage.map { [$0.id] } ?? [])
        case .system(let message):
            return [message.id]
        case .outline(let presentation):
            return [presentation.message.id]
        }
    }

    var isSystem: Bool {
        if case .system = self { return true }
        return false
    }
}

struct ConversationTurnPresentation: Identifiable {
    let items: [ChatTimelineItem]
    let messageIds: [String]
    /// Stable for the turn's lifetime: earliest message id stays fixed as later
    /// tools/assistants append — avoids remounting chrome when `items.first` churns.
    /// Stored: the viewport slice and list filters read it on every scroll tick.
    let id: String

    init(items: [ChatTimelineItem]) {
        self.items = items
        let ids = items.flatMap(\.messageIds)
        self.messageIds = ids
        self.id = ids.min().map { "turn_\($0)" } ?? "turn_empty"
    }
}

enum ChatVisualTimelineItem: Identifiable {
    case single(ChatTimelineItem)
    case conversationTurn(ConversationTurnPresentation)

    var id: String {
        switch self {
        case .single(let item):
            return item.id
        case .conversationTurn(let turn):
            return turn.id
        }
    }

    var messageIds: [String] {
        switch self {
        case .single(let item):
            return item.messageIds
        case .conversationTurn(let turn):
            return turn.messageIds
        }
    }
}

struct ChatVisualTimelinePlan {
    let windowedBlocks: [ChatTimelineItem]
    let visualItems: [ChatVisualTimelineItem]
    let liveWork: WorkActivityBlock?
    let latestAssistantId: String?
    let turnFinalAssistantIds: Set<String>
    let firstVisualItemId: String?
    let canShowAssistantFooter: Bool

    static func build(
        cachedBlocks: [ChatTimelineItem],
        loadedCount: Int,
        liveWork: WorkActivityBlock?,
        isGenerating: Bool,
        suppressLiveWorkInTimeline: Bool = false,
        /// Structured live rail — only tools this covers may be dropped from history.
        /// Message-overlap liveWork alone would blank the whole turn when the
        /// volatile tracker resets mid-run.
        liveTurnPresentation: LiveTurnPresentation? = nil
    ) -> ChatVisualTimelinePlan {
        let rawWindowedBlocks = ChatRenderState.windowedBlocks(
            cachedBlocks,
            loadedCount: loadedCount
        )
        let coveredToolCallIds = ChatChromePolicy.coveredToolCallIds(
            from: liveTurnPresentation?.steps ?? []
        )
        // Drop only work rows the structured rail already paints. Uncovered
        // transcript tools stay so a lost/partial liveTurnPresentation cannot
        // erase the middle of a long turn.
        let windowedBlocks = filteredTimelineBlocks(
            rawWindowedBlocks,
            removingWorkCoveredBy: coveredToolCallIds
        )
        let timelineBlocks = visibleTimelineBlocks(
            windowedBlocks: windowedBlocks,
            liveWork: suppressLiveWorkInTimeline ? nil : liveWork
        )
        let visualItems = groupConversationTurns(timelineBlocks)
        return ChatVisualTimelinePlan(
            windowedBlocks: windowedBlocks,
            visualItems: visualItems,
            liveWork: liveWork,
            latestAssistantId: latestAssistantBlockId(in: visualItems),
            turnFinalAssistantIds: turnFinalAssistantBlockIds(in: visualItems),
            firstVisualItemId: visualItems.first?.id,
            canShowAssistantFooter: !isGenerating
        )
    }
}

func filteredTimelineBlocks(
    _ blocks: [ChatTimelineItem],
    removingWorkCoveredBy coveredToolCallIds: Set<String>
) -> [ChatTimelineItem] {
    guard !coveredToolCallIds.isEmpty else { return blocks }
    return blocks.filter { item in
        switch item {
        case .workActivity(let presentation):
            return !ChatChromePolicy.workActivityFullyCovered(
                presentation.block,
                coveredToolCallIds: coveredToolCallIds
            )
        default:
            return true
        }
    }
}

func groupConversationTurns(_ items: [ChatTimelineItem]) -> [ChatVisualTimelineItem] {
    var result: [ChatVisualTimelineItem] = []
    var pendingTurnItems: [ChatTimelineItem] = []

    func flushPendingTurn() {
        guard !pendingTurnItems.isEmpty else { return }
        // Always host assistant/tool/work turns in ConversationTurnChrome so
        // thinking-only replies (no tools) get the same rail as tool turns.
        // Lone system/user blocks stay .single.
        if pendingTurnItems.count == 1, let item = pendingTurnItems.first {
            switch item {
            case .workActivity, .assistant:
                result.append(.conversationTurn(ConversationTurnPresentation(items: pendingTurnItems)))
            default:
                result.append(.single(item))
            }
        } else {
            result.append(.conversationTurn(ConversationTurnPresentation(items: pendingTurnItems)))
        }
        pendingTurnItems.removeAll()
    }

    for item in items {
        if item.belongsToAssistantConversationTurn {
            pendingTurnItems.append(item)
        } else {
            flushPendingTurn()
            result.append(.single(item))
        }
    }

    flushPendingTurn()
    return result
}

/// The last assistant block of EACH conversation turn — i.e. every message
/// where the model stopped and handed back to the user. These get the actions
/// footer (copy, read aloud, timestamp). Intermediate assistant blocks inside
/// a tool-loop turn stay footer-free (showing it on every block was noisy),
/// but a finished answer keeps its footer when later turns follow.
func turnFinalAssistantBlockIds(in items: [ChatVisualTimelineItem]) -> Set<String> {
    var finalIds: Set<String> = []
    var lastAssistantInTurn: String?

    func commitTurn() {
        if let id = lastAssistantInTurn { finalIds.insert(id) }
        lastAssistantInTurn = nil
    }

    for block in items.flatMap(orderedTimelineBlocks) {
        switch block {
        case .assistant:
            lastAssistantInTurn = block.id
        case .user:
            commitTurn()
        default:
            break
        }
    }
    commitTurn()
    return finalIds
}

func orderedTimelineBlocks(_ item: ChatVisualTimelineItem) -> [ChatTimelineItem] {
    switch item {
    case .single(let block):
        return [block]
    case .conversationTurn(let turn):
        return turn.items
    }
}

func latestAssistantBlockId(in items: [ChatVisualTimelineItem]) -> String? {
    for item in items.reversed() {
        switch item {
        case .single(let block):
            if case .assistant = block {
                return block.id
            }
        case .conversationTurn(let turn):
            for block in turn.items.reversed() {
                if case .assistant = block {
                    return block.id
                }
            }
        }
    }
    return nil
}

func visibleTimelineBlocks(
    windowedBlocks: [ChatTimelineItem],
    liveWork: WorkActivityBlock?
) -> [ChatTimelineItem] {
    guard let liveWork,
          let injectable = ChatChromePolicy.liveWorkForTimelineInjection(
            liveWork,
            timelineBlocks: windowedBlocks
          )
    else {
        return windowedBlocks
    }
    return windowedBlocks + [.workActivity(WorkActivityPresentation(block: injectable))]
}

func timelineContainsWorkActivity(for live: WorkActivityBlock, in blocks: [ChatTimelineItem]) -> Bool {
    ChatChromePolicy.timelineContainsWorkActivity(for: live, in: blocks)
}

func shouldRenderVisualItem(
    _ item: ChatVisualTimelineItem,
    hasRealContent: Bool,
    settlingAssistantId: String?
) -> Bool {
    switch item {
    case .single(let block):
        if block.isSystem, !hasRealContent {
            return false
        }
        if case .assistant(let presentation) = block {
            return presentation.id != settlingAssistantId
        }
        return true
    case .conversationTurn(let turn):
        if let settlingAssistantId {
            return turn.items.contains { block in
                switch block {
                case .assistant(let presentation):
                    return presentation.id != settlingAssistantId
                default:
                    return true
                }
            }
        }
        return true
    }
}

private extension ChatTimelineItem {
    var belongsToAssistantConversationTurn: Bool {
        ChatOutlinePlacement.belongsToTurn(self)
    }
}

struct ChatTimelineBuilder {
    let mode: MokunSurfaceMode
    var workspaceRoot: String = ""
    var sessionId: String = ""
    /// Files this chat kept in the project: where a message names them → where they are now.
    var keptRedirects: [String: String] = [:]
    /// Set by the off-main rebuild: a superseded build stops early and its
    /// partial result is discarded by the caller.
    var yieldsWhenCancelled: Bool = false

    func build(messages: [StoreMessage]) -> [ChatTimelineItem] {
        // Outline rows (chapters, side tasks) never join a tool group; they are
        // placed around their turn after the rest of the timeline is built.
        let outlineRows = messages.compactMap { $0.isOutlineRow ? OutlineRowPresentation(message: $0) : nil }
        let items = buildItems(messages: outlineRows.isEmpty ? messages : messages.filter { !$0.isOutlineRow })
        if yieldsWhenCancelled, Task.isCancelled { return items }
        return ChatOutlinePlacement.place(outlineRows, into: items, orderedMessages: messages)
    }

    private func buildItems(messages: [StoreMessage]) -> [ChatTimelineItem] {
        let blocks = groupMessages(messages, yieldsWhenCancelled: yieldsWhenCancelled)
        if yieldsWhenCancelled, Task.isCancelled { return [] }
        let turnArtifacts = assistantTurnArtifactSnapshots(
            messages: messages,
            mode: mode,
            workspaceRoot: workspaceRoot,
            sessionId: sessionId,
            keptRedirects: keptRedirects,
            yieldsWhenCancelled: yieldsWhenCancelled
        )
        var items: [ChatTimelineItem] = []
        let latestAssistantId = messages.last(where: { $0.isAssistant })?.id
        let talkDividers = TalkSessionDivider.titles(for: messages.map { .init(id: $0.id, startedAt: $0.talk?.startedAt, createdAt: $0.createdAt) })

        for block in blocks {
            if yieldsWhenCancelled, Task.isCancelled { return items }
            switch block {
            case .user(let message):
                items.append(.user(UserMessagePresentation(
                    message: message,
                    footerTimestamp: formatMessageTimestamp(message.createdAt),
                    talkDivider: talkDividers[message.id]
                )))
            case .assistant(let message, let precedingUser):
                // The runtime put every source the answer's `[n]` markers index on the
                // message (`answerSourceList`, uncapped); nothing is re-collected here.
                let citations = message.citations ?? []
                let markdownText = AssistantMessagePresentation.answerMarkdown(from: message.text, citations: citations)
                let artifacts = turnArtifacts[message.id] ?? AssistantTurnArtifacts()
                items.append(.assistant(AssistantMessagePresentation(
                    message: message,
                    precedingUserMessage: precedingUser,
                    citations: citations,
                    markdownText: markdownText,
                    copyText: ChatCitationFormatter.plainText(from: markdownText, citations: citations),
                    footerTimestamp: assistantFooterTimestamp(message, precedingUser: precedingUser),
                    createdFiles: artifacts.createdFiles,
                    filesChanged: artifacts.filesChanged,
                    diffPreviews: artifacts.diffPreviews,
                    diffHydrationSources: artifacts.diffHydrationSources,
                    isLatestInSession: message.id == latestAssistantId
                )))
            case .toolGroup(let messages):
                // `groupMessages` always ends in coalesceWorkActivityBlocks, which
                // folds every tool group into a work block — this arm only exists
                // for exhaustiveness. Route it through the SAME rail renderer so a
                // future producer can never resurrect a second tool-row style.
                let firstId = messages.first?.id ?? "empty"
                items.append(.workActivity(WorkActivityPresentation(
                    block: WorkActivityBlock(id: "work_\(firstId)", items: [.tools(messages)])
                )))
            case .workActivity(let block):
                items.append(.workActivity(WorkActivityPresentation(block: block)))
            case .subAgent(let name, let startMessage, let content, let endMessage):
                items.append(.subAgent(
                    name: name,
                    startMessage: startMessage,
                    content: content,
                    endMessage: endMessage
                ))
            case .system(let message):
                items.append(.system(message))
            }
        }

        return items
    }

    func hasRealContent(_ items: [ChatTimelineItem]) -> Bool {
        items.contains { !$0.isSystem }
    }

    private func assistantFooterTimestamp(
        _ message: StoreMessage,
        precedingUser: StoreMessage?
    ) -> String {
        if let precedingUser,
           let duration = durationString(from: precedingUser.createdAt, to: message.createdAt) {
            return "\(formatMessageTimestamp(message.createdAt)) · \(duration)"
        }
        return formatMessageTimestamp(message.createdAt)
    }

}

/// Derives chat artifacts in one transcript pass. Tool candidates and legacy
/// diff stats are accumulated as they arrive; each assistant receives a
/// snapshot of its current user turn, preserving the old `(user, assistant]`
/// boundaries without rescanning an ever-growing prefix.
private func assistantTurnArtifactSnapshots(
    messages: [StoreMessage],
    mode: MokunSurfaceMode,
    workspaceRoot: String,
    sessionId: String,
    keptRedirects: [String: String],
    yieldsWhenCancelled: Bool
) -> [String: AssistantTurnArtifacts] {
    var snapshots: [String: AssistantTurnArtifacts] = [:]
    var fileStats: [String: (additions: Int, deletions: Int)] = [:]
    var fileOrder: [String] = []
    var hydrationSources: [DiffStatsPlane.HydrationSource] = []
    var seenHydrationPaths = Set<String>()
    var diffPreviews: [ToolDiffPreviewData] = []
    var seenDiffPaths = Set<String>()

    for message in messages {
        if yieldsWhenCancelled, Task.isCancelled { return snapshots }
        if message.isUser {
            fileStats.removeAll(keepingCapacity: true)
            fileOrder.removeAll(keepingCapacity: true)
            hydrationSources.removeAll(keepingCapacity: true)
            seenHydrationPaths.removeAll(keepingCapacity: true)
            diffPreviews.removeAll(keepingCapacity: true)
            seenDiffPaths.removeAll(keepingCapacity: true)
            continue
        }
        if let path = DiffStatsPlane.writeTarget(of: message), let presentation = message.presentation {
            if !path.isEmpty {
                if fileStats[path] == nil {
                    fileOrder.append(path)
                    fileStats[path] = (0, 0)
                }
                let stats = resolveDiffStats(for: message, presentation: presentation)
                fileStats[path]!.additions += stats.additions ?? 0
                fileStats[path]!.deletions += stats.deletions ?? 0
            }
        }
        if mode == .code, message.isTool || message.toolName != nil {
            if let source = DiffStatsPlane.hydrationSource(for: message, seenPaths: &seenHydrationPaths) {
                hydrationSources.append(source)
            }
            if let structured = message.presentation?.diff,
               !structured.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
               message.textDeferred != true {
                for preview in ToolDiffPreviewData.parseAll(
                    toolName: message.toolName,
                    text: "",
                    structuredDiff: structured
                ) where seenDiffPaths.insert(preview.path).inserted {
                    diffPreviews.append(preview)
                }
            }
        }
        guard message.isAssistant else { continue }

        let filesChanged: TurnFilesChangedSummary?
        if let summary = message.turnPresentation?.filesChanged, !summary.files.isEmpty {
            filesChanged = summary
        } else if let steps = message.turnPresentation?.steps, !steps.isEmpty {
            filesChanged = legacyFilesChangedSummary(from: steps)
        } else if fileOrder.isEmpty {
            filesChanged = nil
        } else {
            let files = fileOrder.map { path in
                let counts = fileStats[path]!
                return TurnFilesChangedFile(
                    path: path,
                    displayName: (path as NSString).lastPathComponent,
                    additions: counts.additions,
                    deletions: counts.deletions
                )
            }
            filesChanged = TurnFilesChangedSummary(
                files: files,
                totalAdditions: files.reduce(0) { $0 + $1.additions },
                totalDeletions: files.reduce(0) { $0 + $1.deletions }
            )
        }
        snapshots[message.id] = AssistantTurnArtifacts(
            createdFiles: mode == .chat
                ? ChatCreatedFileScan.cards(
                    for: message.turnPresentation?.deliverableFiles,
                    workspaceRoot: workspaceRoot,
                    sessionId: sessionId,
                    keptRedirects: keptRedirects
                )
                : [],
            filesChanged: filesChanged,
            diffPreviews: diffPreviews,
            diffHydrationSources: hydrationSources
        )
    }
    return snapshots
}

private struct AssistantTurnArtifacts {
    var createdFiles: [ChatCreatedFile] = []
    var filesChanged: TurnFilesChangedSummary? = nil
    var diffPreviews: [ToolDiffPreviewData] = []
    var diffHydrationSources: [DiffStatsPlane.HydrationSource] = []
}
