// Services/MokunAPIService+Speech.swift
// Read-aloud and talk mode over IPC (`speech-processor.ts`), and the audio stream route.
// The runtime synthesizes; this client plays (`SpeechPlayer`) and listens (`VoiceService`).

import MokunGUIKit
import Foundation

/// What the speech plane can do here, with the terms in the app's language (`speechStatus`).
struct SpeechStatus: Decodable, Equatable {
    struct Engine: Decodable, Equatable { let available: Bool }
    struct Recognition: Decodable, Equatable { let available: Bool }
    struct Settings: Decodable, Equatable {
        let voiceId: String?
        let speed: Double
    }

    let engines: [String: Engine]
    let recognition: Recognition
    let voices: [SpeechVoice]
    let terms: SpeechTerms
    let settings: Settings

    /// At least one engine can speak.
    var canSpeak: Bool { engines.values.contains { $0.available } }
}

struct SpeechVoice: Decodable, Identifiable, Hashable {
    let id: String
    let engine: String
    let name: String
    let gender: String
    /// Primary language subtags the voice speaks.
    let languages: [String]
}

struct SpeechTerms: Decodable, Equatable {
    let version: Int
    let accepted: Bool
    let title: String
    /// Plain text: intro, heading, one `- ` line per restriction, closing.
    let text: String
}

/// A speech call the runtime answered or refused (`terms_required`, `unavailable`, ...).
enum SpeechOpenResult: Equatable {
    case opened(streamId: String)
    case refused(code: String, message: String)
}

/// A talk call's outcome; `code` names a refusal.
struct TalkCallResult: Equatable {
    let success: Bool
    let code: String?
    let message: String?
    /// `talkSubmit`: the text waits behind the answer that is still running.
    var queued = false
}

extension MokunAPIService {
    func speechStatus(locale: String? = nil) async throws -> SpeechStatus {
        var params: [String: Any] = [:]
        if let locale { params["locale"] = locale }
        guard let raw = try await performActionRaw(method: "speechStatus", params: params) else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(raw, decoder: decoder) as SpeechStatus
    }

    /// Records the acceptance of the terms `version` in the runtime's settings.
    func speechAcceptTerms(version: Int) async throws -> Bool {
        let raw = try await performActionRaw(method: "speechAcceptTerms", params: ["version": version])
        return (raw as? [String: Any])?["success"] as? Bool ?? false
    }

    /// Reads one message aloud: its text goes to the runtime, the audio comes back on the stream route.
    func speechSynthesize(
        text: String, messageId: String?, voiceId: String? = nil, lang: String? = nil, sessionId: String?
    ) async throws -> SpeechOpenResult {
        var params: [String: Any] = ["text": text]
        if let messageId { params["messageId"] = messageId }
        if let lang { params["lang"] = lang }
        if let voiceId { params["voiceId"] = voiceId }
        return Self.openResult(try await performActionRaw(method: "speechSynthesize", params: params, sessionId: sessionId))
    }

    func speechCancel(streamId: String) async {
        _ = try? await performActionRaw(method: "speechCancel", params: ["streamId": streamId])
    }

    func talkStart(locale: String, sessionId: String?) async throws -> SpeechOpenResult {
        Self.openResult(try await performActionRaw(
            method: "talkStart", params: ["locale": locale, "output": "audio"], sessionId: sessionId
        ))
    }

    func talkStop(sessionId: String?) async {
        _ = try? await performActionRaw(method: "talkStop", params: [:], sessionId: sessionId)
    }

    /// `clientMessageId` names the utterance: a retry of the same one carries the same id, so the
    /// runtime does not take it as a second turn.
    func talkSubmit(text: String, locale: String, clientMessageId: String, sessionId: String?) async throws -> TalkCallResult {
        Self.callResult(try await performActionRaw(
            method: "talkSubmit",
            params: ["text": text, "locale": locale, "clientMessageId": clientMessageId],
            sessionId: sessionId
        ))
    }

    /// The client played the chunk to its end.
    func talkPlayback(chunkId: String, sessionId: String?) async {
        _ = try? await performActionRaw(method: "talkPlayback", params: ["chunkId": chunkId], sessionId: sessionId)
    }

