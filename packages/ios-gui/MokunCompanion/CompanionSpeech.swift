import MokunGUIKit
import Foundation
import UIKit

/// The model terms a person has to accept before the first read-aloud or talk session.
struct SpeechConsentRequest: Identifiable {
    let id = UUID()
    let terms: SpeechTerms
}

/// A voice download that waits for the person's yes.
struct SpeechDownloadPrompt: Identifiable {
    let id = UUID()
    let engine: SpeechEngine
    let bytes: Int64
}

/// The phone's own speech: the voice models downloaded from the Mac, the on-device synthesizer, the
/// player, and the terms consent that goes before the first use. Read-aloud is built on it
/// (`CompanionSpeech+ReadAloud`); talk mode builds on `makePipeline()` and the audio-session modes.
///
/// For talk mode: `try await acceptTermsIfNeeded(api:)`, then `SpeechAudioSession.activate(.talk)`,
/// open `talkStart(output: "text")`, feed `SpeechStreamReader.frames(for:pinnedTo:endless: true)` to
/// `makePipeline().run(frames:)` and report `onChunkPlayed` as `talkPlayback`.
@MainActor
final class CompanionSpeech: ObservableObject {
    /// Publishes on its own: a view that shows a download takes it from the environment, not through here.
    let models: SpeechModelStore
    let engine = SpeechLocalEngine()
    let player = SpeechLocalPlayer()

    /// What the Mac last reported (voices, the stored voice and speed, the terms).
    @Published private(set) var status: SpeechStatus?
    @Published var consentRequest: SpeechConsentRequest?
    @Published var downloadPrompt: SpeechDownloadPrompt?

    // Read-aloud state; see `CompanionSpeech+ReadAloud`.
    @Published var speakingId: String?
    @Published var failure: String?
    var readAloudTask: Task<Void, Never>?
    var readAloudStreamId: String?
    weak var readAloudApi: CompanionAPI?
    var readAloudSessionId: String?
    var readAloudPipeline: SpeechChunkPipeline?

    private var consentContinuation: CheckedContinuation<Bool, Never>?
    private var downloadContinuation: CheckedContinuation<Bool, Never>?

    init(models: SpeechModelStore = SpeechModelStore()) {
        self.models = models
        // Loaded engines hold hundreds of MB; they come back on the next chunk.
        // The object lives as long as the app, so the observer is never removed.
        NotificationCenter.default.addObserver(
            forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { if self?.speakingId == nil { self?.engine.unload() } }
        }
    }

    // MARK: - Status and preferences

    @discardableResult
    func refreshStatus(api: CompanionAPI) async -> SpeechStatus? {
        if let fresh = await api.speechStatus() { status = fresh }
        return status
    }

    /// The voice and speed to play with.
    var playbackSettings: SpeechPlaybackSettings { status?.playback ?? SpeechPlaybackSettings() }

    /// Saves the voice (`nil` = automatic) and speed on the Mac; the phone reads them per chunk.
    func setPreferences(voiceId: String?, speed: Double, api: CompanionAPI) async {
        guard await api.setSpeechPreferences(voiceId: voiceId, speed: speed) else { return }
        await refreshStatus(api: api)
    }

    // MARK: - Pipeline

    /// A pipeline over this phone's services; the caller owns it for one stream. Talk mode passes the
    /// player of its own audio graph.
    func makePipeline(api: CompanionAPI, player: SpeechLocalPlayer? = nil) -> SpeechChunkPipeline {
        SpeechChunkPipeline(SpeechChunkPipeline.Services(
            models: models, engine: engine, player: player ?? self.player,
            transport: { [weak api] in api?.speechModelTransport },
            settings: { [weak self] in self?.playbackSettings ?? SpeechPlaybackSettings() },
            confirmDownload: { [weak self] engine, bytes in await self?.askDownload(engine, bytes: bytes) ?? false }))
    }

    /// Loads Supertonic (the engine most text goes to) ahead of the first chunk, when it is installed.
    func warmUp() {
        guard let folder = models.folder(of: .supertonic) else { return }
        Task { try? await engine.prewarm(.supertonic, folder: folder) }
    }

    // MARK: - Consent

    /// True once the Mac has the model terms accepted; asks the person (a sheet) the first time. The Mac
    /// stores the acceptance in its own settings, so a phone paired with another Mac asks again.
    func acceptTermsIfNeeded(api: CompanionAPI) async -> Bool {
        guard let status = await refreshStatus(api: api) else { return false }
        if status.terms.accepted { return true }
        return await askConsent(status.terms, api: api)
    }

    /// Shows the terms and records the answer; a request that arrives while one is open answers the first with a no.
    func askConsent(_ terms: SpeechTerms, api: CompanionAPI) async -> Bool {
        consentContinuation?.resume(returning: false)
        let answer = await withCheckedContinuation { continuation in
            consentContinuation = continuation
            consentRequest = SpeechConsentRequest(terms: terms)
        }
        guard answer else { return false }
        let recorded = await api.speechAcceptTerms(version: terms.version)
        if recorded { await refreshStatus(api: api) }
        return recorded
    }

    func answerConsent(_ accepted: Bool) {
        consentRequest = nil
        consentContinuation?.resume(returning: accepted)
        consentContinuation = nil
    }

    // MARK: - Download confirmation

    private func askDownload(_ engine: SpeechEngine, bytes: Int64) async -> Bool {
        downloadContinuation?.resume(returning: false)
        return await withCheckedContinuation { continuation in
            downloadContinuation = continuation
            downloadPrompt = SpeechDownloadPrompt(engine: engine, bytes: bytes)
        }
    }

    func answerDownload(_ accepted: Bool) {
        downloadPrompt = nil
        downloadContinuation?.resume(returning: accepted)
        downloadContinuation = nil
    }

    /// Deletes every downloaded voice (Settings).
    func removeDownloadedVoices() {
        stopReadAloud()
        engine.unload()
        models.removeAll()
    }
}
