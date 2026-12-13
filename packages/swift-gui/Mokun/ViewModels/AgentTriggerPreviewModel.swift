import Foundation
import Observation

/// What the trigger sheet shows under a schedule or folder: the runtime's verdict on the trigger being
/// built (valid or why not), its wording, and the next runs. The client keeps no cron parser.
@MainActor
@Observable
final class AgentTriggerPreviewModel {
    enum State: Equatable {
        case none
        case checking
        case invalid(String)
        case valid(summary: String, next: [String])
    }

    private(set) var state = State.none

    private let api: AgentsAPI
    private var task: Task<Void, Never>?

    /// The wait after the last keystroke before the runtime is asked.
    static let debounce: Duration = MokunTiming.inputDebounce
    /// Next runs listed under a custom schedule.
    static let nextRunCount = 3

    init(api: AgentsAPI) {
        self.api = api
    }

    func cancelPendingWork() {
        task?.cancel()
        task = nil
    }

    var summary: String? {
        if case .valid(let summary, _) = state { return summary }
        return nil
    }

    var isRejected: Bool {
        if case .invalid = state { return true }
        return false
    }

    /// A custom schedule cannot be added before the runtime has read it as valid.
    func allowsAdding(customSchedule: Bool) -> Bool {
        switch state {
        case .invalid: return false
        case .checking: return !customSchedule
        case .none: return !customSchedule
        case .valid: return true
        }
    }

    func update(_ trigger: AgentTrigger?) {
        task?.cancel()
        guard let trigger else {
            state = .none
            return
        }
        state = .checking
        task = Task { [weak self] in
            try? await Task.sleep(for: Self.debounce)
            guard let self, !Task.isCancelled else { return }
            do {
                let preview = try await self.api.previewTrigger(trigger, count: Self.nextRunCount)
                guard !Task.isCancelled else { return }
                self.state = preview.valid
                    ? .valid(summary: preview.summary, next: preview.next)
                    : .invalid(preview.error ?? String(localized: "This trigger is not valid."))
            } catch {
                // Without an answer the form's own checks stand; the sheet does not block on it.
                guard !Task.isCancelled else { return }
                self.state = .none
            }
        }
    }
}