    /// Barge-in: the runtime stops its own stream, the run and cuts the answer to what was heard.
    func talkInterrupt(sessionId: String?) async {
        _ = try? await performActionRaw(method: "talkInterrupt", params: [:], sessionId: sessionId)
    }

    /// The voice and speed live in the runtime's settings, so every client speaks the same way.
    /// Its own route: `updateSettings` takes the whole settings object, so a dict of two keys there
    /// would replace every provider, model and key with nothing. A nil `voiceId` goes out as `null`:
    /// the automatic voice, not "leave it as it is".
    func setSpeechPreferences(voiceId: String?, speed: Double) async throws -> Bool {
        let params: [String: Any] = ["speed": speed, "voiceId": voiceId ?? NSNull()]
        return Self.callResult(try await performActionRaw(method: "speechSetPreferences", params: params, sessionId: nil)).success
    }

    /// The stream route's request, authenticated like every other runtime HTTP call.
    func speechStreamRequest(streamId: String) throws -> URLRequest {
        guard !baseURL.isEmpty,
              let encoded = streamId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(baseURL)/api/speech/stream/\(encoded)") else {
            throw APIError.invalidURL
        }
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        request.timeoutInterval = SpeechStreamReader.idleTimeout
        HostTimeZoneHeader.apply(to: &request)
        return request
    }

    nonisolated static func openResult(_ raw: Any?) -> SpeechOpenResult {
        guard let dict = raw as? [String: Any] else {
            return .refused(code: "unavailable", message: "malformed_result")
        }
        if dict["success"] as? Bool == true, let streamId = dict["streamId"] as? String {
            return .opened(streamId: streamId)
        }
        return .refused(
            code: dict["code"] as? String ?? "unavailable",
            message: dict["error"] as? String ?? ""
        )
    }

    nonisolated static func callResult(_ raw: Any?) -> TalkCallResult {
        guard let dict = raw as? [String: Any] else {
            return TalkCallResult(success: false, code: "unavailable", message: nil)
        }
        return TalkCallResult(
            success: dict["success"] as? Bool ?? false,
            code: dict["code"] as? String,
            message: (dict["reason"] as? String) ?? (dict["error"] as? String),
            queued: dict["queued"] as? Bool ?? false
        )
    }
}

/// Reads one speech stream (`application/x-mokun-speech`) into frames; one reader per stream.
/// A data delegate hands every network read to the decoder at once: a small frame (an interrupt,
/// the end of a chunk) must not wait behind a buffer.
enum SpeechStreamReader {
    /// A talk stream may idle while the user thinks; the runtime ends an idle one itself.
    /// @provenance design
    nonisolated static let idleTimeout: TimeInterval = 3600

    /// The frames of `request` until the stream ends or the consumer stops iterating. A read-aloud
    /// stream ends on its own and is capped in total; a talk stream (`endless`) lives as long as its session.
    nonisolated static func frames(for request: URLRequest, endless: Bool = false) -> AsyncThrowingStream<SpeechStreamFrame, Error> {
        AsyncThrowingStream { continuation in
            let delegate = Delegate(continuation: continuation)
            let configuration = URLSessionConfiguration.ephemeral
            configuration.timeoutIntervalForRequest = idleTimeout
            if !endless { configuration.timeoutIntervalForResource = idleTimeout }
            let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
            session.dataTask(with: request).resume()
            continuation.onTermination = { _ in session.invalidateAndCancel() }
        }
    }

    private final class Delegate: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        private let continuation: AsyncThrowingStream<SpeechStreamFrame, Error>.Continuation
        /// Touched only on the session's serial delegate queue.
        private var decoder = SpeechStreamDecoder()

        init(continuation: AsyncThrowingStream<SpeechStreamFrame, Error>.Continuation) {
            self.continuation = continuation
        }

        func urlSession(
            _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
            completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void
        ) {
            if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                continuation.finish(throwing: APIError.httpStatus(
                    http.statusCode, HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
                ))
                completionHandler(.cancel)
                return
            }
            completionHandler(.allow)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            do {
                for frame in try decoder.push(data) { continuation.yield(frame) }
            } catch {
                continuation.finish(throwing: error)
                dataTask.cancel()
            }
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            if let error { continuation.finish(throwing: error) } else { continuation.finish() }
        }
    }
}
