import Foundation

/// What the speech plane can do on the Mac, with the terms in the app's language (`speechStatus`).
struct SpeechStatus: Decodable, Equatable, Sendable {
    struct Engine: Decodable, Equatable, Sendable { let available: Bool }
    struct Settings: Decodable, Equatable, Sendable {
        let voiceId: String?
        let speed: Double
    }

    let engines: [String: Engine]
    let voices: [SpeechVoice]
    let terms: SpeechTerms
    let settings: Settings

    /// What the player speaks with.
    var playback: SpeechPlaybackSettings {
        SpeechPlaybackSettings(voiceId: settings.voiceId, speed: settings.speed, voices: voices)
    }
}

struct SpeechTerms: Decodable, Equatable, Sendable {
    let version: Int
    let accepted: Bool
    let title: String
    /// Plain text: intro, heading, one `- ` line per restriction, closing.
    let text: String
}

/// A speech call the Mac answered or refused (`terms_required`, `unavailable`, ...).
enum SpeechOpenResult: Equatable, Sendable {
    case opened(streamId: String)
    case refused(code: String, message: String)

    static let termsRequired = "terms_required"
}

/// A talk call's outcome; `code` names a refusal.
struct TalkCallResult: Equatable, Sendable {
    let success: Bool
    let code: String?
    let message: String?
    /// `talkSubmit`: the text waits behind the answer that is still running.
    var queued = false
}

/// Read-aloud and talk mode over IPC (`speech-processor.ts`) and the stream route. The Mac only sends
/// text (`output: "text"`); this phone synthesizes and plays it (`CompanionSpeech`).
extension CompanionAPI {
    func speechStatus() async -> SpeechStatus? {
        struct Wrapper: Decodable { let result: SpeechStatus? }
        guard let reply = await rawAction("speechStatus", params: [:]), reply.status == 200 else { return nil }
        return (try? JSONDecoder().decode(Wrapper.self, from: reply.data))?.result
    }

    /// Records the acceptance of the terms `version` in the Mac's settings.
    func speechAcceptTerms(version: Int) async -> Bool {
        Self.callResult(await rawAction("speechAcceptTerms", params: ["version": version])?.data).success
    }

    /// The voice and speed live in the Mac's settings so every client speaks alike. Its own route:
    /// `updateSettings` takes the whole settings object. A nil `voiceId` goes out as `null`, the
    /// automatic voice, not "leave it as it is".
    func setSpeechPreferences(voiceId: String?, speed: Double) async -> Bool {
        let params: [String: Any] = ["speed": speed, "voiceId": voiceId ?? NSNull()]
        return Self.callResult(await rawAction("speechSetPreferences", params: params)?.data).success
    }

    /// Reads one message aloud: its text goes to the Mac, the chunks come back on the stream route.
    func speechSynthesize(text: String, messageId: String?, lang: String?, sessionId: String?) async -> SpeechOpenResult {
        var params: [String: Any] = ["text": text, "output": "text"]
        if let messageId { params["messageId"] = messageId }
        if let lang { params["lang"] = lang }
        return Self.openResult(await rawAction("speechSynthesize", params: params, sessionId: sessionId)?.data)
    }

    func speechCancel(streamId: String) async {
        _ = await rawAction("speechCancel", params: ["streamId": streamId])
    }

    func talkStart(locale: String, sessionId: String?) async -> SpeechOpenResult {
        Self.openResult(await rawAction("talkStart", params: ["locale": locale, "output": "text"], sessionId: sessionId)?.data)
    }

    func talkStop(sessionId: String?) async {
        _ = await rawAction("talkStop", params: [:], sessionId: sessionId)
    }

    /// `clientMessageId` names the utterance: a retry of the same one carries the same id, so the Mac
    /// does not take it as a second turn.
    func talkSubmit(text: String, locale: String, clientMessageId: String, sessionId: String?) async -> TalkCallResult {
        Self.callResult(await rawAction(
            "talkSubmit", params: ["text": text, "locale": locale, "clientMessageId": clientMessageId],
            sessionId: sessionId)?.data)
    }

    /// The phone played the chunk to its end.
    func talkPlayback(chunkId: String, sessionId: String?) async {
        _ = await rawAction("talkPlayback", params: ["chunkId": chunkId], sessionId: sessionId)
    }

    /// Barge-in: the Mac stops its stream and the run, and cuts the answer to what was heard.
    func talkInterrupt(sessionId: String?) async {
        _ = await rawAction("talkInterrupt", params: [:], sessionId: sessionId)
    }

    /// The stream route's request, authenticated like every other Mac HTTP call; read it with
    /// `SpeechStreamReader.frames(for:pinnedTo: pinnedFingerprint)`.
    func speechStreamRequest(streamId: String) -> URLRequest? {
        guard let baseURL, let encoded = streamId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else { return nil }
        let origin = baseURL.absoluteString.hasSuffix("/") ? String(baseURL.absoluteString.dropLast()) : baseURL.absoluteString
        guard let url = URL(string: "\(origin)/api/speech/stream/\(encoded)") else { return nil }
        var request = URLRequest(url: url)
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        return request
    }

    /// How this phone downloads the model files; nil while no Mac is connected.
    var speechModelTransport: (any SpeechModelTransport)? {
        guard let baseURL else { return nil }
        return CompanionSpeechTransport(baseURL: baseURL, token: token, fingerprint: pinnedFingerprint)
    }

    nonisolated static func openResult(_ data: Data?) -> SpeechOpenResult {
        guard let result = resultObject(data) else { return .refused(code: "unavailable", message: "") }
        if result["success"] as? Bool == true, let streamId = result["streamId"] as? String { return .opened(streamId: streamId) }
        return .refused(code: result["code"] as? String ?? "unavailable", message: result["error"] as? String ?? "")
    }

    nonisolated static func callResult(_ data: Data?) -> TalkCallResult {
        guard let result = resultObject(data) else { return TalkCallResult(success: false, code: "unavailable", message: nil) }
        return TalkCallResult(
            success: result["success"] as? Bool ?? false, code: result["code"] as? String,
            message: (result["reason"] as? String) ?? (result["error"] as? String), queued: result["queued"] as? Bool ?? false)
    }

    /// The `result` object of an action reply.
    private nonisolated static func resultObject(_ data: Data?) -> [String: Any]? {
        guard let data, let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return body["result"] as? [String: Any]
    }
}
