import MokunGUIKit
import Foundation

/// What the person says: recognizer updates, barge-in, the end of an utterance and its hand-over to the Mac.
extension TalkModeController {
    func heard(_ update: TalkRecognitionSession.Update) {
        guard stage == .running, !isMuted else { return }
        let phase = talkPhase
        liveText = update.text
        if TalkTurnPolicy.isBargeIn(text: update.text, phase: phase, isFinal: update.isFinal, fullDuplex: echoCancelling), !interruptSent {
            bargeIn()
        } else if phase != "speaking" {
            interruptSent = false
        }
        submitTask?.cancel()
        let delay = TalkTurnPolicy.submitDelay(isFinal: update.isFinal)
        submitTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            await self?.handOver()
        }
    }

    /// The Mac's phase of this chat's talk session, as the state stream last said it.
    private var talkPhase: String? {
        guard let api, api.state.sessionId == sessionId else { return nil }
        return api.state.talk?.phase
    }

    /// The person takes the floor: the voice stops here and on the Mac, and what is still on its way of the cut answer is dropped.
    private func bargeIn() {
        interruptSent = true
        interruptedTurn = highestTurn
        pipeline?.interrupt()
        inFlightChunks.removeAll()
        if let api {
            let sessionId = sessionId
            Task { await api.talkInterrupt(sessionId: sessionId) }
        }
    }

    /// Looks at the microphone level and hands the words so far on once the person has gone quiet,
    /// without waiting for the recognizer to finalize them.
    func beginWatchingLevel() {
        levelTask?.cancel()
        utterance = UtteranceEndDetector()
        levelTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: TalkTurnPolicy.levelPollInterval)
                self?.watchLevel()
            }
        }
    }

    private func watchLevel() {
        guard stage == .running, !isMuted, let recognition else { return utterance.reset() }
        utterance.ingest(level: micLevel.value, at: ProcessInfo.processInfo.systemUptime)
        guard utterance.isUtteranceOver,
              !recognition.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        utterance.reset()
        submitTask?.cancel()
        submitTask = nil
        Task { await handOver() }
    }

    private func handOver() async {
        guard let recognition, let api else { return }
        let text = recognition.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let lastAnswer = api.state.messages?.last { $0.role == "assistant" && $0.talk != nil && !($0.text ?? "").isEmpty }
        let verdict = TalkTurnPolicy.verdict(
            text: text, phase: talkPhase, afterQuestion: TalkTurnPolicy.endsWithQuestion(lastAnswer?.text), bargedIn: interruptSent)
        // What the recognizer still says about these words later is not a new utterance (`clear`).
        recognition.clear()
        liveText = ""
        interruptSent = false
        guard verdict == .submit else { return }
        let now = ContinuousClock.now
        if let last = lastHandOver, TalkRepeatGuard.isEcho(text, of: last.text, after: now - last.at) { return }
        lastHandOver = (text, now)
        Haptics.tap()
        // Its own task: the next recognizer update cancels `submitTask`, and that must not cancel the request.
        let generation = runGeneration
        Task { [weak self] in await self?.submit(text: text, api: api, generation: generation) }
    }

    /// Sends one utterance; a call that got no answer is repeated once under the same id, so the Mac
    /// cannot take it for two turns. A failure that remains is shown.
    private func submit(text: String, api: CompanionAPI, generation: Int) async {
        let clientMessageId = UUID().uuidString
        var result = await api.talkSubmit(text: text, locale: locale, clientMessageId: clientMessageId, sessionId: sessionId)
        if !result.success, result.code == "unavailable" {
            result = await api.talkSubmit(text: text, locale: locale, clientMessageId: clientMessageId, sessionId: sessionId)
        }
        guard stage == .running, runGeneration == generation else { return }
        if result.success {
            if result.queued {
                answerQueued = true
                queuedBehindTurn = highestTurn
            }
            if submitNoticeActive { notice = nil; submitNoticeActive = false }
            return
        }
        submitNoticeActive = true
        notice = result.message ?? String(localized: "Your message could not be sent. Check the connection and try again.")
    }
}
