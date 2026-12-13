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

    var asRailStep: RailStep {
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

    func applyingRailStep(_ rail: RailStep) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: rail.id,
            kind: rail.kind.asPresentationKind,
            phase: rail.phase.asPresentationPhase,
            title: rail.title,
            summary: rail.summary,
            subtitle: rail.subtitle,
            icon: PresentationIcon(railIcon: rail.icon),
            reasoning: rail.reasoning,
            toolCallId: rail.toolCallId,
            toolName: rail.toolName,
            argsPreview: rail.argsPreview,
            targetPath: rail.targetPath,
            mcpServer: rail.mcpServer,
            subAgentId: rail.subAgentId,
            command: command,
            startedAt: rail.startedAt,
            completedAt: rail.completedAt,
            thinkingDurationMs: rail.thinkingDurationMs,
            additions: rail.additions,
            deletions: rail.deletions,
            diff: diff,
            actions: actions,
            activity: activity,
            liveOutput: liveOutput,
            mcpApp: mcpApp,
            outcome: outcome,
            program: program,
            messageId: messageId,
            countsInDiff: countsInDiff
        )
    }

    func withReasoning(_ reasoning: String) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id,
            kind: kind,
            phase: phase,
            title: title,
            summary: summary,
            subtitle: subtitle,
            icon: icon,
            reasoning: reasoning,
            toolCallId: toolCallId,
            toolName: toolName,
            argsPreview: argsPreview,
            targetPath: targetPath,
            mcpServer: mcpServer,
            subAgentId: subAgentId,
            command: command,
            startedAt: startedAt,
            completedAt: completedAt,
            thinkingDurationMs: thinkingDurationMs,
            additions: additions,
            deletions: deletions,
            diff: diff,
            actions: actions,
            activity: activity,
            liveOutput: liveOutput,
            mcpApp: mcpApp,
            outcome: outcome,
            program: program,
            messageId: messageId,
            countsInDiff: countsInDiff
        )
    }
}

extension TurnStepSnapshot: RailSnapshot {
    var railThoughtText: String { displayableReasoningText(reasoning ?? summary) }
}
