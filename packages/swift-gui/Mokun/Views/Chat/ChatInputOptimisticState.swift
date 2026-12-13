import Foundation

enum ChatInputOptimisticState {
    static func appendingUserMessage(
        text: String,
        imagePaths: [String] = [],
        documents: [StoreDocumentAttachment] = [],
        to state: AgentState,
        now: Date = Date()
    ) -> AgentState {
        // Copy-with, not a field-by-field rebuild: a rebuild silently drops every
        // field it forgets, and a field added later would join that list without
        // a compiler complaint.
        var optimistic = state
        optimistic.messages = state.messages + [optimisticUserMessage(
            text: text,
            imagePaths: imagePaths,
            documents: documents,
            state: state,
            now: now
        )]
        optimistic.generating = true
        optimistic.generationPhase = "working"
        optimistic.generationNotice = nil
        optimistic.generationFailureKind = nil
        optimistic.canResumeGeneration = false
        optimistic.resumeUnavailableReason = nil
        optimistic.isPaused = false
        optimistic.isLoading = true
        return optimistic
    }

    static func optimisticUserMessage(
        text: String,
        imagePaths: [String] = [],
        documents: [StoreDocumentAttachment] = [],
        state: AgentState,
        now: Date = Date()
    ) -> StoreMessage {
        let nextOrder = (state.messages.last?.order ?? 0) + 1
        return StoreMessage(
            id: "msg_\(Int(now.timeIntervalSince1970 * 1000))_\(nextOrder)",
            order: nextOrder,
            role: .user,
            text: text,
            reasoning: nil,
            createdAt: now.timeIntervalSince1970,
            agentId: "main",
            toolName: nil,
            toolCallId: nil,
            toolCalls: nil,
            attachmentPaths: imagePaths.isEmpty ? nil : imagePaths,
            documentAttachments: documents.isEmpty ? nil : documents,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
    }
}

/// How a failed `sendMessage` call ended. A transport timeout, a dropped
/// connection or the runtime's deadline answer (HTTP 504, typed as
/// `APIError.outcomeUnknown`) leave the message possibly admitted, so the
/// composer keeps the optimistic row and does not invite a second send;
/// every other error is a definite rejection.
enum ChatSendFailure: Equatable {
    case rejected
    case outcomeUnknown

    static func classify(_ error: Error) -> ChatSendFailure {
        APIError.isOutcomeUnknown(error) ? .outcomeUnknown : .rejected
    }
}
