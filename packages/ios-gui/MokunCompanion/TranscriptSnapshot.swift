import Foundation

/// What a transcript row needs to know about its neighbours, computed once per render instead of
/// scanning the whole chat for every row.
struct TranscriptSnapshot {
    let messages: [ChatMessage]
    let rows: [ChatMessage]
    /// What the lazy stack lays out: the rows, and the live answer while a turn is writing one.
    let items: [TranscriptRow]
    let planCardId: String?
    private let revertRunIds: [String: String]

    init(messages: [ChatMessage], covered: Set<String>, approvalMode: CompanionApprovalMode?, answering: Bool = false) {
        self.messages = messages
        rows = covered.isEmpty ? messages : messages.filter { !covered.contains($0.id) }
        items = TranscriptRow.items(rows, answering: answering)
        planCardId = PlanApprovalVisibility.answerableMessageId(in: messages, approvalMode: approvalMode)
        revertRunIds = Self.revertRunIds(in: messages)
    }

    /// The checkpoint run of the user message that started the turn each message belongs to.
    func revertRunId(for message: ChatMessage) -> String? { revertRunIds[message.id] }

    static func revertRunIds(in messages: [ChatMessage]) -> [String: String] {
        var result: [String: String] = [:]
        var lastUserRun: String?
        for message in messages {
            if let lastUserRun { result[message.id] = lastUserRun }
            if message.role == "user" { lastUserRun = message.checkpointRunId }
        }
        return result
    }
}

/// One row of the transcript's lazy stack: a stored message, or the answer the running turn is
/// writing (its rail and its stream).
enum TranscriptRow: Identifiable {
    case message(ChatMessage, id: String)
    case liveAnswer(id: String)

    var id: String {
        switch self {
        case .message(_, let id), .liveAnswer(let id): return id
        }
    }

    /// The live answer and the finished answer that replaces it share one identity, keyed by the user
    /// message they answer, so the lazy stack keeps the live answer's measured height through the
    /// swap. Under a new identity the finished row starts with no height: the content collapses to a
    /// few hundred points and a reader scrolled into the answer lands at the top or on a blank screen.
    static func items(_ rows: [ChatMessage], answering: Bool) -> [TranscriptRow] {
        let lastUser = rows.lastIndex { $0.role == "user" }
        let answerId = "answer:" + (lastUser.map { rows[$0].id } ?? "")
        if answering {
            return rows.map { .message($0, id: $0.id) } + [.liveAnswer(id: answerId)]
        }
        guard let last = rows.indices.last, rows[last].role == "assistant", lastUser.map({ $0 < last }) ?? true else {
            return rows.map { .message($0, id: $0.id) }
        }
        return rows.indices.map { .message(rows[$0], id: $0 == last ? answerId : rows[$0].id) }
    }
}

/// Whether an answer to the runtime's question went through: the same question still waiting afterwards says it did not.
enum UserInputOutcome {
    static func didNotGoThrough(before: PendingUserInput, after: PendingUserInput?) -> Bool {
        guard let after else { return false }
        return after.id == before.id && after.stepIndex == before.stepIndex && after.question == before.question
    }
}
