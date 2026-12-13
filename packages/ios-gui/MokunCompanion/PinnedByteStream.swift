import MokunGUIKit
import Foundation

/// What a streaming GET over a pinned connection yields: the answer's status first, then its bytes.
enum PinnedBytes: Sendable {
    case response(status: Int)
    case data(Data)
}

enum PinnedStreamError: Error, Equatable {
    /// The Mac presented another certificate than the one in the pairing.
    case certificateMismatch
}

/// One long GET (a model file, the speech stream) on its own connection, checked against the Mac's
/// pinned certificate like every other Companion request. A data delegate hands each network read on
/// at once: a small frame must not wait behind a buffer.
enum PinnedByteStream {
    /// A talk stream may idle while the person thinks; the runtime ends an idle one itself.
    /// @provenance design
    static let idleTimeout: TimeInterval = 3600

    /// Bytes of `request` until it ends or the consumer stops iterating (which cancels the request).
    /// `capped` bounds the whole transfer by `idleTimeout`; an endless talk stream is not capped.
    static func open(
        _ request: URLRequest, pinnedTo fingerprint: String?, capped: Bool = true
    ) -> AsyncThrowingStream<PinnedBytes, Error> {
        AsyncThrowingStream { continuation in
            let delegate = Delegate(continuation: continuation, fingerprint: fingerprint)
            let configuration = URLSessionConfiguration.ephemeral
            configuration.timeoutIntervalForRequest = idleTimeout
            if capped { configuration.timeoutIntervalForResource = idleTimeout }
            let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
            session.dataTask(with: request).resume()
            continuation.onTermination = { _ in session.invalidateAndCancel() }
        }
    }

    private final class Delegate: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        private let continuation: AsyncThrowingStream<PinnedBytes, Error>.Continuation
        private let fingerprint: String?
        /// Touched only on the session's serial delegate queue.
        private var rejected = false

        init(continuation: AsyncThrowingStream<PinnedBytes, Error>.Continuation, fingerprint: String?) {
            self.continuation = continuation
            self.fingerprint = fingerprint
        }

        func urlSession(
            _ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
            completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
        ) {
            let (disposition, credential) = CertificatePin.disposition(for: challenge, pinned: fingerprint)
            if disposition == .cancelAuthenticationChallenge { rejected = true }
            completionHandler(disposition, credential)
        }

        func urlSession(
            _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
            completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
        ) {
            continuation.yield(.response(status: (response as? HTTPURLResponse)?.statusCode ?? 0))
            completionHandler(.allow)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            continuation.yield(.data(data))
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            if rejected { continuation.finish(throwing: PinnedStreamError.certificateMismatch) }
            else if let error { continuation.finish(throwing: error) }
            else { continuation.finish() }
        }
    }
}

/// Reads one speech stream (`application/x-mokun-speech`) into frames; one reader per stream.
enum SpeechStreamReader {
    enum Failure: Error, Equatable {
        case status(Int)
    }

    /// The frames of `request` until the stream ends. `endless` marks a talk stream, which lives as long
    /// as its session; a read-aloud stream ends on its own and is capped in total.
    static func frames(
        for request: URLRequest, pinnedTo fingerprint: String?, endless: Bool = false
    ) -> AsyncThrowingStream<SpeechStreamFrame, Error> {
        AsyncThrowingStream { continuation in
            let reading = Task {
                var decoder = SpeechStreamDecoder()
                do {
                    for try await part in PinnedByteStream.open(request, pinnedTo: fingerprint, capped: !endless) {
                        switch part {
                        case .response(let status):
                            guard (200..<300).contains(status) else { throw Failure.status(status) }
                        case .data(let bytes):
                            for frame in try decoder.push(bytes) { continuation.yield(frame) }
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in reading.cancel() }
        }
    }
}
