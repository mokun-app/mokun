// Services/VoiceService+ReadAloud.swift
// Read-aloud through the runtime's bundled speech (`speechSynthesize` + the stream route),
// and the one-time consent to the models' terms that read-aloud and talk mode share.

import MokunGUIKit
import Foundation
import NaturalLanguage

/// The model terms the user has to accept before the first read-aloud or talk session.
struct SpeechConsentRequest: Identifiable {
    let id = UUID()
    let terms: SpeechTerms
}

extension VoiceService {
    // MARK: - Consent

    /// True once the model terms are accepted; asks the user (a sheet) the first time. A version the
    /// Mac has stored settles it without a round trip: the runtime refuses with `terms_required` when
    /// its terms moved on, and the caller then asks again with `force`.
    func ensureTermsAccepted(api: MokunAPIService, force: Bool = false) async -> Bool {
        if force { UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.speechTermsAcceptedVersion) }
        else if UserDefaults.standard.integer(forKey: MokunDefaultsKey.speechTermsAcceptedVersion) > 0 { return true }
        guard let status = try? await api.speechStatus() else { return false }
        if status.terms.accepted {
            UserDefaults.standard.set(status.terms.version, forKey: MokunDefaultsKey.speechTermsAcceptedVersion)
            return true
        }
        // A second request while one is open answers the first with a no.
        consentContinuation?.resume(returning: false)
        return await withCheckedContinuation { continuation in
            consentContinuation = continuation
            consentRequest = SpeechConsentRequest(terms: status.terms)
        }
    }

    /// The user closed the consent sheet without accepting. The sheet also closes itself after
    /// "Understood"; that must not answer the pending request while the acceptance is still on its way.
    func declineConsent() {
        guard !isResolvingConsent else { return }
        consentRequest = nil
        consentContinuation?.resume(returning: false)
        consentContinuation = nil
    }

    func resolveConsent(accepted: Bool, api: MokunAPIService) async {
        guard let request = consentRequest else { return }
        isResolvingConsent = true
        defer { isResolvingConsent = false }
        var granted = accepted
        if accepted {
            granted = (try? await api.speechAcceptTerms(version: request.terms.version)) ?? false
            if granted { UserDefaults.standard.set(request.terms.version, forKey: MokunDefaultsKey.speechTermsAcceptedVersion) }
        }
        consentRequest = nil
        consentContinuation?.resume(returning: granted)
        consentContinuation = nil
    }

    // MARK: - Read-aloud

    /// `sessionId` is the chat the message belongs to; the runtime scopes the stream to it.
    func toggleReadAloud(messageId: String, text: String, api: MokunAPIService, sessionId: String? = nil) {
        if speakingMessageId == messageId {
            stopReadAloud()
            return
        }
        stopReadAloud()
        readAloudFailure = nil
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        speakingMessageId = messageId
        readAloudTask = Task { await readAloud(messageId: messageId, text: text, api: api, sessionId: sessionId) }
    }

    func dismissReadAloudFailure() { readAloudFailure = nil }

    func stopReadAloud() {
        readAloudTask?.cancel()
        readAloudTask = nil
        readAloudPlayer?.teardown()
        readAloudPlayer = nil
        if let streamId = readAloudStreamId {
            readAloudStreamId = nil
            Task { await MokunAPIService.shared.speechCancel(streamId: streamId) }
        }
        speakingMessageId = nil
    }

    private func isCurrentReadAloud(_ messageId: String) -> Bool {
        !Task.isCancelled && speakingMessageId == messageId
    }

    private func failReadAloud(_ message: String, messageId: String) {
        if isCurrentReadAloud(messageId) { readAloudFailure = message }
    }

    private func readAloud(messageId: String, text: String, api: MokunAPIService, sessionId: String?) async {
        defer { if speakingMessageId == messageId, !Task.isCancelled { finishReadAloud() } }
        guard await ensureTermsAccepted(api: api), isCurrentReadAloud(messageId) else { return }
        var opened: SpeechOpenResult?
        let lang = Self.spokenLanguage(of: text)
        do {
            opened = try await api.speechSynthesize(text: text, messageId: messageId, lang: lang, sessionId: sessionId)
            if case .refused("terms_required", _) = opened {
                guard await ensureTermsAccepted(api: api, force: true), isCurrentReadAloud(messageId) else { return }
                opened = try await api.speechSynthesize(text: text, messageId: messageId, lang: lang, sessionId: sessionId)
            }
        } catch {
            NSLog("[voice] read-aloud request failed: %@", error.localizedDescription)
            return failReadAloud(error.localizedDescription, messageId: messageId)
        }
        guard case .opened(let streamId) = opened else {
            if case .refused(let code, let message) = opened {
                NSLog("[voice] read-aloud refused (%@): %@", code, message)
                failReadAloud(TalkModeController.refusalText(code: code, message: message), messageId: messageId)
            }
            return
        }
        guard isCurrentReadAloud(messageId) else {
            await api.speechCancel(streamId: streamId)
            return
        }
        readAloudStreamId = streamId
        // Stopping while the device is looked up must not leave a player behind.
        let device = await Task.detached { Self.resolvedReadAloudAudioDevice() }.value
        guard isCurrentReadAloud(messageId) else { return }
        let player = SpeechPlayer()
        player.selectOutputDevice(device)
        do {
            try player.start()
        } catch {
            NSLog("[voice] read-aloud could not start the audio engine: %@", error.localizedDescription)
            player.teardown()
            return failReadAloud(String(localized: "The audio output could not be started."), messageId: messageId)
        }
        readAloudPlayer = player
        guard let request = try? api.speechStreamRequest(streamId: streamId) else {
            return failReadAloud(String(localized: "The voice connection could not be opened."), messageId: messageId)
        }
        do {
            for try await frame in SpeechStreamReader.frames(for: request) {
                switch frame {
                case .audio(let audio): player.enqueue(audio)
                case .interrupt: player.stop()
                case .end, .chunk, .unknown: break
                }
                if case .end = frame { break }
            }
        } catch {
            if !Task.isCancelled { NSLog("[voice] read-aloud stream failed: %@", error.localizedDescription) }
            return failReadAloud(String(localized: "The voice connection was lost."), messageId: messageId)
        }
        // The stream is over; what was queued still plays out.
        await player.waitUntilSilent()
    }

    private func finishReadAloud() {
        readAloudTask = nil
        readAloudPlayer?.teardown()
        readAloudPlayer = nil
        readAloudStreamId = nil
        speakingMessageId = nil
    }
}

extension VoiceService {
    /// Confidence below which the message's language is left to the engine (it then infers it).
    /// @provenance design
    nonisolated static let spokenLanguageConfidence = 0.6

    /// BCP-47 primary language of a message for the voice, from Apple's statistical recognizer;
    /// nil when it is unsure, so a mixed or very short text is not forced into one language.
    nonisolated static func spokenLanguage(of text: String) -> String? {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        guard let best = recognizer.languageHypotheses(withMaximum: 1).first,
              best.value >= spokenLanguageConfidence else { return nil }
        return best.key.rawValue
    }
}
