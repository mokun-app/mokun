// Chat/GenerationStatusPresentation.swift
// Pure presentation helpers for in-progress assistant output.

import MokunGUIKit
import Foundation

// MARK: - Shared generation status

enum GenerationPhaseKind: String {
    case idle
    case working
    case compacting
    case waitingProvider = "waiting_provider"
    case loadingModel = "loading_model"
    case waitingForModel = "waiting_for_model"
    case awaitingPermission = "awaiting_permission"
    case awaitingInput = "awaiting_input"
    case failed
    case stopped
}

enum ChatGenerationStatusKind: Equatable {
    case hidden
    case prefill(percent: Int, fraction: Double)
    case waitingProvider
    /// Mokun's own engine reads the chat's model into memory; `text` is what it says about a load that takes long.
    case loadingModel(text: String? = nil)
    /// Another chat still uses the model that is loaded.
    case waitingForModel
    case awaitingPermission
    case awaitingInput
    case whimsicalIdle
    case activeTool(name: String, label: String)
    /// Context bridge / history compaction in flight (can take tens of seconds).
    case compacting
    case composing(tokensPerSecond: Double?)
    case failed(SystemNoticePresentation)
    case stopped(message: String?)
}

extension ChatGenerationStatusKind {
    /// What the run waits for before the model answers; `nil` when it does not.
    var modelWaitText: String? {
        switch self {
        case .waitingProvider: String(localized: "Waiting for provider…")
        case .loadingModel(let text): text ?? String(localized: "Loading the model…")
        case .waitingForModel: String(localized: "Waiting for another chat to finish…")
        default: nil
        }
    }
}

func effectiveGenerationPhase(for state: AgentState) -> GenerationPhaseKind {
    if let raw = state.generationPhase, let phase = GenerationPhaseKind(rawValue: raw) {
        return phase
    }
    if state.generating {
        if let progress = state.promptProgress, progress >= 0, progress < 1 {
            return .waitingProvider
        }
        return .working
    }
    return .idle
}

func canContinueGeneration(for state: AgentState) -> Bool {
    guard !state.generating else { return false }
    // The runtime owns the resume policy and always states it; a state without
    // it (an older runtime) offers no Continue rather than guessing from notice text.
    return state.canResumeGeneration ?? false
}

func hasLiveStreamingAnswerText(_ state: AgentState) -> Bool {
    state.streamingText?.containsNonWhitespace ?? false
}

/// Live StreamingRow paints failed/stopped chrome only while answer tokens remain.
/// When streamingText is cleared (typical for early provider failures), the durable
/// `Error:` / stopped system notice must stay visible — otherwise the failure
/// vanishes until the user leaves and re-enters the chat (phase resets to idle).
func showsLiveTerminalFailureChrome(for state: AgentState) -> Bool {
    switch effectiveGenerationPhase(for: state) {
    case .failed, .stopped:
        return hasLiveStreamingAnswerText(state)
    default:
        return false
    }
}

func resolveChatGenerationStatus(
    state: AgentState,
    streamingText: String?,
    streamingReasoning: String?,
    activeTool: String?,
    promptProgress: Double?
) -> ChatGenerationStatusKind {
    _ = streamingReasoning
    let phase = effectiveGenerationPhase(for: state)

    switch phase {
    case .failed:
        return .failed(liveFailurePresentation(messages: state.messages, notice: state.generationNotice))
    case .stopped:
        return .stopped(message: state.generationNotice)
    case .idle:
        return .hidden
    case .awaitingPermission:
        return .awaitingPermission
    case .awaitingInput:
        return .awaitingInput
    case .loadingModel:
        return .loadingModel(text: state.localEngine?.loadingText)
    case .waitingForModel:
        return .waitingForModel
    case .working, .waitingProvider, .compacting:
        break
    }

    if phase == .compacting {
        return .compacting
    }

    if let progress = promptProgress, progress >= 0, progress < 1 {
        return .prefill(percent: min(99, Int(progress * 100)), fraction: max(0, min(1, progress)))
    }
    if phase == .waitingProvider {
        return .waitingProvider
    }

    if let tool = activeTool?.trimmingCharacters(in: .whitespacesAndNewlines), !tool.isEmpty {
        let step = liveRunningCall(
            in: state.liveTurnPresentation?.steps ?? [],
            activeToolCallId: state.activeToolCallId
        )
        return .activeTool(name: tool, label: step.map(TurnHeaderLine.call) ?? String(localized: "Working…"))
    }

    let hasStreamingText = streamingText?.containsNonWhitespace ?? false

    // Answer tokens are already on screen — no status chrome needed.
    if hasStreamingText {
        return .hidden
    }

    // Thinking / idle generation: keep the rotating microcopy (not "Composing reply…").
    if state.generating {
        return .whimsicalIdle
    }

    return .hidden
}

func liveWorkActivityPulseStatus(for state: AgentState) -> ChatGenerationStatusKind? {
    guard state.generating else { return nil }
    let status = resolveChatGenerationStatus(
        state: state,
        streamingText: state.streamingText,
        streamingReasoning: state.streamingReasoning,
        activeTool: state.activeTool,
        promptProgress: state.promptProgress
    )
    switch status {
    case .whimsicalIdle, .activeTool, .compacting, .waitingProvider, .loadingModel, .waitingForModel,
         .awaitingPermission, .awaitingInput:
        return status
    default:
        return nil
    }
}

func todoPlanLooksUnsynced(messages: [StoreMessage], todos: [TodoItem]) -> Bool {
    guard todos.isEmpty else { return false }
    return messages.contains { message in
        guard message.isTool, message.isError != true else { return false }
        return message.toolName?.lowercased() == "update_todo_list"
    }
}

/// Legacy: the runtime strips list markup when it stores a todo, so only rows
/// stored before that carry "- [x] 1. " prefixes. Structure only — a todo's
/// words (including status words) are never removed; the status is `status`.
func cleanTodoContent(_ raw: String) -> String {
    guard let marker = raw.range(
        of: #"^(?:[-*]\s+)?(?:\[[ xX\-]\]\s+)?(?:\d+[.)]\s+)?"#,
        options: .regularExpression
    ) else { return raw.trimmingCharacters(in: .whitespaces) }
    return String(raw[marker.upperBound...]).trimmingCharacters(in: .whitespaces)
}

/// A todo's status as shown: an item of an earlier submit that was left in progress reads as pending.
func effectiveTodoStatus(_ todo: TodoItem) -> String {
    TodoProgressPresentation(statuses: [todo.status], current: [todo.isCurrent]).statuses[0]
}
