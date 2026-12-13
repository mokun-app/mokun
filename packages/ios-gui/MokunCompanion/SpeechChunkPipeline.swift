import MokunGUIKit
import Foundation

/// Text chunks in, sound out: takes the `chunk` frames of a speech stream, makes sure the engine's
/// model is on the phone, synthesizes each chunk off the main actor while the one before it plays, and
/// queues the audio on the player. Read-aloud and talk mode share it; one pipeline runs at a time.
@MainActor
final class SpeechChunkPipeline {
    /// What a run needs from the app.
    struct Services {
        let models: SpeechModelStore
        let engine: SpeechLocalEngine
        let player: SpeechLocalPlayer
        /// How to reach the Mac for model files; nil while it is not connected (an installed engine still works).
        let transport: () -> (any SpeechModelTransport)?
        /// The voice and speed of the Mac's settings, read per chunk.
        let settings: () -> SpeechPlaybackSettings
        let confirmDownload: SpeechModelStore.Confirm
    }

    /// Something went wrong with one chunk; the run goes on with the next.
    enum Issue: Equatable {
        case models(String)
        case synthesis(String)
    }

    /// A chunk was heard to its end (`talkPlayback` for talk mode).
    var onChunkPlayed: ((String) -> Void)?
    /// A chunk was dropped without being heard: interrupted, failed to synthesize, or lost to a route change.
    var onChunkDropped: ((String) -> Void)?
    var onIssue: ((Issue) -> Void)?

    /// How much audio may wait on the player before the next chunk is synthesized: enough that the next
    /// one is ready in time, little enough that a long message does not sit in memory as sound.
    /// @provenance design
    static let lookAheadSeconds: TimeInterval = 6

    private struct Job {
        let chunk: SpeechTextChunk
        let epoch: Int
    }

    private var services: Services
    private var jobs: [Job] = []
    /// Bumped by every interrupt: work begun under an older epoch is dropped when it comes back.
    private var epoch = 0
    private var finishing = false
    private var folders: [SpeechEngine: URL] = [:]
    private var cancelFlag: SpeechCancelFlag?
    private var wake: AsyncStream<Void>.Continuation?
    private var reportedIssue = false

    init(_ services: Services) { self.services = services }

