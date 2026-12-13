import Foundation

enum MessageBlock: Identifiable {
    case user(StoreMessage)
    case assistant(StoreMessage, precedingUser: StoreMessage?)
    case toolGroup([StoreMessage])
    case workActivity(WorkActivityBlock)
    case subAgent(name: String, startMessage: StoreMessage, content: [StoreMessage], endMessage: StoreMessage?)
    case system(StoreMessage)

    var id: String {
        switch self {
        case .user(let message): return "u_\(message.id)"
        case .assistant(let message, _): return "a_\(message.id)"
        case .toolGroup(let messages): return "tg_\(messages.first?.id ?? "empty")"
        case .workActivity(let block): return block.id
        case .subAgent(_, let startMessage, _, _): return "sa_\(startMessage.id)"
        case .system(let message): return "sys_\(message.id)"
        }
    }
}

enum WorkActivityItem: Identifiable {
    case thinking(StoreMessage)
    case tools([StoreMessage])

    var id: String {
        switch self {
        case .thinking(let message): return "think_\(message.id)"
        case .tools(let messages): return "tools_\(messages.first?.id ?? "empty")"
        }
    }

    var messageIds: [String] {
        switch self {
        case .thinking(let message): return [message.id]
        case .tools(let messages): return messages.map(\.id)
        }
    }
}

struct WorkActivityBlock {
    let id: String
    let items: [WorkActivityItem]
    let activeToolName: String?

    init(id: String, items: [WorkActivityItem], activeToolName: String? = nil) {
        self.id = id
        self.items = items
        self.activeToolName = activeToolName
    }

    var messageIds: [String] {
        items.flatMap(\.messageIds)
    }
}

func shouldDisplayMessage(_ message: StoreMessage) -> Bool {
    if message.audience == .control {
        return false
    }
    if message.isSystem && isHiddenSystemNotice(message) {
        return false
    }
    if message.isAssistant {
        let cleanText = stripXmlToolMarkup(message.text.trimmingCharacters(in: .whitespacesAndNewlines))
        let hasText = !cleanText.isEmpty
        let hasReasoning = !displayableReasoningText(message.reasoning).isEmpty
        return hasText || hasReasoning
    }
    return true
}

/// Legacy text hide for stored notices that carry neither a `noticeKind` nor
/// `audience == .control`; the runtime hides harness-only rows by audience at
/// the writer, so a notice with a kind never reads its text here.
func isHiddenSystemNotice(_ message: StoreMessage) -> Bool {
    guard message.noticeKind == nil else { return false }
    let text = message.text
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let lower = trimmed.lowercased()
    return trimmed.hasPrefix("↩ Session restored")
        || lower == "generation stopped by user."
        || lower == "generation stopped by user"
        || lower.hasPrefix("generation paused by user.")
        || lower.contains("press [enter] to resume")
}

func createsVisibleBlock(_ message: StoreMessage) -> Bool {
    if message.isUser || message.isTool { return true }
    if message.isAssistant { return shouldDisplayMessage(message) }
    if subAgentRunStartName(message) != nil { return true }
    let cleanText = stripXmlToolMarkup(message.text.trimmingCharacters(in: .whitespacesAndNewlines))
    return !cleanText.isEmpty
}

private func isReasoningOnlyAssistant(_ message: StoreMessage) -> Bool {
    guard message.isAssistant else { return false }
    let cleanText = stripXmlToolMarkup(message.text.trimmingCharacters(in: .whitespacesAndNewlines))
    let reasoning = displayableReasoningText(message.reasoning)
    return cleanText.isEmpty && !reasoning.isEmpty
}

