import Foundation

/// Rail step DTO for coalesce + explore-collapse — apps map wire
/// `TurnStepSnapshot` into this so Mac + Companion share one algorithm.
public struct RailStep: Sendable, Equatable {
    public enum Kind: Sendable, Equatable {
        case thinking, tool, answer
    }

    public enum Phase: Sendable, Equatable {
        case pending, running, completed, failed, cancelled
    }

    /// Presentation icon buckets — mirrors wire `PresentationIcon`.
    public enum Icon: Sendable, Equatable {
        case read, write, terminal, web, search, git, document, browser, memory, mcp, image, tool
    }

    public var id: String
    public var kind: Kind
    public var phase: Phase
    public var title: String
    public var summary: String
    public var subtitle: String?
    public var icon: Icon
    public var reasoning: String?
    public var toolCallId: String?
    public var toolName: String?
    public var argsPreview: String?
    public var targetPath: String?
    /// MCP tools: the display name of the server that owns the call (runtime `mcpServer`).
    public var mcpServer: String?
    public var startedAt: TimeInterval?
    public var completedAt: TimeInterval?
    public var thinkingDurationMs: Int?
    public var additions: Int?
    public var deletions: Int?
    /// `spawn_subagent` / `subagent_task` steps: the agent the call started or addressed.
    public var subAgentId: String?

    public init(
        id: String,
        kind: Kind,
        phase: Phase,
        title: String,
        summary: String,
        subtitle: String? = nil,
        icon: Icon,
        reasoning: String? = nil,
        toolCallId: String? = nil,
        toolName: String? = nil,
        argsPreview: String? = nil,
        targetPath: String? = nil,
        mcpServer: String? = nil,
        startedAt: TimeInterval? = nil,
        completedAt: TimeInterval? = nil,
        thinkingDurationMs: Int? = nil,
        additions: Int? = nil,
        deletions: Int? = nil,
        subAgentId: String? = nil
    ) {
        self.id = id
        self.kind = kind
        self.phase = phase
        self.title = title
        self.summary = summary
        self.subtitle = subtitle
        self.icon = icon
        self.reasoning = reasoning
        self.toolCallId = toolCallId
        self.toolName = toolName
        self.argsPreview = argsPreview
        self.targetPath = targetPath
        self.mcpServer = mcpServer
        self.startedAt = startedAt
        self.completedAt = completedAt
        self.thinkingDurationMs = thinkingDurationMs
        self.additions = additions
        self.deletions = deletions
        self.subAgentId = subAgentId
    }

    public var asCollapseStep: CollapseStep {
        CollapseStep(
            kind: {
                switch kind {
                case .thinking: return .thinking
                case .tool: return .tool
                case .answer: return .answer
                }
            }(),
            phase: {
                switch phase {
                case .pending: return .pending
                case .running: return .running
                case .completed: return .completed
                case .failed: return .failed
                case .cancelled: return .cancelled
                }
            }(),
            thinkingDurationMs: thinkingDurationMs,
            startedAt: startedAt,
            completedAt: completedAt
        )
    }
}
