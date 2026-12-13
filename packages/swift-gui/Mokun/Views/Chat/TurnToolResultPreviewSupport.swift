import SwiftUI

private func hasUnifiedDiffHunkMarker(_ source: String?) -> Bool {
    guard let source else { return false }
    return source.hasPrefix("@@")
        || source.contains("\n@@")
        || source.contains("\\n@@")
}

/// Resolve structured research preview from runtime data: citations first, then the dual-channel
/// actions (`step.actions`, the sources a research tool read).
func resolveToolResearchPreview(
    step: TurnStepSnapshot,
    message: StoreMessage?
) -> ToolWebPreviewData? {
    let toolName = step.toolName ?? message?.toolName
    guard ToolWebPreviewData.isWebTool(toolName) else { return nil }

    let queryLabel = turnToolResearchQueryLabel(step: step, message: message)
    if let citations = message?.citations, !citations.isEmpty,
       let preview = ToolWebPreviewData.fromCitations(
           citations,
           queryLabel: queryLabel,
           kind: .searchResults
       ) {
        var enriched = preview
        if let actions = step.actions ?? message?.presentation?.actions,
           let fromActions = ToolWebPreviewData.fromActions(actions, queryLabel: queryLabel, toolName: toolName) {
            enriched.findings = fromActions.findings
        }
        return enriched
    }

    let actions = step.actions ?? message?.presentation?.actions ?? []
    if let fromActions = ToolWebPreviewData.fromActions(actions, queryLabel: queryLabel, toolName: toolName),
       fromActions.hasMeaningfulExpandContent {
        return fromActions
    }

    return nil
}

private func turnToolResearchQueryLabel(step: TurnStepSnapshot, message: StoreMessage?) -> String? {
    if let query = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines), !query.isEmpty {
        return query
    }
    if let query = message?.presentation?.query?.trimmingCharacters(in: .whitespacesAndNewlines),
       !query.isEmpty {
        return query
    }
    if let query = message?.presentation?.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
       !query.isEmpty {
        return query
    }
    if let query = humanToolArgFocus(step.argsPreview ?? message?.presentation?.argsPreview) {
        return query
    }
    return nil
}

/// Tools whose question and answer live in the composer's user-input bar: a finished one stays a
/// status line in the rail (mirrors the runtime presentation and the Tauri step row).
private let composerOwnedAskTools: Set<String> = ["request_user_input", "request_run_goal"]

