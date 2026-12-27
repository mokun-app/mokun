import Foundation
import MokunGUIKit

extension PresentationKind {
    var asCollapseKind: CollapseStep.Kind {
        switch self {
        case .thinking: return .thinking
        case .tool: return .tool
        case .answer: return .answer
        }
    }
}

extension PresentationPhase {
    var asCollapsePhase: CollapseStep.Phase {
        switch self {
        case .pending: return .pending
        case .running: return .running
        case .completed: return .completed
        case .failed: return .failed
        case .cancelled: return .cancelled
        }
    }
}

extension PresentationIcon {
    var asRailIcon: RailStep.Icon {
        switch self {
        case .read: return .read
        case .write: return .write
        case .terminal: return .terminal
        case .web: return .web
        case .search: return .search
        case .git: return .git
        case .document: return .document
        case .browser: return .browser
        case .memory: return .memory
        case .mcp: return .mcp
        case .image: return .image
        case .tool: return .tool
        }
    }

    init(railIcon: RailStep.Icon) {
        switch railIcon {
        case .read: self = .read
        case .write: self = .write
        case .terminal: self = .terminal
        case .web: self = .web
        case .search: self = .search
        case .git: self = .git
        case .document: self = .document
        case .browser: self = .browser
        case .memory: self = .memory
        case .mcp: self = .mcp
        case .image: self = .image
        case .tool: self = .tool
        }
    }
}

extension RailStep.Kind {
    var asPresentationKind: PresentationKind {
        switch self {
        case .thinking: return .thinking
        case .tool: return .tool
        case .answer: return .answer
        }
    }
}

extension RailStep.Phase {
    var asPresentationPhase: PresentationPhase {
        switch self {
        case .pending: return .pending
        case .running: return .running
        case .completed: return .completed
        case .failed: return .failed
        case .cancelled: return .cancelled
        }
    }
}

extension TurnStepSnapshot {
    var asCollapseStep: CollapseStep {
        CollapseStep(
            kind: kind.asCollapseKind,
            phase: phase.asCollapsePhase,
            thinkingDurationMs: thinkingDurationMs,
            startedAt: startedAt,
            completedAt: completedAt
        )
    }

    public var asRailStep: RailStep {
        RailStep(
            id: id,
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
            title: title,
            summary: summary,
            subtitle: subtitle,
            icon: icon.asRailIcon,
            reasoning: reasoning,
            toolCallId: toolCallId,
            toolName: toolName,
            argsPreview: argsPreview,
            targetPath: targetPath,
            mcpServer: mcpServer,
            startedAt: startedAt,
            completedAt: completedAt,
            thinkingDurationMs: thinkingDurationMs,
            additions: additions,
            deletions: deletions,
            subAgentId: subAgentId
        )
    }

    /// A copy with the rail's fields written back; every other field stays.
    public func applyingRailStep(_ rail: RailStep) -> TurnStepSnapshot {
        var next = self
        next.id = rail.id
        next.kind = rail.kind.asPresentationKind
        next.phase = rail.phase.asPresentationPhase
        next.title = rail.title
        next.summary = rail.summary
        next.subtitle = rail.subtitle
        next.icon = PresentationIcon(railIcon: rail.icon)
        next.reasoning = rail.reasoning
        next.toolCallId = rail.toolCallId
        next.toolName = rail.toolName
        next.argsPreview = rail.argsPreview
        next.targetPath = rail.targetPath
        next.mcpServer = rail.mcpServer
        next.subAgentId = rail.subAgentId
        next.startedAt = rail.startedAt
        next.completedAt = rail.completedAt
        next.thinkingDurationMs = rail.thinkingDurationMs
        next.additions = rail.additions
        next.deletions = rail.deletions
        return next
    }

    func withReasoning(_ reasoning: String) -> TurnStepSnapshot {
        var next = self
        next.reasoning = reasoning
        return next
    }
}

extension TurnStepSnapshot: @retroactive RailSnapshot {
    public var railThoughtText: String { displayableReasoningText(reasoning ?? summary) }
}
