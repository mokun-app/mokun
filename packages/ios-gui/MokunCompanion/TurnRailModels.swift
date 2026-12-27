import Foundation
import MokunGUIKit

// Turn-rail presentation model — decoded verbatim from the runtime broadcast
// (`liveTurnPresentation` for the in-flight turn, `message.turnPresentation` for
// finished turns). Mirrors packages/swift-gui …/TurnPresentation.swift.

/// A wire enum a newer Mac may extend: a value this build does not know reads as `unknown`, so it
/// costs that row's styling and never the frame that carries it.
protocol LenientWireEnum: RawRepresentable, Codable where RawValue == String {
    static var unknown: Self { get }
}

extension LenientWireEnum {
    init(from decoder: any Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? Self.unknown
    }
}

enum PresentationPhase: String, LenientWireEnum {
    case pending, running, completed, failed, cancelled
    /// A settled row: no spinner that nothing would ever stop.
    static var unknown: PresentationPhase { .completed }
}

enum PresentationKind: String, LenientWireEnum {
    case thinking, tool, answer
    static var unknown: PresentationKind { .tool }
}

enum PresentationIcon: String, LenientWireEnum {
    case read, write, terminal, web, search, git, document, browser, memory, mcp, image, tool
    static var unknown: PresentationIcon { .tool }
}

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

/// One labelled fact of a tool result, already in the UI language.
struct StepDetailFact: Codable, Hashable {
    let label: String
    let value: String
}

/// One verified check of a result (runtime `StepDetailCheck`); failed ones come first.
struct StepDetailCheck: Codable, Hashable {
    let label: String
    let passed: Bool
    /// The label is a selector or expression, drawn monospaced.
    var code: Bool? = nil
    /// Why a failed check failed, one line.
    var note: String? = nil
}

/// One record of a listed result: its name and a few readable values.
struct StepDetailRecord: Codable, Hashable {
    struct Field: Codable, Hashable {
        let label: String
        let value: String
    }

    let title: String
    var fields: [Field]? = nil
    /// The page this record opens: its title is a link, `site` (its host) sits quietly after it.
    var url: String? = nil
    var site: String? = nil
}

/// A result that lists records, read for people; `rawLabel` reveals the verbatim output.
struct StepDetailList: Codable, Hashable {
    let records: [StepDetailRecord]
    var moreLabel: String? = nil
    let rawLabel: String
}

/// Verbatim output cut to a preview; `fetchMessageDetails` returns it whole.
struct StepDetailOutput: Codable, Hashable {
    let preview: String
    let truncated: Bool
    var command: String? = nil
    var exitCode: Int? = nil
    /// Set when the output is verbatim data behind a control of its own, with or without a list.
    var rawLabel: String? = nil
}

/// What a finished tool row shows when it opens (runtime `StepDetail`).
struct StepDetail: Codable, Hashable {
    var facts: [StepDetailFact]? = nil
    var checks: [StepDetailCheck]? = nil
    var list: StepDetailList? = nil
    /// A research run's findings, one line each.
    var findings: [String]? = nil
    var output: StepDetailOutput? = nil
    var failure: String? = nil
    var failureTruncated: Bool? = nil
    var images: [String]? = nil

    /// The failure's own first line: the row says what really went wrong, not a stock sentence. A run
    /// whose failed check says why carries no failure text: that check's reason is the line, after its
    /// label unless the label is code.
    var failureHeadline: String? {
        let line = failure?.split(whereSeparator: \.isNewline).first
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if let line, !line.isEmpty { return line }
        guard let check = checks?.first(where: { !$0.passed && !($0.note ?? "").isEmpty }),
              let note = check.note else { return nil }
        return check.code == true ? note : "\(check.label): \(note)"
    }

    /// The raw control's label when the output sits behind it; `nil` when it is shown directly.
    var rawControlLabel: String? {
        StepDetailRawControl.label(
            hasOutput: output != nil,
            hasList: list != nil,
            outputRawLabel: output?.rawLabel,
            listRawLabel: list?.rawLabel
        )
    }

    var hasFacts: Bool { !(facts ?? []).isEmpty }
    var hasChecks: Bool { !(checks ?? []).isEmpty }
    var hasFailure: Bool { !(failure ?? "").isEmpty }
    var hasFindings: Bool { !(findings ?? []).isEmpty }
    var hasBody: Bool { hasFacts || hasChecks || list != nil || hasFindings || hasFailure || output != nil || !(images ?? []).isEmpty }
}

/// A completed MCP tool step with an interactive view. The companion shows the
/// text result and points to the Mac, which hosts the view.
struct McpAppBinding: Codable, Hashable {
    let serverId: String
    let toolName: String
    let resourceUri: String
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

struct TurnFilesChangedFile: Codable, Identifiable, Hashable {
    let path: String
    let displayName: String
    let additions: Int
    let deletions: Int
    var id: String { path }
}

struct TurnFilesChangedSummary: Codable, Hashable {
    let files: [TurnFilesChangedFile]
    let totalAdditions: Int
    let totalDeletions: Int
    var fileCount: Int { files.count }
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