func resolveTurnToolRowPolicy(
    step: TurnStepSnapshot,
    message: StoreMessage?,
    density: ChatToolDensity = .standard,
    effectiveText: String? = nil,
    effectiveDiff: String? = nil
) -> TurnToolRowPolicy {
    if step.kind == .thinking { return thinkingRowPolicy(step) }
    guard step.kind == .tool else {
        return TurnToolRowPolicy(collapsedDetail: nil, expandKind: .none)
    }
    let toolName = step.toolName ?? message?.toolName
    let raw = (effectiveText ?? message?.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let detail = message?.presentation?.detail

    if step.phase == .failed || message?.isError == true {
        return failedRowPolicy(step: step, raw: raw, detail: detail)
    }
    if step.isInFlight {
        return runningRowPolicy(step: step, message: message, density: density)
    }
    if let name = toolName?.lowercased(), composerOwnedAskTools.contains(name) {
        return TurnToolRowPolicy(collapsedDetail: nil, expandKind: .none)
    }
    return finishedRowPolicy(
        step: step, message: message, density: density, raw: raw,
        diff: effectiveDiff ?? step.diff ?? message?.presentation?.diff, detail: detail
    )
}

private func thinkingRowPolicy(_ step: TurnStepSnapshot) -> TurnToolRowPolicy {
    let reasoning = displayableReasoningText(step.reasoning ?? step.summary)
    if reasoning.isEmpty {
        return TurnToolRowPolicy(collapsedDetail: nil, expandKind: .none)
    }
    if reasoning.count <= 96 {
        return TurnToolRowPolicy(collapsedDetail: reasoning, expandKind: .none)
    }
    let preview = thinkingPreviewText(reasoning, limit: 72)
    return TurnToolRowPolicy(
        collapsedDetail: preview.isEmpty ? nil : preview,
        expandKind: .thinking(full: reasoning)
    )
}

/// The runtime's failure text is the body; the row itself carries the one-line reason.
private func failedRowPolicy(
    step: TurnStepSnapshot,
    raw: String,
    detail: StepDetail?
) -> TurnToolRowPolicy {
    let reason = detail?.failureHeadline ?? turnToolFailureFallback(raw: raw, step: step)
    guard let detail, detailBodyAdds(detail, collapsed: reason) else {
        return TurnToolRowPolicy(collapsedDetail: reason, expandKind: .none)
    }
    return TurnToolRowPolicy(collapsedDetail: reason, expandKind: .detail(detail))
}

private func runningRowPolicy(
    step: TurnStepSnapshot,
    message: StoreMessage?,
    density: ChatToolDensity
) -> TurnToolRowPolicy {
    let collapsed = turnToolRunningCollapsedDetail(step: step, message: message)
    let isShell = (step.toolName ?? message?.toolName ?? "").lowercased().hasPrefix("shell_")
    let command = isShell ? shellCommandFocusLine(step: step, message: message) : nil
    let printed = step.liveOutput ?? ""
    if command != nil || !printed.isEmpty {
        let output = StepDetailOutput(preview: printed, truncated: false, command: command)
        return TurnToolRowPolicy(collapsedDetail: collapsed, expandKind: .detail(StepDetail(output: output)))
    }
    // Live progress: sources a running research tool already read (`step.actions`).
    if density.showsInlinePreviews,
       let live = resolveToolResearchPreview(step: step, message: message),
       live.hasMeaningfulExpandContent {
        return TurnToolRowPolicy(collapsedDetail: collapsed, expandKind: .web)
    }
    return TurnToolRowPolicy(collapsedDetail: collapsed, expandKind: .none)
}

/// The diff first; otherwise the typed `detail`; otherwise the sources a research tool read; otherwise no chevron.
private func finishedRowPolicy(
    step: TurnStepSnapshot,
    message: StoreMessage?,
    density: ChatToolDensity,
    raw: String,
    diff: String?,
    detail: StepDetail?
) -> TurnToolRowPolicy {
    let toolName = step.toolName ?? message?.toolName
    let collapsed = turnToolFinishedCollapsedDetail(step: step, message: message)
    let previews = density.showsInlinePreviews

    let isWriteDiff = ToolDiffPreviewData.isDiffStatTool(toolName) || step.icon == .write
    let hasDiffHunkMarker = hasUnifiedDiffHunkMarker(diff) || hasUnifiedDiffHunkMarker(raw)
    let hasReportedChanges = (step.additions ?? 0) > 0 || (step.deletions ?? 0) > 0
    if previews, isWriteDiff, hasDiffHunkMarker || (hasReportedChanges && message != nil) {
        return TurnToolRowPolicy(collapsedDetail: collapsed, expandKind: .diff)
    }

    let body = previews ? detail : detail?.factsAndFailure
    if let body, detailBodyAdds(body, collapsed: collapsed) {
        return TurnToolRowPolicy(collapsedDetail: collapsed, expandKind: .detail(body))
    }
    // A research tool without a typed body (`deep_research`) opens on the sources it read.
    if previews, let web = resolveToolResearchPreview(step: step, message: message),
       web.hasMeaningfulExpandContent {
        return TurnToolRowPolicy(
            collapsedDetail: turnToolWebCollapsedDetail(step: step, web: web) ?? collapsed,
            expandKind: .web
        )
    }
    return TurnToolRowPolicy(collapsedDetail: collapsed, expandKind: .none)
}

/// A body earns a chevron only when it carries more than the row's own one-liner.
private func detailBodyAdds(_ detail: StepDetail, collapsed: String?) -> Bool {
    if detail.hasFacts || detail.hasChecks || detail.list != nil || detail.output != nil || detail.hasPictures || detail.failureTruncated == true {
        return true
    }
    guard let failure = detail.failure?.trimmingCharacters(in: .whitespacesAndNewlines),
          !failure.isEmpty else { return false }
    return failure.caseInsensitiveCompare(collapsed ?? "") != .orderedSame
}

/// The collapsed reason of a failed step that arrived without a `detail`: the first line of its
/// message, summary or subtitle, else a stock sentence.
func turnToolFailureFallback(raw: String, step: TurnStepSnapshot) -> String {
    for candidate in [raw, step.summary, step.subtitle] {
        let line = candidate?.split(whereSeparator: \.isNewline).first
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if let line, !line.isEmpty, !looksLikeTechnicalDump(line) { return line }
    }
    return String(localized: "Something went wrong.")
}

private func turnToolRunningCollapsedDetail(
    step: TurnStepSnapshot,
    message: StoreMessage?
) -> String? {
    if let activity = step.activity?.trimmingCharacters(in: .whitespacesAndNewlines),
       !activity.isEmpty {
        return activity
    }
    if let subtitle = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
       !subtitle.isEmpty,
       !looksLikeTechnicalDump(subtitle) {
        return subtitle
    }
    if let path = step.targetPath?.trimmingCharacters(in: .whitespacesAndNewlines), !path.isEmpty {
        return displayPathTail(path)
    }
    // A running shell row names its program in the chip; its command line never doubles as detail.
    if !(step.toolName ?? message?.toolName ?? "").lowercased().hasPrefix("shell_"),
       let query = humanToolArgFocus(step.argsPreview ?? message?.presentation?.argsPreview) {
        return query
    }
    return nil
}

private func turnToolWebCollapsedDetail(step: TurnStepSnapshot, web: ToolWebPreviewData) -> String? {
    if let query = web.queryLabel?.trimmingCharacters(in: .whitespacesAndNewlines), !query.isEmpty {
        return query
    }
    if let subtitle = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
       !subtitle.isEmpty,
       !looksLikeTechnicalDump(subtitle) {
        return subtitle
    }
    if web.kind == .pageSummary, let host = web.results.first?.host, !host.isEmpty {
        return host
    }
    if web.kind == .searchResults, !web.results.isEmpty {
        return web.summaryLine
    }
    if step.toolName?.lowercased() == "deep_research", !web.findings.isEmpty {
        return String(localized: "Research complete")
    }
    return nil
}

/// The runtime's own words for a finished row: subtitle, then summary. An empty summary shows
/// nothing; a shell row's command stays inside its opened body.
func turnToolFinishedCollapsedDetail(step: TurnStepSnapshot, message: StoreMessage?) -> String? {
    if let fileName = turnToolFileDisplayName(step: step, message: message) { return fileName }
    let title = step.title.trimmingCharacters(in: .whitespacesAndNewlines)
    let words = [step.subtitle, step.summary].lazy
        .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
        .first { !$0.isEmpty && $0 != title && !$0.hasPrefix("$") && !looksLikeTechnicalDump($0) }
    return words
}

private func displayPathTail(_ path: String) -> String {
    let name = (path as NSString).lastPathComponent
    return name.isEmpty ? path : name
}

/// `create_artifact` / `update_artifact` / `patch_artifact` write; the read-only
/// artifact tools (`read_artifact`, `list_artifacts`, `get_artifact_craft`) do not.
func isArtifactWriteTool(_ lowercasedToolName: String) -> Bool {
    guard lowercasedToolName.contains("artifact") else { return false }
    return !["read_", "list_", "get_"].contains { lowercasedToolName.hasPrefix($0) }
}

/// Basename for write/edit rows (Cursor: "Edited Foo.swift").
func turnToolFileDisplayName(step: TurnStepSnapshot, message: StoreMessage?) -> String? {
    let toolName = (step.toolName ?? message?.toolName ?? "").lowercased()
    let isWrite =
        toolName.contains("edit")
        || toolName.contains("replace")
        || toolName.contains("append")
        || toolName == "workspace_write"
        || toolName == "workspace_create"
        || isArtifactWriteTool(toolName)
        || step.icon == .write
        || ToolDiffPreviewData.isDiffStatTool(toolName)
    guard isWrite else { return nil }

    let candidates: [String?] = [
        step.targetPath,
        step.subtitle,
        message?.presentation?.targetPath,
        message?.presentation?.subtitle,
        message.flatMap { ToolDiffPreviewData.parse(toolName: $0.toolName, text: $0.text)?.path },
        message.flatMap(fileToolRelativePath(for:)),
        humanToolArgFocus(step.argsPreview),
        humanToolArgFocus(message?.presentation?.argsPreview)
    ]
    for raw in candidates {
        guard let path = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !path.isEmpty else {
            continue
        }
        if looksLikeTechnicalDump(path) { continue }
        let name = (path as NSString).lastPathComponent
        if name.isEmpty { continue }
        return name
    }
    return nil
}

/// `$ command` for shell expand panels (Cursor).
func shellCommandFocusLine(step: TurnStepSnapshot, message: StoreMessage?) -> String? {
    let candidates: [String?] = [
        step.command,
        message?.presentation?.command,
        humanToolArgFocus(step.argsPreview),
        humanToolArgFocus(message?.presentation?.argsPreview)
    ]
    for raw in candidates {
        guard let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
            continue
        }
        return formattedShellCommand(text)
    }
    return nil
}


