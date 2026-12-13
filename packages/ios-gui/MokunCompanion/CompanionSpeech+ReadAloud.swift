import Foundation
import NaturalLanguage

/// Read-aloud of one chat message at a time: the Mac turns the message into speakable chunks, this
/// phone synthesizes and plays them.
extension CompanionSpeech {
    /// Starts reading `text` for `messageId`, or stops when that message is the one being read.
    /// `sessionId` is the chat the message is in; the stream is scoped to it.
    func toggleReadAloud(messageId: String, text: String, api: CompanionAPI, sessionId: String?) {
        if speakingId == messageId {
            stopReadAloud()
            return
        }
        stopReadAloud()
        failure = nil
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        speakingId = messageId
        readAloudSessionId = sessionId
        readAloudTask = Task { await readAloud(messageId: messageId, text: text, api: api, sessionId: sessionId) }
    }

    /// Stops reading; with `chat`, only when that chat is the one being read (a chat that closes or changes).
    func stopReadAloud(inChat chat: String? = nil) {
        guard speakingId != nil else { return }
        if let chat, readAloudSessionId != chat { return }
        readAloudTask?.cancel()
        readAloudTask = nil
        readAloudPipeline?.interrupt()
        readAloudPipeline = nil
        player.teardown()
        SpeechAudioSession.deactivate()
        if let streamId = readAloudStreamId {
            readAloudStreamId = nil
            Task { await cancelStream(streamId) }
        }
        speakingId = nil
        readAloudSessionId = nil
    }

    private func cancelStream(_ streamId: String) async { await readAloudApi?.speechCancel(streamId: streamId) }

    private func isCurrent(_ messageId: String) -> Bool { !Task.isCancelled && speakingId == messageId }

    private func fail(_ message: String, messageId: String) {
        if isCurrent(messageId) { failure = message }
    }

    private func readAloud(messageId: String, text: String, api: CompanionAPI, sessionId: String?) async {
        readAloudApi = api
        defer { if isCurrent(messageId) { finishReadAloud() } }
        warmUp()
        guard let opened = await open(messageId: messageId, text: text, api: api, sessionId: sessionId),
              isCurrent(messageId) else { return }
        guard case .opened(let streamId) = opened else {
            if case .refused(let code, let message) = opened { fail(Self.refusalText(code: code, message: message), messageId: messageId) }
            return
        }
        readAloudStreamId = streamId
        guard isCurrent(messageId), let request = api.speechStreamRequest(streamId: streamId) else {
            return fail(String(localized: "The voice connection could not be opened."), messageId: messageId)
        }
        do {
            try SpeechAudioSession.activate(.readAloud)
            try player.start()
        } catch {
            return fail(String(localized: "The audio output could not be started."), messageId: messageId)
        }
        let pipeline = makePipeline(api: api)
        pipeline.onIssue = { [weak self] issue in self?.report(issue, messageId: messageId) }
        readAloudPipeline = pipeline
        do {
            try await pipeline.run(frames: SpeechStreamReader.frames(for: request, pinnedTo: api.pinnedFingerprint))
        } catch SpeechModelStore.Failure.declined {
            return
        } catch {
            if !Task.isCancelled { fail(String(localized: "The voice connection was lost."), messageId: messageId) }
        }
    }

    /// The Mac's answer to the read request; a refusal for terms asks the person once and retries.
    private func open(messageId: String, text: String, api: CompanionAPI, sessionId: String?) async -> SpeechOpenResult? {
        if await refreshStatus(api: api) == nil { fail(String(localized: "The voices are not available right now."), messageId: messageId); return nil }
        let lang = Self.spokenLanguage(of: text)
        var opened = await api.speechSynthesize(text: text, messageId: messageId, lang: lang, sessionId: sessionId)
        if case .refused(SpeechOpenResult.termsRequired, _) = opened {
            guard let terms = status?.terms, await askConsent(terms, api: api), isCurrent(messageId) else { return nil }
            opened = await api.speechSynthesize(text: text, messageId: messageId, lang: lang, sessionId: sessionId)
        }
        return opened
    }

    private func report(_ issue: SpeechChunkPipeline.Issue, messageId: String) {
        switch issue {
        case .models(let message): fail(message, messageId: messageId)
        case .synthesis: fail(String(localized: "The voice could not speak this message."), messageId: messageId)
        }
    }

    private func finishReadAloud() {
        readAloudTask = nil
        readAloudPipeline = nil
        player.teardown()
        SpeechAudioSession.deactivate()
        readAloudStreamId = nil
        speakingId = nil
        readAloudSessionId = nil
    }

    nonisolated static func refusalText(code: String, message: String) -> String {
        switch code {
        case "unavailable": String(localized: "The voices are not available right now.")
        case "too_many_streams": String(localized: "Too many voice conversations are open. Close one and try again.")
        default: message.isEmpty ? String(localized: "The voice could not start.") : message
        }
    }

    /// Confidence below which the message's language is left to the engine (it then infers it).
    /// @provenance design
    nonisolated static let spokenLanguageConfidence = 0.6

    /// BCP-47 primary language of a message for the voice, from Apple's statistical recognizer; nil when
    /// it is unsure, so a mixed or very short text is not forced into one language.
    nonisolated static func spokenLanguage(of text: String) -> String? {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        guard let best = recognizer.languageHypotheses(withMaximum: 1).first,
              best.value >= spokenLanguageConfidence else { return nil }
        return best.key.rawValue
    }
}