    /// Plays the chunks of `frames` until the stream ends and everything queued was heard. Throws the
    /// stream's error, or `SpeechModelStore.Failure.declined` when the person refused a voice download.
    func run(frames: AsyncThrowingStream<SpeechStreamFrame, Error>) async throws {
        bind(services.player)
        let (signal, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
        wake = continuation
        defer {
            wake = nil
            continuation.finish()
            services.player.onChunkPlayed = nil
            services.player.onChunkDropped = nil
        }
        let reader = Task { try await self.read(frames) }
        let worker = Task { try await self.work(signal) }
        try await withTaskCancellationHandler {
            do {
                // The reader's end always wakes the worker, so it finishes once the queue is drained.
                try await worker.value
                try await reader.value
            } catch {
                reader.cancel()
                worker.cancel()
                throw error
            }
        } onCancel: {
            reader.cancel()
            worker.cancel()
        }
        await services.player.waitUntilSilent()
    }

    /// The audio route changed under a talk session and its graph was built again: the rest of the
    /// stream plays on the new player (the caller reported what the old one still had queued).
    func replacePlayer(_ player: SpeechLocalPlayer) {
        let old = services.player
        old.onChunkPlayed = nil
        old.onChunkDropped = nil
        services = Services(
            models: services.models, engine: services.engine, player: player, transport: services.transport,
            settings: services.settings, confirmDownload: services.confirmDownload)
        bind(player)
    }

    /// Makes sure the model of `engine` is on the phone and loaded, so the first answer does not wait for it.
    func prepare(engine: SpeechEngine) async throws {
        _ = try await readyFolder(for: engine)
    }

    private func bind(_ player: SpeechLocalPlayer) {
        player.onChunkPlayed = { [weak self] in self?.onChunkPlayed?($0) }
        player.onChunkDropped = { [weak self] in self?.onChunkDropped?($0) }
    }

    /// Drops everything: queued chunks, the synthesis in flight and the audio that plays.
    func interrupt() {
        epoch += 1
        for job in jobs { onChunkDropped?(job.chunk.chunkId) }
        jobs.removeAll()
        cancelFlag?.cancel()
        services.player.stop()
    }

    // MARK: - Reading and working

    private func read(_ frames: AsyncThrowingStream<SpeechStreamFrame, Error>) async throws {
        defer {
            finishing = true
            wake?.yield()
        }
        for try await frame in frames {
            switch frame {
            case .chunk(let chunk):
                jobs.append(Job(chunk: chunk, epoch: epoch))
                wake?.yield()
            case .interrupt:
                interrupt()
            case .end:
                return
            case .audio, .unknown:
                continue
            }
        }
    }

    private func work(_ signal: AsyncStream<Void>) async throws {
        var iterator = signal.makeAsyncIterator()
        while true {
            try Task.checkCancellation()
            if !jobs.isEmpty {
                let job = jobs.removeFirst()
                try await speak(job)
            } else if finishing {
                return
            } else {
                _ = await iterator.next()
            }
        }
    }

    private func speak(_ job: Job) async throws {
        let chunk = job.chunk
        guard let engine = SpeechEngine(rawValue: chunk.engine) else {
            return drop(chunk, issue: .synthesis("unknown engine \(chunk.engine)"))
        }
        let folder: URL
        do {
            folder = try await readyFolder(for: engine)
        } catch SpeechModelStore.Failure.declined {
            throw SpeechModelStore.Failure.declined
        } catch {
            return drop(chunk, issue: .models(error.localizedDescription))
        }
        while services.player.queuedSeconds > Self.lookAheadSeconds, job.epoch == epoch {
            try await Task.sleep(for: .milliseconds(100))
        }
        guard job.epoch == epoch else { return dropSilently(chunk) }
        let settings = services.settings()
        let request = SpeechSynthesisRequest(
            engine: engine, text: chunk.text, language: SpeechVoiceMap.supertonicLanguage(chunk.lang),
            sid: SpeechVoiceMap.sid(for: engine, voiceId: settings.voiceId, voices: settings.voices))
        let flag = SpeechCancelFlag()
        cancelFlag = flag
        defer { if cancelFlag === flag { cancelFlag = nil } }
        do {
            let pcm = try await withTaskCancellationHandler {
                try await services.engine.synthesize(request, folder: folder, cancel: flag)
            } onCancel: { flag.cancel() }
            guard job.epoch == epoch else { return dropSilently(chunk) }
            services.player.enqueue(chunkId: chunk.chunkId, pcm: pcm, speed: settings.speed)
        } catch is CancellationError {
            try Task.checkCancellation()
            dropSilently(chunk)
        } catch {
            drop(chunk, issue: .synthesis(error.localizedDescription))
        }
    }

    /// The engine's folder: from the first chunk on it is cached for the run, and the engine is loaded
    /// right after a download so the first sentence does not wait for it.
    private func readyFolder(for engine: SpeechEngine) async throws -> URL {
        if let cached = folders[engine] { return cached }
        let transport = services.transport() ?? UnreachableSpeechTransport()
        let folder = try await services.models.ensureReady(engine, using: transport, confirm: services.confirmDownload)
        try await services.engine.prewarm(engine, folder: folder)
        folders[engine] = folder
        return folder
    }

    private func dropSilently(_ chunk: SpeechTextChunk) { onChunkDropped?(chunk.chunkId) }

    private func drop(_ chunk: SpeechTextChunk, issue: Issue) {
        dropSilently(chunk)
        if !reportedIssue {
            reportedIssue = true
            onIssue?(issue)
        }
    }
}

/// Stands in while no Mac is connected: an engine that is installed still speaks.
struct UnreachableSpeechTransport: SpeechModelTransport {
    func manifest() async throws -> SpeechModelManifest { throw URLError(.notConnectedToInternet) }

    func download(
        _ file: SpeechModelFile, of engine: SpeechEngine, into destination: URL, resumingAt offset: Int64,
        progress: @Sendable (Int64) -> Void
    ) async throws {
        throw URLError(.notConnectedToInternet)
    }
}
