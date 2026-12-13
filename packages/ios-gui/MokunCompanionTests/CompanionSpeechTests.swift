import AVFoundation
import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// The voice mapping, the Mac's speech answers, the audio-session modes, the talk state and, when the
/// models are staged on this machine, real on-device synthesis.
final class CompanionSpeechTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(type, from: Data(json.utf8))
    }

    // MARK: - Voices

    private let voices = [
        SpeechVoice(id: "supertonic:F1", engine: "supertonic", sid: 0, name: "F1", gender: "female", languages: ["de", "en"]),
        SpeechVoice(id: "supertonic:M2", engine: "supertonic", sid: 6, name: "M2", gender: "male", languages: ["de", "en"]),
        SpeechVoice(id: "kokoro-zh:58", engine: "kokoro-zh", sid: 58, name: "zh-M1", gender: "male", languages: ["zh", "en"])
    ]

    func testTheChosenVoiceCountsOnlyForItsOwnEngine() {
        XCTAssertEqual(SpeechVoiceMap.sid(for: .supertonic, voiceId: "supertonic:M2", voices: voices), 6)
        XCTAssertEqual(SpeechVoiceMap.sid(for: .kokoroChinese, voiceId: "kokoro-zh:58", voices: voices), 58)
        XCTAssertEqual(SpeechVoiceMap.sid(for: .kokoroChinese, voiceId: "supertonic:M2", voices: voices), 3, "default Chinese voice")
        XCTAssertEqual(SpeechVoiceMap.sid(for: .supertonic, voiceId: nil, voices: voices), 0)
        XCTAssertEqual(SpeechVoiceMap.sid(for: .supertonic, voiceId: "gone:1", voices: voices), 0)
    }

    func testSupertonicGetsItsLanguageOrLetsTheModelInfer() {
        XCTAssertEqual(SpeechVoiceMap.supertonicLanguage("de"), "de")
        XCTAssertEqual(SpeechVoiceMap.supertonicLanguage("pt-BR"), "pt")
        XCTAssertEqual(SpeechVoiceMap.supertonicLanguage("zh"), "na", "Chinese is Kokoro's")
        XCTAssertEqual(SpeechVoiceMap.supertonicLanguage("na"), "na")
        XCTAssertEqual(SpeechVoiceMap.supertonicLanguage(""), "na")
    }

    func testThePaceStaysInTheMacsRange() {
        XCTAssertEqual(SpeechVoiceMap.pace(1.2), 1.2)
        XCTAssertEqual(SpeechVoiceMap.pace(0.1), 0.5)
        XCTAssertEqual(SpeechVoiceMap.pace(9), 2)
    }

    func testVoicesListMultilingualOnesFirstAndSpeedsKeepTheStoredOne() {
        let many = SpeechVoice(
            id: "a", engine: "supertonic", sid: 0, name: "F1", gender: "female", languages: ["de", "en", "fr", "es"])
        XCTAssertEqual(SpeechVoiceLabel.ordered(voices + [many]).first?.id, "a")
        XCTAssertEqual(SpeechVoiceLabel.speeds(current: 1.3), [0.8, 1, 1.2, 1.3, 1.5])
        XCTAssertEqual(SpeechVoiceLabel.speeds(current: 1), [0.8, 1, 1.2, 1.5])
    }

    // MARK: - The Mac's answers

    func testSpeechStatusDecodesVoicesTermsAndSettings() throws {
        let status = try decode(SpeechStatus.self, """
        {"success":true,"engines":{"supertonic":{"available":true},"kokoro-zh":{"available":false}},
         "recognition":{"available":false},
         "voices":[{"id":"supertonic:F1","engine":"supertonic","sid":0,"name":"F1","gender":"female","languages":["de","en"]}],
         "terms":{"version":1,"accepted":false,"locale":"de","title":"Bedingungen","text":"Kurz."},
         "settings":{"voiceId":null,"speed":1.2}}
        """)
        XCTAssertFalse(status.terms.accepted)
        XCTAssertEqual(status.playback, SpeechPlaybackSettings(voiceId: nil, speed: 1.2, voices: status.voices))
        XCTAssertEqual(status.voices.first?.sid, 0)
    }

    func testOpenAndCallResultsReadTheResultObject() {
        func data(_ json: String) -> Data { Data(json.utf8) }
        XCTAssertEqual(CompanionAPI.openResult(data(#"{"result":{"success":true,"streamId":"s1"}}"#)), .opened(streamId: "s1"))
        XCTAssertEqual(
            CompanionAPI.openResult(data(#"{"result":{"success":false,"code":"terms_required","error":"x"}}"#)),
            .refused(code: SpeechOpenResult.termsRequired, message: "x"))
        XCTAssertEqual(CompanionAPI.openResult(nil), .refused(code: "unavailable", message: ""))
        XCTAssertEqual(
            CompanionAPI.callResult(data(#"{"result":{"success":true,"queued":true}}"#)),
            TalkCallResult(success: true, code: nil, message: nil, queued: true))
        XCTAssertFalse(CompanionAPI.callResult(data(#"{"error":{"message":"no"}}"#)).success)
    }

    // MARK: - Audio session

    func testReadAloudPlaysAndTalkAlsoRecordsWithEchoCancelling() {
        XCTAssertEqual(SpeechAudioMode.readAloud.category, .playback)
        XCTAssertEqual(SpeechAudioMode.readAloud.mode, .spokenAudio)
        XCTAssertEqual(SpeechAudioMode.talk.category, .playAndRecord)
        XCTAssertEqual(SpeechAudioMode.talk.mode, .voiceChat)
        XCTAssertTrue(SpeechAudioMode.talk.options.contains(.defaultToSpeaker))
    }

    // MARK: - Talk state

    func testTalkStateDecodesPatchesAndClears() throws {
        var state = try decode(CompanionState.self, #"{"sessionId":"s1"}"#)
        XCTAssertNil(state.talk)
        state.apply(patch: try decode(CompanionState.self, """
        {"talk":{"active":true,"phase":"thinking","locale":"de-DE","output":"text","streamId":"t1","startedAt":1700000000000,
                 "lastUserText":"Wie spät ist es?","status":"Reading files","statusIcon":"read"}}
        """))
        XCTAssertEqual(state.talk?.phase, "thinking")
        XCTAssertEqual(state.talk?.beingPhase, .thinking)
        XCTAssertEqual(state.talk?.lastUserText, "Wie spät ist es?")
        XCTAssertEqual(state.talk?.statusIcon, "read")

        state.apply(patch: try decode(CompanionState.self, #"{"sessionId":"s1"}"#))
        XCTAssertNotNil(state.talk, "a patch without the key keeps talk mode")
        state.apply(patch: try decode(CompanionState.self, #"{"talk":null}"#))
        XCTAssertNil(state.talk, "an explicit null ends it")
    }

    func testAnUnknownTalkPhaseReadsAsListeningAndABrokenShapeDropsOnlyTheKey() throws {
        let odd = try decode(CompanionState.self, """
        {"generating":true,"talk":{"active":true,"phase":"dreaming","locale":"en","output":"audio","streamId":"t"}}
        """)
        XCTAssertEqual(odd.talk?.beingPhase, .listening)
        let broken = try decode(CompanionState.self, #"{"generating":true,"talk":{"phase":7}}"#)
        XCTAssertNil(broken.talk)
        XCTAssertEqual(broken.generating, true)
    }

    // MARK: - On-device synthesis (needs the staged models)

    /// `TEST_RUNNER_MOKUN_SPEECH_TEST_MODELS=<runtime>/models/speech xcodebuild test` runs these against
    /// the real engines; without it they are skipped.
    private func stagedFolder(_ engine: SpeechEngine) throws -> URL {
        guard let root = ProcessInfo.processInfo.environment["MOKUN_SPEECH_TEST_MODELS"] else {
            throw XCTSkip("MOKUN_SPEECH_TEST_MODELS is not set")
        }
        return URL(fileURLWithPath: root).appendingPathComponent(engine.rawValue, isDirectory: true)
    }

    func testSupertonicSpeaksAGermanSentenceOnDevice() async throws {
        let folder = try stagedFolder(.supertonic)
        let engine = SpeechLocalEngine()
        let started = Date()
        let pcm = try await engine.synthesize(
            SpeechSynthesisRequest(engine: .supertonic, text: "Das ist ein kurzer Test der Stimme.", language: "de", sid: 0),
            folder: folder, cancel: SpeechCancelFlag())
        let seconds = Double(pcm.samples.count) / Double(pcm.sampleRate)
        print("[speech-test] supertonic de: \(String(format: "%.2f", seconds)) s of audio at \(pcm.sampleRate) Hz in \(String(format: "%.2f", Date().timeIntervalSince(started))) s")
        XCTAssertEqual(pcm.sampleRate, 44_100)
        XCTAssertGreaterThan(seconds, 1.5)
        XCTAssertGreaterThan(pcm.samples.map(abs).max() ?? 0, 0.05, "audible, not silence")
    }

    func testKokoroSpeaksAChineseSentenceOnDevice() async throws {
        let folder = try stagedFolder(.kokoroChinese)
        let pcm = try await SpeechLocalEngine().synthesize(
            SpeechSynthesisRequest(engine: .kokoroChinese, text: "你好，这是一个简短的测试。", language: "zh", sid: 3),
            folder: folder, cancel: SpeechCancelFlag())
        XCTAssertEqual(pcm.sampleRate, 24_000)
        XCTAssertGreaterThan(Double(pcm.samples.count) / Double(pcm.sampleRate), 1)
    }

    func testACancelledSynthesisThrowsInsteadOfPlayingOn() async throws {
        let folder = try stagedFolder(.supertonic)
        let flag = SpeechCancelFlag()
        flag.cancel()
        do {
            _ = try await SpeechLocalEngine().synthesize(
                SpeechSynthesisRequest(engine: .supertonic, text: "Hallo.", language: "de", sid: 0), folder: folder, cancel: flag)
            XCTFail("a cancelled request must not produce audio")
        } catch {
            XCTAssertTrue(error is CancellationError)
        }
    }

    @MainActor
    func testTheStoredModelsInstallThroughTheStoreAndSynthesize() async throws {
        let source = try stagedFolder(.supertonic)
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("speech-e2e-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let mac = DirectoryTransport(folder: source)
        let store = SpeechModelStore(root: root)
        let folder = try await store.ensureReady(.supertonic, using: mac) { _, _ in true }
        XCTAssertEqual(store.folder(of: .supertonic), folder)
        let pcm = try await SpeechLocalEngine().synthesize(
            SpeechSynthesisRequest(engine: .supertonic, text: "Installiert und gesprochen.", language: "de", sid: 6),
            folder: folder, cancel: SpeechCancelFlag())
        XCTAssertGreaterThan(pcm.samples.count, 20_000)
    }

    // MARK: - Pipeline on the real engine and player

    private static func chunk(_ id: String, _ text: String) -> SpeechStreamFrame {
        .chunk(SpeechTextChunk(
            seq: 1, chunkId: id, text: text, lang: "de", engine: "supertonic", textStart: 0, textEnd: text.count, messageId: nil))
    }

    @MainActor
    private func installedStore() async throws -> SpeechModelStore {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("speech-pipe-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        let store = SpeechModelStore(root: root)
        _ = try await store.ensureReady(.supertonic, using: DirectoryTransport(folder: try stagedFolder(.supertonic))) { _, _ in true }
        return store
    }

    @MainActor
    func testTheTextChunksOfAStreamArePlayedInOrderAndReportedHeard() async throws {
        let store = try await installedStore()
        let player = SpeechLocalPlayer()
        try SpeechAudioSession.activate(.readAloud)
        try player.start()
        defer { player.teardown(); SpeechAudioSession.deactivate() }
        let pipeline = SpeechChunkPipeline(.init(
            models: store, engine: SpeechLocalEngine(), player: player, transport: { nil },
            settings: { SpeechPlaybackSettings(voiceId: "supertonic:F1", speed: 1.5, voices: []) },
            confirmDownload: { _, _ in false }))
        var heard: [String] = []
        pipeline.onChunkPlayed = { heard.append($0) }
        let (frames, feed) = AsyncThrowingStream<SpeechStreamFrame, Error>.makeStream()
        feed.yield(Self.chunk("r.1", "Das ist der erste Satz."))
        feed.yield(Self.chunk("r.2", "Und das ist der zweite."))
        feed.yield(.end(reason: "done", seq: 3))
        feed.finish()
        let started = Date()
        try await pipeline.run(frames: frames)
        print("[speech-test] pipeline: 2 chunks synthesized and played in \(String(format: "%.2f", Date().timeIntervalSince(started))) s")
        XCTAssertEqual(heard, ["r.1", "r.2"])
        XCTAssertFalse(player.isPlaying)
    }

    @MainActor
    func testAnInterruptDropsWhatWasQueuedAndNothingIsReportedHeard() async throws {
        let store = try await installedStore()
        let player = SpeechLocalPlayer()
        try SpeechAudioSession.activate(.readAloud)
        try player.start()
        defer { player.teardown(); SpeechAudioSession.deactivate() }
        let pipeline = SpeechChunkPipeline(.init(
            models: store, engine: SpeechLocalEngine(), player: player, transport: { nil },
            settings: { SpeechPlaybackSettings() }, confirmDownload: { _, _ in false }))
        var heard: [String] = []
        var dropped: [String] = []
        pipeline.onChunkPlayed = { heard.append($0) }
        pipeline.onChunkDropped = { dropped.append($0) }
        let (frames, feed) = AsyncThrowingStream<SpeechStreamFrame, Error>.makeStream()
        let run = Task { try await pipeline.run(frames: frames) }
        feed.yield(Self.chunk("t.1.1", "Ein langer Satz, der eine Weile dauert, bis er zu Ende gesprochen ist."))
        while !player.isPlaying { try await Task.sleep(for: .milliseconds(50)) }
        feed.yield(.interrupt(reason: "barge_in", seq: 2))
        feed.yield(.end(reason: "stopped", seq: 3))
        feed.finish()
        try await run.value
        XCTAssertEqual(heard, [])
        XCTAssertFalse(player.isPlaying)
    }
}

/// A "Mac" that serves one staged engine folder from disk.
private struct DirectoryTransport: SpeechModelTransport {
    let folder: URL

    func manifest() async throws -> SpeechModelManifest {
        SpeechModelManifest(engines: [SpeechModelEngineEntry(id: "supertonic", version: "staged", files: try Self.files(in: folder))])
    }

    private static func files(in folder: URL) throws -> [SpeechModelFile] {
        var files: [SpeechModelFile] = []
        let walker = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.isRegularFileKey])!
        for case let url as URL in walker where (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true {
            let name = String(url.path.dropFirst(folder.path.count + 1))
            guard name != ".speech-stage.json", name != "README.md" else { continue }
            let size = (try FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.int64Value ?? 0
            files.append(SpeechModelFile(name: name, size: size, sha256: try SpeechModelInstaller.sha256(of: url)))
        }
        return files
    }

    func download(
        _ file: SpeechModelFile, of engine: SpeechEngine, into destination: URL, resumingAt offset: Int64,
        progress: @Sendable (Int64) -> Void
    ) async throws {
        let data = try Data(contentsOf: folder.appendingPathComponent(file.name))
        try data.suffix(from: Int(offset)).write(to: destination)
        progress(file.size)
    }
}