/// A line that is a tool id or serialized data rather than something a person reads.
func looksLikeTechnicalDump(_ text: String) -> Bool {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if t.isEmpty { return true }
    if t.hasPrefix("{") || t.hasPrefix("[") { return true }
    if t.contains("workspace_") { return true }
    if t.range(of: #"\b[a-z]+_[a-z0-9_]{6,}\b"#, options: .regularExpression) != nil { return true }
    return false
}

func humanizeMcpToolName(_ toolName: String) -> String {
    let parts = toolName.split(separator: "_").map(String.init)
    guard parts.first == "mcp", parts.count >= 2 else {
        return toolName.replacingOccurrences(of: "_", with: " ")
    }
    let server = parts[1].replacingOccurrences(of: "-", with: " ").capitalized
    let action = parts.dropFirst(2)
        .map { $0.replacingOccurrences(of: "-", with: " ") }
        .joined(separator: " ")
        .capitalized
    return action.isEmpty ? server : "\(server) · \(action)"
}

func formattedShellCommand(_ command: String) -> String {
    command.hasPrefix("$") ? command : "$ \(command)"
}

/// Prefer human keys from tool args JSON (path, query, url…) over dumping raw JSON.
func humanToolArgFocus(_ argsPreview: String?) -> String? {
    guard let raw = argsPreview?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
        return nil
    }
    guard let data = raw.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        if raw.hasPrefix("{") || raw.hasPrefix("[") { return nil }
        return raw.count > 160 ? String(raw.prefix(160)) + "…" : raw
    }
    let preferredKeys = [
        "path", "file", "file_path", "filepath", "uri", "url", "query", "q",
        "pattern", "search", "command", "cmd", "title", "issue", "page", "space"
    ]
    for key in preferredKeys {
        if let value = obj[key] {
            let text = stringifyToolArgValue(value)
            if !text.isEmpty { return text }
        }
    }
    return nil
}

private func stringifyToolArgValue(_ value: Any) -> String {
    if let s = value as? String {
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    if let n = value as? NSNumber {
        return n.stringValue
    }
    return ""
}
