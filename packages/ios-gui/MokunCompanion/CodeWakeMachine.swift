import Foundation

/// Where a code chat's connection stands, as the main screen shows it.
enum CodeSurfacePhase: Equatable {
    case connecting
    /// The Mac is starting that repo's runtime.
    case starting
    case live
    /// "Allow code chats from your phone" is off on the Mac.
    case disabled
    /// The runtime did not come up in time, or the Mac cannot be asked to start it.
    case couldNotStart
    /// Something other than the proxy's own answers stopped the connection.
    case unreachable
}

/// The wake-and-retry plan for a code surface that refuses with 503: ask the Mac to start the runtime,
/// then retry the connection with a growing pause until it answers or the wait is used up. Pure; the
/// connection feeds it each refusal and does what it says.
struct CodeWakeMachine: Equatable {
    enum Step: Equatable {
        /// Ask the Mac to start the runtime (`wakeCodeProject`), then retry after the pause.
        case wake(retryAfter: TimeInterval)
        case retry(after: TimeInterval)
        case finish(CodeSurfacePhase)
    }

    private(set) var attempts = 0

    /// The Mac's code runtime cold-starts a process and loads the repo; past about a minute it is not
    /// coming (the Mac app is closed or asleep), so waiting longer only hides that.
    static let maxAttempts = 15
    /// Pause before attempt n: 1, 2, 3, 4 s, then 5 s while the runtime is still starting.
    static func pause(afterAttempt attempt: Int) -> TimeInterval { TimeInterval(min(max(attempt, 1), 5)) }
    /// The wake request is repeated this often, in case the Mac app restarted meanwhile.
    static let rewakeEvery = 5

    mutating func onRefusal(_ refusal: SurfaceRefusal) -> Step {
        switch refusal {
        case .codeChatsDisabled:
            return .finish(.disabled)
        case .other:
            return .finish(.unreachable)
        case .runtimeNotRunning, .runtimeUnhealthy:
            attempts += 1
            guard attempts <= Self.maxAttempts else { return .finish(.couldNotStart) }
            let pause = Self.pause(afterAttempt: attempts)
            return attempts % Self.rewakeEvery == 1 ? .wake(retryAfter: pause) : .retry(after: pause)
        }
    }

    /// What the wake request answered: `disabled` and `unknown` end the wait, anything else keeps it.
    func afterWake(_ answer: WakeAnswer) -> CodeSurfacePhase? {
        switch answer {
        case .disabled: return .disabled
        case .unknown, .unsupported: return .couldNotStart
        case .live, .waking: return nil
        }
    }

    mutating func reset() { attempts = 0 }
}
