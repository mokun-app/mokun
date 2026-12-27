import Foundation

/// What a tool row in the chat rail shows, read off the runtime's `StoreMessage.presentation`.
/// A row without one (an older runtime) shows the generic icon and its raw text.
struct ToolActivityPresentation {
    let title: String
    let subtitle: String
    let detail: String
    let icon: String
    let status: String
    let rawOutput: String
}

func toolActivityPresentation(for message: StoreMessage) -> ToolActivityPresentation {
    let raw = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
    let presentation = message.presentation
    let failed = message.isError == true
    return ToolActivityPresentation(
        title: presentation?.title ?? String(localized: "Tool"),
        subtitle: presentation?.subtitle ?? "",
        detail: presentation?.summary ?? raw,
        icon: failed ? "xmark.circle.fill" : presentationSymbolName(presentation?.icon ?? .tool),
        status: toolPhaseLabel(presentation?.phase ?? (failed ? .failed : .completed)),
        rawOutput: raw
    )
}

/// The file a successful write row changed, as the runtime names it (`countsInDiff`, `targetPath`).
func fileToolRelativePath(for message: StoreMessage) -> String? {
    guard message.isError != true, message.presentation?.countsInDiff == true else { return nil }
    return message.presentation?.targetPath?.nilIfEmpty
}

private func toolPhaseLabel(_ phase: PresentationPhase) -> String {
    switch phase {
    case .running, .pending: return String(localized: "Running")
    case .failed: return String(localized: "Failed")
    case .cancelled: return String(localized: "Cancelled")
    case .completed: return String(localized: "Done")
    }
}
