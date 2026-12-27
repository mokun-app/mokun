import Foundation
import MokunGUIKit

// The phone's own words and symbols for the rail the runtime broadcasts; the types live in MokunGUIKit.

extension TurnStepSnapshot {
    /// The runtime's step title (already in the UI language and phase-aware); a generic
    /// word only for a step that carries none.
    var displayTitle: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { return trimmed }
        return phase == .running || phase == .pending
            ? String(localized: "Working") : String(localized: "Action")
    }
}

func presentationSymbolName(_ icon: PresentationIcon) -> String {
    switch icon {
    case .read: return "doc.text.magnifyingglass"
    case .write: return "pencil.line"
    case .terminal: return "terminal"
    case .web: return "globe"
    case .search: return "magnifyingglass"
    case .git: return "arrow.triangle.branch"
    case .document: return "doc.richtext"
    case .browser: return "safari"
    case .memory: return "brain"
    case .mcp: return "puzzlepiece.extension"
    case .image: return "photo"
    case .tool: return "gearshape"
    }
}
