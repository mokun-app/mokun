import Foundation

/// Tool activity presentation helpers for chat rails.
///
/// **Primary path:** `StoreMessage.presentation` / `turnPresentation` from the
/// runtime presentation plane (AGENTS.md).
///
/// **Fallback:** toolName → display title / SF Symbol only. Titles are never
/// scraped from glyph prefixes (`⚙ …`); `stripLegacyHarnessToolChrome`
/// sanitizes legacy *output* text only.
struct ToolActivityPresentation {
    let title: String
    let subtitle: String
    let detail: String
    let icon: String
    let status: String
    let rawOutput: String
}

/// Residue-only SF Symbol for sessions without `presentation` / `turnPresentation`.
/// Maps through the same `PresentationIcon` families as runtime
/// `resolveToolPresentationIcon` — not a second per-tool catalog. New tools
/// inherit icons from the runtime plane; do not add cases here.
func toolIconName(for toolName: String) -> String {
    presentationSymbolName(legacyFallbackPresentationIcon(for: toolName))
}

/// Family/prefix mirror of `resolveToolPresentationIcon` (runtime presentation plane).
func legacyFallbackPresentationIcon(for toolName: String) -> PresentationIcon {
    let name = toolName.lowercased()
    if name == "workspace_read"
        || name == "workspace_pwd"
        || name == "workspace_ls"
        || name == "workspace_reduce"
        || name == "workspace_read_skeleton"
        || name == "workspace_read_symbol"
        || name == "read_artifact"
        || name == "read_skill_file"
        || name == "get_artifact_craft"
        || name == "get_artifact_template"
    {
        return .read
    }
    if name == "workspace_create"
        || name == "workspace_write"
        || name == "workspace_edit"
        || name == "workspace_edit_anchored"
        || name == "workspace_replace"
        || name == "workspace_replace_symbol"
        || name == "workspace_rename_symbol"
        || name == "workspace_append"
        || name == "workspace_delete"
        || name == "workspace_move"
        || name == "create_artifact"
        || name.hasPrefix("create_") && name.hasSuffix("_artifact")
        || name == "update_artifact"
        || name == "patch_artifact"
    {
        return .write
    }
    if name.hasPrefix("shell_") { return .terminal }
    if name == "web_search"
        || name == "deep_research"
        || name == "workspace_search"
        || name == "workspace_glob"
        || name == "workspace_find_references"
        || name == "workspace_search_structural"
        || name == "scip_index_workspace"
        || name == "search_project_knowledge"
        || name == "search_docs"
    {
        return .search
    }
    if name == "web_fetch" || name == "web_collect" || name == "download_file" {
        return .web
    }
    if name.hasPrefix("git") { return .git }
    if name == "create_document" || name == "create_spreadsheet" || name == "create_presentation" { return .document }
    if name.contains("playwright") || name.contains("browser") || name == "workspace_web_smoke" {
        return .browser
    }
    if name == "recall_memories" || name == "extract_memory" || name == "index_project_knowledge" {
        return .memory
    }
    if name.hasPrefix("mcp") { return .mcp }
    return .tool
}

private let writeToolNames: Set<String> = [
    "workspace_write", "workspace_create", "workspace_edit", "workspace_replace", "workspace_append"
]
private let webToolNames: Set<String> = [
    "web_search", "web_fetch", "web_collect", "deep_research", "download_file"
]
private let knowledgeToolNames: Set<String> = [
    "index_project_knowledge", "search_project_knowledge"
]

