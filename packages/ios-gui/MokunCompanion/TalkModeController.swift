import AVFoundation
import MokunGUIKit
import Foundation

/// Talk mode on the phone: one `AVAudioEngine` with voice processing (echo cancellation) captures the
/// microphone for SpeechAnalyzer and plays the Mac's answer on the same engine, so the canceller has
/// its reference. The Mac owns the conversation and the being's phase (`CompanionState.talk`); this
/// controller owns the audio, the user's live words and the heard-so-far mark. The audio graph lives in
/// `+Audio`, the Mac's stream in `+Stream`, the user's words in `+Listening`.
@MainActor
final class TalkModeController: ObservableObject {
    enum Stage: Equatable {
        case off
        /// Terms and microphone permission: sheets of the chat, no talk screen yet.
        case preparing
        /// The voice model, the recognizer, the audio engine and the Mac's session are coming up.
        case starting
        case running
    }

    /// The speech recognition model is being installed; `fraction` is nil until its size is known.
    struct ModelPreparation: Equatable {
        var fraction: Double?
    }

    @Published var stage: Stage = .off
    @Published private(set) var isMuted = false
    /// Why the last session did not start or ended: survives `.off` (the composer shows it).
    /// Nil for an ending the person asked for.
    @Published private(set) var failure: String?
    @Published private(set) var modelPreparation: ModelPreparation?
    /// The language the recognizer listens in (BCP-47); the Mac speaks its reply in it.
    @Published var locale = ""
    /// The Mac's stream of this session: only a talk state carrying it is this session's.
    var streamId: String?
    /// What the person is saying right now (finalized + volatile); empty between utterances.
    @Published var liveText = ""
    /// A standing fact the screen shows instead of nothing (no echo cancellation, a text that did not go through).
    @Published var notice: String?
    @Published var submitNoticeActive = false
    /// The last words wait behind the answer that is still running.
    @Published var answerQueued = false
    /// The chunk of the answer the person last heard in full: `segment` names its stretch of text.
    @Published var spokenSegment = ""
    @Published var spokenEnd = 0
    /// The stretch of text the Mac is sending chunks for, and where those chunks end (UTF-16).
    @Published var receivingSegment = ""
    @Published var chunkBoundaries: [Int] = []

    /// The talk screen is up (the talk session is starting or running).
    var presentsStage: Bool { stage == .starting || stage == .running }
    var isActive: Bool { stage != .off }
    /// How much of the displayed answer the person has heard.
    var heardEnd: Int { spokenSegment == receivingSegment ? spokenEnd : 0 }

    /// The microphone's loudness, read by the being while it listens; the answer's is the player's.
    let micLevel = SpeechOutputLevel()
    var player: SpeechLocalPlayer?
    var recognition: TalkRecognitionSession?
    var pipeline: SpeechChunkPipeline?
    var routeWatcher: TalkRouteWatcher?
    var api: CompanionAPI?
    weak var speech: CompanionSpeech?
    var sessionId: String?
    /// The route the graph was built for, and the microphone's sample rate then.
    var audioFingerprint = ""
    var micSampleRate: Double = 0
    var isRebuildingAudio = false
    var streamTask: Task<Void, Never>?
    var submitTask: Task<Void, Never>?
    var levelTask: Task<Void, Never>?
    var utterance = UtteranceEndDetector()
    var chunkEnds: [String: Int] = [:]
    /// Chunks of the voice's own sentences (status, filler): they never move the heard mark.
    var cueChunks = Set<String>()
    /// Chunks whose frame arrived and that are not played yet.
    var inFlightChunks = Set<String>()
    /// The newest turn a chunk arrived for, the turn a local barge-in cut off, and the turn the queued text waits behind.
    var highestTurn: Int?
    var interruptedTurn: Int?
    var queuedBehindTurn: Int?
    /// The last utterance handed to the Mac and when: a late repeat of it is not a new turn.
    var lastHandOver: (text: String, at: ContinuousClock.Instant)?
    var interruptSent = false
    /// Whether no echo of the answer reaches the microphone (voice processing, or headphones);
    /// without that the answer is not interruptible by voice.
    var echoCancelling = true
    /// Bumped by every start and every teardown: an await that wakes up under another value belongs to a session that is gone.
    var runGeneration = 0
    /// The Mac may have a talk session for this phone that `talkStop` has not closed yet.
    var sessionOpened = false

    // MARK: - Session

