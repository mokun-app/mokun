import Foundation
import MokunGUIKit

enum MessageBlock: Identifiable {
    case user(StoreMessage)
    case assistant(StoreMessage, precedingUser: StoreMessage?)
    case toolGroup([StoreMessage])
    case workActivity(WorkActivityBlock)
    case subAgent(name: String, startMessage: StoreMessage)
    case system(StoreMessage)

    var id: String {
        switch self {
        case .user(let message): return "u_\(message.id)"
        case .assistant(let message, _): return "a_\(message.id)"
        case .toolGroup(let messages): return "tg_\(messages.first?.id ?? "empty")"
        case .workActivity(let block): return block.id
        case .subAgent(_, let startMessage): return "sa_\(startMessage.id)"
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

    var toolMessages: [StoreMessage] {
        items.flatMap { item -> [StoreMessage] in
            if case .tools(let messages) = item { return messages }
            return []
        }
    }
}

extension StoreMessage {
    /// The assistant row that holds its turn's step rail (at most one per turn).
    var carriesRail: Bool { isAssistant && turnPresentation?.steps.isEmpty == false }

    /// A rail row with no answer of its own: the turn reads its steps from it, it draws no
    /// bubble and is never the answer the turn ends on.
    var carriesOnlyRail: Bool { carriesRail && !text.containsNonWhitespace }
}

func shouldDisplayMessage(_ message: StoreMessage) -> Bool {
    if message.audience == .control {
        return false
    }
    if message.isAssistant {
        let hasText = !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let hasReasoning = !displayableReasoningText(message.reasoning).isEmpty
        return hasText || hasReasoning || message.carriesRail
    }
    return true
}

func createsVisibleBlock(_ message: StoreMessage) -> Bool {
    if message.audience == .control { return false }
    if message.isUser || message.isTool { return true }
    if message.isAssistant { return shouldDisplayMessage(message) }
    if subAgentRunStartName(message) != nil { return true }
    return !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
}

private func isReasoningOnlyAssistant(_ message: StoreMessage) -> Bool {
    // A rail row stays an assistant item: folded into a work block, its steps would be lost.
    guard message.isAssistant, !message.carriesRail else { return false }
    let reasoning = displayableReasoningText(message.reasoning)
    return message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !reasoning.isEmpty
}

func groupMessages(_ messages: [StoreMessage], yieldsWhenCancelled: Bool = false) -> [MessageBlock] {
    var visibleMessages: [StoreMessage] = []
    for message in messages {
        if yieldsWhenCancelled, Task.isCancelled { return [] }
        if shouldDisplayMessage(message), !subAgentRunIsRailAnchored(message) { visibleMessages.append(message) }
    }

    var blocks: [MessageBlock] = []
    var lastUserMessage: StoreMessage?
    var i = 0
    while i < visibleMessages.count {
        let message = visibleMessages[i]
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
            blocks.append(.subAgent(name: startName, startMessage: message))
            i += 1
        } else {
            blocks.append(.system(message))
            i += 1
        }
    }
    return coalesceWorkActivityBlocks(blocks)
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

    let tail = messages[(lastUserIndex + 1)...].filter { $0.audience != .control }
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
            let cleanText = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
            let reasoning = displayableReasoningText(message.reasoning)
            if !cleanText.isEmpty {
                let hasLaterWork = tail[(index + 1)...].contains { later in
                    if later.isTool { return true }
                    guard later.isAssistant else { return false }
                    let laterText = later.text.trimmingCharacters(in: .whitespacesAndNewlines)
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
