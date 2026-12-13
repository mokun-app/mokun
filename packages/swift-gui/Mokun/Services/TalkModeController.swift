// Services/TalkModeController.swift
// Talk mode on the Mac: one AVAudioEngine with voice processing (echo cancellation) captures the
// microphone for SpeechAnalyzer and plays the runtime's speech on the same engine, so the
// canceller has its reference. The runtime owns the conversation and the being's phase
// (`AgentState.talk`); this controller owns audio, the user's live words and the heard-so-far mark.
// The audio graph lives in `+Audio`, the runtime's stream in `+Stream`, the user's words in `+Listening`.

import AVFoundation
import MokunGUIKit
import Foundation
import SwiftUI

@MainActor
@Observable
final class TalkModeController {
    enum Stage: Equatable {
        case off
        /// Permissions, speech model, audio engine and the runtime session are coming up.
        case starting
        case running
    }

    /// Whether the composer's "Speak" button can start a session, and why not.
    enum Availability: Equatable {
        case unknown
        case available
        case unavailable(reason: String)
    }

    struct ModelPreparation: Equatable {
        /// 0...1; nil while the download's size is not known yet.
        var fraction: Double?
    }

    private(set) var stage: Stage = .off
    private(set) var availability: Availability = .unknown
    private(set) var isMuted = false
    /// What the runtime reports for its own recognizer; informational.
    private(set) var recognitionAvailable: Bool?
    /// Why the last session did not start or ended: survives `.off` (the composer shows it) until
    /// `dismissFailure()` or the next `start`. Nil for an ending the user asked for.
    private(set) var failure: String?
    /// The speech recognition model is being installed (a download behind "Starting", also when a
    /// language is picked mid-session); nil otherwise.
    private(set) var modelPreparation: ModelPreparation?
    private(set) var voices: [SpeechVoice] = []
    private(set) var selectedVoiceId: String?
    /// Speaking pace of the answers (runtime setting `speechSpeed`).
    private(set) var speed: Double = 1
    /// Languages with an installed recognizer model, for the footer's language pick.
    private(set) var languages: [Locale] = []
    /// The stored pick: a BCP-47 identifier or `VoiceService.dictationLanguageAuto`.
    private(set) var languageSelection = UserDefaults.standard.string(forKey: MokunDefaultsKey.dictationLanguage)
        ?? VoiceService.dictationLanguageAuto
    /// The runtime's talk stream of this session: only a runtime state carrying it is this session's.
    private(set) var streamId: String?

    // Written by the controller's own extensions as well; views only read them.

    /// What the user is saying right now (finalized + volatile); empty between utterances.
    var liveText = ""
    /// A message the footer shows instead of the status while a session runs (a refusal, a text that
    /// did not go through, no echo cancellation).
    var notice: String?
    /// The user's last text waits behind the answer that is still running; cleared when the next
    /// answer's audio arrives.
    var answerQueued = false
    /// The chunk of the answer the user last heard in full: `segment` names its stretch of text.
    var spokenSegment = ""
    var spokenEnd = 0
    /// The stretch of text the runtime is sending audio for now.
    var receivingSegment = ""
    /// Where the chunks of `receivingSegment` end (UTF-16): the answer's lines.
    var chunkBoundaries: [Int] = []
    /// The language the recognizer listens in (BCP-47), for the footer's voice picker.
    var locale = ""

    var isActive: Bool { stage != .off }

    /// What the being reads while it draws: the answer's loudness, else the microphone's.
    let micLevel = SpeechLevelBox()
    @ObservationIgnored var player: SpeechPlayer?