    func start(api: CompanionAPI, speech: CompanionSpeech, sessionId: String?) async {
        guard stage == .off else { return }
        self.api = api
        self.speech = speech
        self.sessionId = sessionId
        runGeneration += 1
        let generation = runGeneration
        stage = .preparing
        failure = nil
        notice = nil
        isMuted = false
        liveText = ""
        resetHeard()
        speech.stopReadAloud()
        guard await speech.acceptTermsIfNeeded(api: api) else {
            guard runGeneration == generation else { return }
            return fail(nil)
        }
        guard await AVAudioApplication.requestRecordPermission() else {
            guard runGeneration == generation else { return }
            return fail(String(localized: "Microphone access denied — enable it in Settings."))
        }
        guard runGeneration == generation else { return }
        stage = .starting
        do {
            let rig = try await bringUpAudio()
            guard runGeneration == generation else { return rig.release() }
            adopt(rig)
            try await prepareVoice(for: rig.recognition.locale)
            guard runGeneration == generation else { return }
            try await open(api: api, speech: speech, generation: generation)
        } catch SpeechModelStore.Failure.declined {
            guard runGeneration == generation else { return }
            fail(nil)
        } catch {
            guard runGeneration == generation else { return }
            fail(error.localizedDescription)
        }
    }

    /// The Mac's talk session: opened (after the terms, when it asks for them) and its stream read.
    private func open(api: CompanionAPI, speech: CompanionSpeech, generation: Int) async throws {
        sessionOpened = true
        var outcome = await api.talkStart(locale: locale, sessionId: sessionId)
        if case .refused(SpeechOpenResult.termsRequired, _) = outcome, let terms = speech.status?.terms {
            guard await speech.askConsent(terms, api: api), runGeneration == generation else { return fail(nil) }
            outcome = await api.talkStart(locale: locale, sessionId: sessionId)
        }
        switch outcome {
        case .opened(let streamId):
            // Stopped while the Mac was opening the session: close what it opened.
            guard runGeneration == generation else {
                Task { await api.talkStop(sessionId: sessionId) }
                return
            }
            self.streamId = streamId
            stage = .running
            readStream(streamId: streamId, api: api)
            beginWatchingLevel()
        case .refused(let code, let message):
            guard runGeneration == generation else { return }
            // A refusal the Mac wrote opened nothing; a silent one may have come after it did.
            if !message.isEmpty || code != "unavailable" { sessionOpened = false }
            fail(CompanionSpeech.refusalText(code: code, message: message))
        }
    }

    /// The voice model is on the phone and loaded before the first answer needs it.
    private func prepareVoice(for locale: Locale) async throws {
        let language = locale.language.languageCode?.identifier ?? locale.identifier
        try await pipeline?.prepare(engine: SpeechVoiceMap.engine(forLanguage: language))
    }

    /// Beenden: the Mac ends the session, the audio comes down.
    func stop() {
        guard stage != .off else { return }
        closeRuntimeSession()
        teardown()
    }

    func dismissFailure() { failure = nil }

    func toggleMute() {
        isMuted.toggle()
        recognition?.feeder.isMuted = isMuted
        if isMuted {
            submitTask?.cancel()
            recognition?.clear()
            liveText = ""
        }
    }

    /// Closes the Mac's talk session, when this phone opened one. Idempotent.
    @discardableResult
    func closeRuntimeSession() -> Task<Void, Never>? {
        guard sessionOpened, let api else { return nil }
        sessionOpened = false
        let sessionId = sessionId
        return Task { await api.talkStop(sessionId: sessionId) }
    }

    func teardown() {
        runGeneration += 1
        streamTask?.cancel()
        streamTask = nil
        submitTask?.cancel()
        submitTask = nil
        levelTask?.cancel()
        levelTask = nil
        utterance = UtteranceEndDetector()
        releaseAudio()
        pipeline?.interrupt()
        pipeline = nil
        SpeechAudioSession.deactivate()
        stage = .off
        streamId = nil
        liveText = ""
        isMuted = false
        interruptSent = false
        modelPreparation = nil
        micLevel.value = 0
        resetHeard()
    }

    /// The session cannot go on: audio down, the Mac's session closed, `message` kept for the composer.
    func fail(_ message: String?) {
        guard stage != .off else { return }
        closeRuntimeSession()
        teardown()
        failure = message
    }

    func setModelPreparation(_ preparation: ModelPreparation?) { modelPreparation = preparation }

    func resetHeard() {
        spokenSegment = ""
        spokenEnd = 0
        receivingSegment = ""
        chunkBoundaries = []
        chunkEnds.removeAll()
        cueChunks.removeAll()
        inFlightChunks.removeAll()
        highestTurn = nil
        interruptedTurn = nil
        queuedBehindTurn = nil
        answerQueued = false
        submitNoticeActive = false
        lastHandOver = nil
    }
}