func toolActivityPresentation(for message: StoreMessage) -> ToolActivityPresentation {
    let raw = message.text.trimmingCharacters(in: .whitespacesAndNewlines)

    // Structured presentation is the primary path (AGENTS.md chat presentation plane).
    if let presentation = message.presentation {
        let structuredStatus = toolPhaseLabel(presentation.phase)
        return ToolActivityPresentation(
            title: presentation.title,
            subtitle: presentation.subtitle ?? toolDisplayName(message.toolName),
            detail: presentation.summary,
            icon: message.isError == true ? "xmark.circle.fill" : presentationSymbolName(presentation.icon),
            status: structuredStatus,
            rawOutput: raw
        )
    }

    // Without `presentation` the label comes from toolName → display name / SF
    // Symbol only — never from ⚙/✓ string scraping.
    let name = message.toolName?.lowercased() ?? ""
    let status = toolStatus(for: message)
    let icon = message.isError == true ? "xmark.circle.fill" : toolIconName(for: name)
    let title = toolNameFallbackTitle(toolName: name, status: status)
    let subtitle = toolNameFallbackSubtitle(toolName: name)
    let detail: String = {
        if let command = message.presentation?.command?.trimmingCharacters(in: .whitespacesAndNewlines),
           !command.isEmpty {
            return command.hasPrefix("$") ? command : "$ \(command)"
        }
        if let path = message.presentation?.targetPath?.trimmingCharacters(in: .whitespacesAndNewlines),
           !path.isEmpty {
            return path
        }
        let cleaned = stripLegacyHarnessToolChrome(raw)
        if cleaned.count > 120 {
            return String(cleaned.prefix(117)) + "…"
        }
        return cleaned
    }()

    return ToolActivityPresentation(
        title: title,
        subtitle: subtitle,
        detail: detail.isEmpty ? toolDisplayName(message.toolName) : detail,
        icon: icon,
        status: status,
        rawOutput: raw
    )
}

/// Family titles when structured presentation is absent — not a per-tool label table.
private func toolNameFallbackTitle(toolName name: String, status: String) -> String {
    if name.isEmpty { return String(localized: "Tool") }
    if name == "loop_recovery" { return String(localized: "Recovered from loop") }
    switch legacyFallbackPresentationIcon(for: name) {
    case .terminal:
        if status == "Failed" { return String(localized: "Command") }
        return status == "Done" ? String(localized: "Ran") : String(localized: "Running")
    case .read:
        return String(localized: "Read")
    case .write:
        if name == "workspace_create" { return status == "Done" ? String(localized: "Created") : String(localized: "Creating") }
        return status == "Done" ? String(localized: "Edited") : String(localized: "Editing")
    case .search where name == "web_search":
        return String(localized: "Searched web")
    case .web where name == "web_fetch":
        return String(localized: "Fetched page")
    case .search where name == "deep_research":
        return status == "Done" ? String(localized: "Deep research") : String(localized: "Researching")
    default:
        return toolDisplayName(name)
    }
}

private func toolNameFallbackSubtitle(toolName name: String) -> String {
    if name.isEmpty { return String(localized: "Tool") }
    if name.hasPrefix("shell_") { return String(localized: "Terminal") }
    if name.hasPrefix("git") { return String(localized: "Git") }
    if name.hasPrefix("mcp") { return "MCP" }
    if webToolNames.contains(name) { return String(localized: "Web") }
    if knowledgeToolNames.contains(name) { return String(localized: "Knowledge") }
    switch legacyFallbackPresentationIcon(for: name) {
    case .read, .write, .document:
        return String(localized: "Project")
    default:
        if name.hasPrefix("workspace_") || name.hasPrefix("create_") || name.hasPrefix("update_") {
            return String(localized: "Project")
        }
        return String(localized: "Tool")
    }
}

/// Finite harness chrome prefixes on legacy tool *output* text — sanitization only,
/// never the source of tool titles.
func stripLegacyHarnessToolChrome(_ text: String) -> String {
    var s = text.trimmingCharacters(in: .whitespacesAndNewlines)
    for prefix in ["◎ ", "⚙ ", "✓ ", "✗ ", "▶ ", "▸ ", "[x] ", "[✗] ", "🖼 ", "📁 "] {
        if s.hasPrefix(prefix) {
            s = String(s.dropFirst(prefix.count))
            break
        }
    }
    if s.hasSuffix("...") { s = String(s.dropLast(3)) }
    return s.trimmingCharacters(in: .whitespacesAndNewlines)
}

func toolDetailText(_ text: String) -> String {
    var s = stripLegacyHarnessToolChrome(text)
    if let colonRange = s.range(of: ": ") {
        s = String(s[colonRange.upperBound...])
    } else {
        let parts = s.components(separatedBy: " ")
        if parts.count >= 2 {
            s = parts.dropFirst().joined(separator: " ")
        }
    }
    return s.trimmingCharacters(in: .whitespacesAndNewlines)
}

private func normalizedToolPath(_ value: String) -> String? {
    sanitizeRelativeToolPath(value)?.lowercased()
}