    @ObservationIgnored var api: MokunAPIService?
    @ObservationIgnored weak var voice: VoiceService?
    @ObservationIgnored var sessionId: String?
    @ObservationIgnored var recognition: SpeechRecognitionSession?
    @ObservationIgnored var engine: AVAudioEngine?
    @ObservationIgnored var routeWatcher: TalkAudioRouteWatcher?
    /// The devices the audio graph was built for (`StartInputs.fingerprint`).
    @ObservationIgnored var audioFingerprint = ""
    @ObservationIgnored var isRebuildingAudio = false
    @ObservationIgnored var streamTask: Task<Void, Never>?
    @ObservationIgnored var submitTask: Task<Void, Never>?
    @ObservationIgnored var levelTask: Task<Void, Never>?
    @ObservationIgnored var utterance = UtteranceEndDetector()
    @ObservationIgnored var chunkEnds: [String: Int] = [:]
    /// Chunks of the voice's own sentences (status, filler): they never move the heard mark.
    @ObservationIgnored var cueChunks = Set<String>()
    /// Chunks whose first frame arrived and that are not played yet, and when the voice last ran dry.
    @ObservationIgnored var inFlightChunks = Set<String>()
    @ObservationIgnored var ranDryAt: ContinuousClock.Instant?
    /// The newest turn audio arrived for, the turn a local barge-in cut off, and the turn the queued text waits behind.
    @ObservationIgnored var highestTurn: Int?
    @ObservationIgnored var interruptedTurn: Int?
    @ObservationIgnored var queuedBehindTurn: Int?
    @ObservationIgnored var submitNoticeActive = false
    /// The last utterance handed to the runtime and when: a late repeat of it is not a new turn.
    @ObservationIgnored var lastHandOver: (text: String, at: ContinuousClock.Instant)?

    @ObservationIgnored var interruptSent = false
    /// Whether no echo of the answer reaches the microphone (voice processing, or headphones);
    /// without that the answer is not interruptible by voice.
    @ObservationIgnored var echoCancelling = true
    /// Bumped by every start and every teardown: an await that wakes up under another value belongs to a session that is gone.
    @ObservationIgnored var runGeneration = 0
    /// The runtime has a talk session for this client that `talkStop` has not closed yet.
    @ObservationIgnored var sessionOpened = false

    /// The footer's language menu: BCP-47 identifiers, installed ones plus the one in use.
    var languageMenu: [String] {
        SpeechLanguageChoice.menu(installed: languages.map { $0.identifier(.bcp47) }, current: locale, displayName: Self.languageName)
    }

    nonisolated static func languageName(_ identifier: String) -> String {
        Locale.current.localizedString(forIdentifier: identifier) ?? identifier
    }

    // MARK: - Availability

    /// Reads what the runtime can speak; the composer button enables itself from it.
    func refreshAvailability(api: MokunAPIService) async {
        guard SpeechRecognitionSession.isSupported else {
            availability = .unavailable(reason: String(localized: "Speech recognition is not available on this Mac."))
            return
        }
        let status: SpeechStatus
        do {
            status = try await api.speechStatus()
        } catch {
            availability = .unavailable(reason: String(localized: "Mokun could not reach its speech service."))
            return
        }
        recognitionAvailable = status.recognition.available
        availability = status.canSpeak
            ? .available
            : .unavailable(reason: String(localized: "The bundled voices are not installed in this build."))
        voices = status.voices
        selectedVoiceId = status.settings.voiceId
        speed = status.settings.speed
        languages = await SpeechRecognitionSession.installedLanguages()
        languageSelection = UserDefaults.standard.string(forKey: MokunDefaultsKey.dictationLanguage) ?? VoiceService.dictationLanguageAuto
    }

    // MARK: - Session

