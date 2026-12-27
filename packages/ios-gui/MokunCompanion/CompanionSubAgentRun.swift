import MokunGUIKit
import Foundation

extension SubAgentRunPresentation {
    var isRunning: Bool { state == .running }
    var isFailed: Bool { state == .failed }
    var state: CompanionSubAgentState { CompanionSubAgentState(raw: status) }
}

/// A run's lifecycle as the phone draws it; a status this build does not know draws no status line.
enum CompanionSubAgentState: Equatable {
    case running, completed, failed, interrupted, unknown

    init(raw: String?) {
        switch raw {
        case "running": self = .running
        case "completed": self = .completed
        case "failed": self = .failed
        case "interrupted": self = .interrupted
        default: self = .unknown
        }
    }
}

extension SubAgentRunStepPresentation {
    var presentationIcon: PresentationIcon { icon ?? .tool }
}

extension SubAgentRunUsage {
    var totalTokens: Int? {
        guard promptTokens != nil || completionTokens != nil else { return nil }
        return (promptTokens ?? 0) + (completionTokens ?? 0)
    }
}
