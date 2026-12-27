import Foundation
import MokunGUIKit

// Turn-rail presentation model — decoded verbatim from the runtime broadcast
// (`liveTurnPresentation` for the in-flight turn, `message.turnPresentation` for
// finished turns). Mirrors packages/swift-gui …/TurnPresentation.swift.

struct MessagePresentation: Codable, Hashable {
    let kind: PresentationKind
    let phase: PresentationPhase
    let title: String
    let subtitle: String?
    let summary: String
    let icon: PresentationIcon
    let argsPreview: String?
    let targetPath: String?
    /// Sub-agent tools (`spawn_subagent` / `subagent_task`): the run's agentId.
    var subAgentId: String? = nil
    let command: String?
    let query: String?
    let startedAt: TimeInterval?
    let completedAt: TimeInterval?
    let thinkingDurationMs: Int?
    var additions: Int? = nil
    var deletions: Int? = nil
    /// UI-only unified diff (expand). Light open wire strips this.
    var diff: String? = nil
    /// MCP App view of this result (runtime `contracts/mcp-app-meta.ts`) — rendered on the Mac only.
    var mcpApp: McpAppBinding? = nil
    /// `draft_email` row: drawn as an editable e-mail card, never as a rail step.
    var emailDraft: EmailDraftPresentation? = nil
    /// The typed expand body of a finished tool row; absent means the row has no chevron.
    var detail: StepDetail? = nil
    /// Short result phrase of a finished step ("8 results"), localized on the wire.
    var outcome: String? = nil
    /// The program a shell step runs (`npm`); present while running too.
    var program: String? = nil
}

struct TurnStepSnapshot: Codable, Identifiable, Hashable {
    let id: String
    let kind: PresentationKind
    let phase: PresentationPhase
    let title: String
    let summary: String
    let subtitle: String?
    let icon: PresentationIcon
    let reasoning: String?
    let toolCallId: String?
    let toolName: String?
    let argsPreview: String?
    var targetPath: String? = nil
    /// Sub-agent tools (`spawn_subagent` / `subagent_task`): the run's agentId.
    var subAgentId: String? = nil
    var command: String? = nil
    let startedAt: TimeInterval?
    var completedAt: TimeInterval? = nil
    var thinkingDurationMs: Int? = nil
    var additions: Int? = nil
    var deletions: Int? = nil
    var diff: String? = nil
    /// What a running tool does right now (runtime `display-catalog/tool-progress.ts`); live-only.
    var activity: String? = nil
    /// Completed MCP tool step with an interactive view (see `McpAppBinding`).
    var mcpApp: McpAppBinding? = nil
    /// Catalog keys behind `title` (see `StepPhraseKeys`).
    var phrases: StepPhraseKeys? = nil
    /// A `browser` step: the page it ended on and the card its stretch folds into.
    var browser: BrowserStepFacts? = nil
    /// Short result phrase of a finished step ("8 results"), localized on the wire.
    var outcome: String? = nil
    /// The program a shell step runs (`npm`); present while running too.
    var program: String? = nil
    /// `answer` steps: the transcript message whose prose the rail paints (runtime `messageId`).
    var messageId: String? = nil
    /// Whether this step's `additions` / `deletions` belong in a diff total (runtime `countsInDiff`); sum the steps that carry it, never decide which write.
    var countsInDiff: Bool? = nil

    var titleKey: String? { phrases?.title?.key }

    /// The runtime's step title (already in the UI language and phase-aware); a generic
    /// word only for a step that carries none.
    var displayTitle: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { return trimmed }
        return phase == .running || phase == .pending
            ? String(localized: "Working") : String(localized: "Action")
    }
}

struct LiveTurnPresentation: Codable, Hashable {
    let turnId: String
    let steps: [TurnStepSnapshot]
    let startedAt: TimeInterval
    var collapseSummary: String? = nil
    /// The runtime's step groups (`build-turn-groups.ts`): membership, fold and header text.
    var groups: [TurnGroup]? = nil
    var filesChanged: TurnFilesChangedSummary? = nil
    /// Wire-only: runtime truncated heavy bodies for open. Expand may fetch details.
    var bodiesDeferred: Bool? = nil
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