    func start(api: MokunAPIService, voice: VoiceService, sessionId: String?) async {
        guard stage == .off else { return }
        self.api = api
        self.voice = voice
        self.sessionId = sessionId
        runGeneration += 1
        let generation = runGeneration
        stage = .starting
        notice = nil
        failure = nil
        isMuted = false
        liveText = ""
        resetHeard()
        voice.stopDictation()
        voice.stopReadAloud()
        let began = ContinuousClock.now
        // The input lookup (CoreAudio) and the terms check (a round trip) do not need each other.
        async let inputs = Task.detached(operation: { Self.inputsForStart() }).value
        let termsAccepted = await voice.ensureTermsAccepted(api: api)
        let microphone = termsAccepted ? await VoiceService.requestMicrophoneAccess() : false
        let resolvedInputs = await inputs
        guard runGeneration == generation else { return }
        guard termsAccepted else { return fail(nil) }
        guard microphone else {
            return fail(String(localized: "Microphone permission denied. Enable it in System Settings > Privacy & Security > Microphone."))
        }
        TalkDebugLog.write("terms + microphone ready after \(Self.since(began))")
        do {
            let rig = try await bringUpAudioPreferringEchoCancellation(voice: voice, inputs: resolvedInputs)
            guard runGeneration == generation else { return rig.release() }
            adopt(rig)
            TalkDebugLog.write("audio up after \(Self.since(began)), locale=\(locale), echoCancelling=\(echoCancelling); talkStart")
            var outcome = try await api.talkStart(locale: locale, sessionId: sessionId)
            if case .refused("terms_required", _) = outcome {
                let accepted = await voice.ensureTermsAccepted(api: api, force: true)
                guard runGeneration == generation else { return }
                guard accepted else { return fail(nil) }
                outcome = try await api.talkStart(locale: locale, sessionId: sessionId)
            }
            TalkDebugLog.write("talkStart -> \(outcome) after \(Self.since(began))")
            switch outcome {
            case .opened(let streamId):
                // Stopped while the runtime was opening the session: close what it opened.
                guard runGeneration == generation else {
                    Task { await api.talkStop(sessionId: sessionId) }
                    return
                }
                sessionOpened = true
                self.streamId = streamId
                stage = .running
                readStream(streamId: streamId, api: api)
                beginWatchingLevel()
            case .refused(let code, let message):
                guard runGeneration == generation else { return }
                fail(Self.refusalText(code: code, message: message))
            }
        } catch {
            guard runGeneration == generation else { return }
            fail(error.localizedDescription)
        }
    }

    nonisolated static func since(_ start: ContinuousClock.Instant) -> String {
        (ContinuousClock.now - start).formatted(.units(allowed: [.seconds, .milliseconds], width: .narrow))
    }

    /// Beenden: the runtime ends the session, the audio comes down.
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

    /// `nil` is the automatic voice: the runtime is told `null`.
    func selectVoice(_ id: String?) {
        selectedVoiceId = id
        guard let api else { return }
        let speed = speed
        Task { _ = try? await api.setSpeechPreferences(voiceId: id, speed: speed) }
    }

    func selectSpeed(_ value: Double) {
        speed = value
        guard let api else { return }
        let voiceId = selectedVoiceId
        Task { _ = try? await api.setSpeechPreferences(voiceId: voiceId, speed: value) }
    }

    /// Listening language (shared with dictation): the session restarts in the new language, after
    /// the runtime has closed the old one.
    func selectLanguage(_ identifier: String, voice: VoiceService) {
        UserDefaults.standard.set(identifier, forKey: MokunDefaultsKey.dictationLanguage)
        languageSelection = identifier
        guard stage != .off, let api else { return }
        let sessionId = sessionId
        let closing = closeRuntimeSession()
        teardown()
        Task {
            await closing?.value
            await start(api: api, voice: voice, sessionId: sessionId)
        }
    }

    /// Closes the runtime's talk session, when this client opened one. Idempotent.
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
        stage = .off
        streamId = nil
        liveText = ""
        isMuted = false
        interruptSent = false
        modelPreparation = nil
        micLevel.value = 0
        resetHeard()
    }

    /// The session cannot go on: audio down, runtime session closed, `message` kept for the composer.
    func fail(_ message: String?) {
        guard stage != .off else { return }
        TalkDebugLog.write("session failed: \(message ?? "(no message)") stage=\(stage)")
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
        ranDryAt = nil
        highestTurn = nil
        interruptedTurn = nil
        queuedBehindTurn = nil
        answerQueued = false
        submitNoticeActive = false
        lastHandOver = nil
    }

    /// How much of the displayed answer the user has heard.
    var heardEnd: Int { spokenSegment == receivingSegment ? spokenEnd : 0 }

    nonisolated static func refusalText(code: String, message: String) -> String {
        switch code {
        case "unavailable": String(localized: "The voices are not available right now.")
        case "too_many_streams": String(localized: "Too many voice conversations are open. Close one and try again.")
        default: message.isEmpty ? String(localized: "Talk mode could not start.") : message
        }
    }
}