func groupMessages(_ messages: [StoreMessage], yieldsWhenCancelled: Bool = false) -> [MessageBlock] {
    var visibleMessages: [StoreMessage] = []
    for message in toolTimelineMessages(messages) {
        if yieldsWhenCancelled, Task.isCancelled { return [] }
        if shouldDisplayMessage(message), !subAgentRunIsRailAnchored(message) { visibleMessages.append(message) }
    }

    // Sub-agent progress (▸ [Name]: …) and end notices are collected by name so
    // parallel agents don't swallow each other's rows, and expand shows a real rail.
    // Nothing is claimed up front: rows are claimed only when a start notice
    // actually consumes them. A transcript window that opens after the start
    // row therefore renders its progress rows as plain system rows instead of
    // claiming them into a block that never gets built.
    var progressByAgent: [String: [StoreMessage]] = [:]
    var endNoticesByAgent: [String: [StoreMessage]] = [:]
    var claimedMessageIds = Set<String>()
    for message in visibleMessages {
        if let (agentName, _) = parseSubAgentContent(message.text) {
            progressByAgent[subAgentGroupingKey(agentName), default: []].append(message)
            continue
        }
        if let notice = parseSubAgentLifecycleNotice(message.text),
           notice.kind != .started {
            endNoticesByAgent[subAgentGroupingKey(notice.name), default: []].append(message)
        }
    }

    var blocks: [MessageBlock] = []
    var lastUserMessage: StoreMessage?
    var i = 0
    while i < visibleMessages.count {
        let message = visibleMessages[i]
        if claimedMessageIds.contains(message.id) {
            i += 1
            continue
        }
        if message.isUser {
            lastUserMessage = message
            blocks.append(.user(message))
            i += 1
        } else if message.isAssistant {
            if shouldDisplayMessage(message) { blocks.append(.assistant(message, precedingUser: lastUserMessage)) }
            i += 1
        } else if message.isTool {
            var toolMessages: [StoreMessage] = []
            while i < visibleMessages.count {
                let next = visibleMessages[i]
                if claimedMessageIds.contains(next.id) {
                    i += 1
                    continue
                }
                if next.isTool {
                    toolMessages.append(next)
                    i += 1
                    continue
                }
                if !createsVisibleBlock(next) {
                    i += 1
                    continue
                }
                break
            }
            if !toolMessages.isEmpty { blocks.append(.toolGroup(toolMessages)) }
        } else if let startName = subAgentRunStartName(message) {
            let key = subAgentGroupingKey(startName)
            let startOrder = message.order
            // A run record carries its own steps and end: name-keyed notices (the only link a
            // legacy transcript has) never attach to it, so two agents sharing a name stay apart.
            let hasRecord = message.subAgentRun != nil
            // Rows up to this run's end notice (or +∞ for a still-running
            // agent) belong to THIS block — a rerun's rows must not leak into
            // the first run's expand rail.
            let endOrder = hasRecord ? Int.max : (endNoticesByAgent[key] ?? [])
                .filter { $0.order > startOrder }
                .map(\.order)
                .min() ?? Int.max
            let contentMessages = hasRecord ? [] : (progressByAgent[key] ?? []).filter {
                $0.order > startOrder && $0.order < endOrder
            }
            for content in contentMessages {
                claimedMessageIds.insert(content.id)
            }
            let endMessage = hasRecord ? nil : (endNoticesByAgent[key] ?? []).first { $0.order == endOrder }
            if let endMessage {
                claimedMessageIds.insert(endMessage.id)
                endNoticesByAgent[key]?.removeAll { $0.id == endMessage.id }
            }
            blocks.append(.subAgent(
                name: startName,
                startMessage: message,
                content: contentMessages,
                endMessage: endMessage
            ))
            i += 1
        } else {
            blocks.append(.system(message))
            i += 1
        }
    }
    return coalesceWorkActivityBlocks(blocks)
}

private func subAgentGroupingKey(_ name: String) -> String {
    name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
}