func fileToolRelativePath(for message: StoreMessage) -> String? {
    guard message.isTool, message.isError != true else { return nil }
    guard writeToolNames.contains(message.toolName?.lowercased() ?? "") else { return nil }
    if let diffPath = ToolDiffPreviewData.parse(toolName: message.toolName, text: message.text)?.path {
        return sanitizeRelativeToolPath(diffPath)
    }
    return sanitizeRelativeToolPath(toolDetailText(message.text))
}

private func sanitizeRelativeToolPath(_ value: String) -> String? {
    var path = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !path.isEmpty else { return nil }
    if let arrowRange = path.range(of: "→") {
        path = String(path[arrowRange.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    if let colonRange = path.range(of: ": ") {
        path = String(path[colonRange.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    if path.hasPrefix("`"), path.hasSuffix("`"), path.count >= 2 {
        path = String(path.dropFirst().dropLast())
    }
    path = path.trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))
    path = path.replacingOccurrences(of: "\\", with: "/")
    return path.isEmpty ? nil : path
}

func toolDisplayName(_ toolName: String?) -> String {
    let raw = toolName ?? "tool"
    let cleaned = raw
        .replacingOccurrences(of: "mcp__", with: "")
        .replacingOccurrences(of: "mcp--", with: "")
        .replacingOccurrences(of: "__", with: " ")
        .replacingOccurrences(of: "_", with: " ")
        .replacingOccurrences(of: "-", with: " ")
    return cleaned
        .split(separator: " ")
        .map { word in
            let lower = word.lowercased()
            if lower == "api" || lower == "url" { return lower.uppercased() }
            return lower.prefix(1).uppercased() + lower.dropFirst()
        }
        .joined(separator: " ")
}

func toolStatus(for message: StoreMessage) -> String {
    if let phase = message.presentation?.phase { return toolPhaseLabel(phase) }
    switch message.toolOutcome?.status {
    case "ok": return toolPhaseLabel(.completed)
    case "ok_partial": return String(localized: "Partial")
    case "error": return toolPhaseLabel(.failed)
    default: break
    }
    if message.isError == true { return toolPhaseLabel(.failed) }
    let text = message.text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if text.hasPrefix("✓") || text.contains("success") { return toolPhaseLabel(.completed) }
    if text.hasPrefix("✗") || text.contains("error") || text.contains("failed") { return toolPhaseLabel(.failed) }
    return toolPhaseLabel(.running)
}

private func toolPhaseLabel(_ phase: PresentationPhase) -> String {
    switch phase {
    case .running, .pending: return String(localized: "Running")
    case .failed: return String(localized: "Failed")
    case .cancelled: return String(localized: "Cancelled")
    case .completed: return String(localized: "Done")
    }
}

/// True when the transcript already carries structured tool/turn presentation
/// (modern path). Legacy merge/dedupe heuristics are then unnecessary.
func sessionHasStructuredToolData(_ messages: [StoreMessage]) -> Bool {
    messages.contains { message in
        if message.turnPresentation != nil { return true }
        if message.isTool, message.presentation != nil { return true }
        return false
    }
}

private func presentationRank(_ message: StoreMessage) -> Int {
    switch message.presentation?.phase {
    case .failed: return 3
    case .cancelled: return 3
    case .completed: return 2
    case .running: return 1
    case .pending: return 0
    case .none: return -1
    }
}

/// Collapse start+result for the same toolCallId without grepping prose status.
/// Used when structured presentation is present.
func collapseToolMessagesByCallId(_ messages: [StoreMessage]) -> [StoreMessage] {
    collapsingToolCalls(messages) { old, new in presentationRank(new) >= presentationRank(old) }
}

/// One slot per tool call (name + call id), scoped to a turn: the first message keeps the
/// position, `replaces` decides whether a later message of the same call takes it over.
private func collapsingToolCalls(
    _ messages: [StoreMessage],
    replaces: (_ existing: StoreMessage, _ incoming: StoreMessage) -> Bool
) -> [StoreMessage] {
    var result: [StoreMessage] = []
    var indexByKey: [String: Int] = [:]

    for message in messages {
        if message.isUser { indexByKey.removeAll() }
        guard message.isTool, let key = toolCallKey(for: message) else {
            result.append(message)
            continue
        }
        if let existingIndex = indexByKey[key] {
            if replaces(result[existingIndex], message) { result[existingIndex] = message }
        } else {
            indexByKey[key] = result.count
            result.append(message)
        }
    }
    return result
}

private func toolCallKey(for message: StoreMessage) -> String? {
    guard let callId = message.toolCallId?.trimmingCharacters(in: .whitespacesAndNewlines),
          !callId.isEmpty else { return nil }
    return "\(message.toolName?.lowercased() ?? "")|call:\(callId)"
}

/// Timeline path: structured collapse when available, else legacy merge heuristics.
/// When reconnecting with live `toolCallRecords`, ToolRows already prefers those
/// for Running status; this path only sees the message transcript.
func toolTimelineMessages(_ messages: [StoreMessage]) -> [StoreMessage] {
    if sessionHasStructuredToolData(messages) {
        return collapseToolMessagesByCallId(messages)
    }
    return mergeToolCallMessages(messages)
}

/// Activity detail path: structured collapse when any message has presentation.
func activityMessagesForDisplay(_ messages: [StoreMessage]) -> [StoreMessage] {
    if messages.contains(where: { $0.presentation != nil }) {
        return collapseToolMessagesByCallId(messages)
    }
    return dedupedActivityMessages(messages)
}

private func hostLabel(from value: String) -> String? {
    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }
    if let url = URL(string: trimmed), let host = url.host {
        return host.replacingOccurrences(of: "www.", with: "")
    }
    if let range = trimmed.range(of: #"https?://[^\s`'")\]]+"#, options: .regularExpression) {
        let urlText = String(trimmed[range])
        if let url = URL(string: urlText), let host = url.host {
            return host.replacingOccurrences(of: "www.", with: "")
        }
    }
    return nil
}

private func compactTarget(_ value: String, fallback: String = "") -> String {
    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return fallback }
    if let host = hostLabel(from: trimmed) { return host }
    if trimmed.count > 90 {
        return String(trimmed.prefix(42)) + "…" + String(trimmed.suffix(28))
    }
    return trimmed
}


private func toolActivityKey(for message: StoreMessage) -> String {
    if let key = toolCallKey(for: message) { return key }
    let name = message.toolName?.lowercased() ?? ""
    let presentation = toolActivityPresentation(for: message)
    let normalizedDetail = normalizedToolPath(presentation.detail) ?? presentation.detail.lowercased()
    return "\(name)|\(normalizedDetail)"
}

/// Legacy-only for sessions without `presentation` / `turnPresentation`
/// (and without a live `toolCallRecords` projection). Prefer
/// `toolTimelineMessages` / `activityMessagesForDisplay`, which already take
/// the structured path when that data exists. Do NOT delete — unit tests and
/// old session restores still depend on these merge/dedupe heuristics.
///
/// Collapses the start-placeholder ("⚙ creating…", status Running) and the
/// result message of the SAME tool call into one message, keeping the earliest
/// position and the most final payload. Without this, a thinking message
/// between placeholder and result splits them into separate activity groups —
/// the action renders twice and the placeholder spins "Running" forever.
/// Keyed strictly by toolCallId and scoped per turn (reset at each user
/// message) so models that reuse ids like "call_1" across turns can't merge
/// unrelated actions.
func mergeToolCallMessages(_ messages: [StoreMessage]) -> [StoreMessage] {
    collapsingToolCalls(messages) { old, new in
        let oldStatus = toolStatus(for: old)
        let newStatus = toolStatus(for: new)
        return newStatus == "Failed" || newStatus == "Done" || oldStatus == "Running"
    }
}

/// Legacy-only for sessions without `presentation` / `turnPresentation`.
/// Prefer `activityMessagesForDisplay` (structured collapse when presentation
/// exists). Live Running/Done status should prefer non-empty `toolCallRecords`
/// from AgentState when available (see ToolRows). Do NOT delete — tests depend
/// on this dedupe path for old transcripts.
func dedupedActivityMessages(_ messages: [StoreMessage]) -> [StoreMessage] {
    var ordered: [StoreMessage] = []
    var indexByKey: [String: Int] = [:]

    for message in messages {
        let key = toolActivityKey(for: message)
        if let existingIndex = indexByKey[key] {
            let oldStatus = toolStatus(for: ordered[existingIndex])
            let newStatus = toolStatus(for: message)
            if newStatus == "Failed" || newStatus == "Done" || oldStatus == "Running" {
                ordered[existingIndex] = message
            }
        } else {
            indexByKey[key] = ordered.count
            ordered.append(message)
        }
    }
    return ordered
}
