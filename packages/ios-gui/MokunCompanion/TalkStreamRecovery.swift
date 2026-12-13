import MokunGUIKit
import Foundation

extension TalkStreamRecovery {
    static func isRetryable(_ error: Error) -> Bool {
        var status: Int?
        if case SpeechStreamReader.Failure.status(let code) = error { status = code }
        return isRetryable(error, httpStatus: status)
    }

    /// The frames of a talk stream across reconnects: when the connection drops it connects again for
    /// as long as the runtime keeps the session, and only then throws. Finishes after the end frame.
    static func frames(for request: URLRequest, pinnedTo fingerprint: String?) -> AsyncThrowingStream<SpeechStreamFrame, Error> {
        AsyncThrowingStream { continuation in
            let reading = Task {
                var lostAt: ContinuousClock.Instant?
                var attempt = 0
                while !Task.isCancelled {
                    let connectedAt = ContinuousClock.now
                    do {
                        for try await frame in SpeechStreamReader.frames(for: request, pinnedTo: fingerprint, endless: true) {
                            lostAt = nil
                            attempt = 0
                            continuation.yield(frame)
                            if case .end = frame { return continuation.finish() }
                        }
                    } catch {
                        guard !Task.isCancelled else { return continuation.finish() }
                        guard isRetryable(error) else { return continuation.finish(throwing: error) }
                    }
                    // A connection that held longer than the grace window starts a new count.
                    if ContinuousClock.now - connectedAt > graceWindow { lostAt = nil; attempt = 0 }
                    let began = lostAt ?? .now
                    lostAt = began
                    guard let pause = delay(beforeAttempt: attempt, elapsed: .now - began) else {
                        return continuation.finish(throwing: URLError(.networkConnectionLost))
                    }
                    attempt += 1
                    try? await Task.sleep(for: pause)
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in reading.cancel() }
        }
    }
}