/// Builds a collapsed work-activity preview for the current agent turn while
/// generation is still running. Thinking and tools stay grouped (premium) but
/// update live with counts and shimmer instead of waiting for the final answer.
func buildLiveWorkActivityBlock(
    messages: [StoreMessage],
    generating: Bool,
    activeTool: String? = nil
) -> WorkActivityBlock? {
    guard generating else { return nil }
    let normalizedActiveTool = activeTool?
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .lowercased()
    guard let lastUserIndex = messages.lastIndex(where: { $0.isUser }) else {
        guard let normalizedActiveTool, !normalizedActiveTool.isEmpty else { return nil }
        return WorkActivityBlock(
            id: "work_live_tool_\(normalizedActiveTool)",
            items: [],
            activeToolName: normalizedActiveTool
        )
    }

    let tail = toolTimelineMessages(Array(messages[(lastUserIndex + 1)...]))
    if tail.isEmpty {
        guard let normalizedActiveTool, !normalizedActiveTool.isEmpty else { return nil }
        return WorkActivityBlock(
            id: "work_live_tool_\(normalizedActiveTool)",
            items: [],
            activeToolName: normalizedActiveTool
        )
    }

    var items: [WorkActivityItem] = []
    var index = 0
    while index < tail.count {
        let message = tail[index]
        if message.isAssistant {
            let cleanText = stripXmlToolMarkup(message.text.trimmingCharacters(in: .whitespacesAndNewlines))
            let reasoning = displayableReasoningText(message.reasoning)
            if !cleanText.isEmpty {
                let hasLaterWork = tail[(index + 1)...].contains { later in
                    if later.isTool { return true }
                    guard later.isAssistant else { return false }
                    let laterText = stripXmlToolMarkup(later.text.trimmingCharacters(in: .whitespacesAndNewlines))
                    let laterReasoning = displayableReasoningText(later.reasoning)
                    return laterText.isEmpty && !laterReasoning.isEmpty
                }
                if !hasLaterWork {
                    return nil
                }
                index += 1
                continue
            }
            if !reasoning.isEmpty {
                items.append(.thinking(message))
            }
            index += 1
        } else if message.isTool {
            var toolMessages: [StoreMessage] = []
            while index < tail.count, tail[index].isTool {
                toolMessages.append(tail[index])
                index += 1
            }
            if !toolMessages.isEmpty {
                items.append(.tools(toolMessages))
            }
        } else {
            index += 1
        }
    }

    guard !items.isEmpty else {
        guard let normalizedActiveTool, !normalizedActiveTool.isEmpty else { return nil }
        return WorkActivityBlock(
            id: "work_live_tool_\(normalizedActiveTool)",
            items: [],
            activeToolName: normalizedActiveTool
        )
    }
    let anchor = items.first?.messageIds.first ?? "live"
    return WorkActivityBlock(
        id: "work_live_\(anchor)",
        items: items,
        activeToolName: normalizedActiveTool
    )
}

private func mergeConsecutiveToolItems(_ items: [WorkActivityItem]) -> [WorkActivityItem] {
    var merged: [WorkActivityItem] = []
    var pendingTools: [StoreMessage] = []

    func flushTools() {
        guard !pendingTools.isEmpty else { return }
        merged.append(.tools(pendingTools))
        pendingTools.removeAll()
    }

    for item in items {
        switch item {
        case .tools(let messages):
            pendingTools.append(contentsOf: messages)
        default:
            flushTools()
            merged.append(item)
        }
    }
    flushTools()
    return merged
}

private func coalesceWorkActivityBlocks(_ blocks: [MessageBlock]) -> [MessageBlock] {
    var result: [MessageBlock] = []
    var pending: [WorkActivityItem] = []

    func flushPending() {
        guard !pending.isEmpty else { return }
        let items = mergeConsecutiveToolItems(pending)
        if items.count == 1, case .thinking(let message) = items[0] {
            result.append(.assistant(message, precedingUser: nil))
        } else if items.allSatisfy({ if case .tools = $0 { return true }; return false }) {
            let toolMessages = items.flatMap { item -> [StoreMessage] in
                if case .tools(let messages) = item { return messages }
                return []
            }
            let firstId = toolMessages.first?.id ?? "empty"
            result.append(.workActivity(WorkActivityBlock(id: "work_\(firstId)", items: [.tools(toolMessages)])))
        } else {
            let firstId = items.first?.messageIds.first ?? "empty"
            result.append(.workActivity(WorkActivityBlock(id: "work_\(firstId)", items: items)))
        }
        pending.removeAll()
    }

    for block in blocks {
        switch block {
        case .assistant(let message, _) where isReasoningOnlyAssistant(message):
            pending.append(.thinking(message))
        case .toolGroup(let messages):
            pending.append(.tools(messages))
        default:
            flushPending()
            result.append(block)
        }
    }

    flushPending()
    return result
}
