import MokunGUIKit
import Foundation

/// Talk mode's stream from the Mac: chunks in (spoken by the pipeline), the heard-so-far mark and the
/// playback reports out.
extension TalkModeController {
    func readStream(streamId: String, api: CompanionAPI) {
        guard let request = api.speechStreamRequest(streamId: streamId), let pipeline else {
            return fail(String(localized: "The voice connection could not be opened."))
        }
        let frames = observed(TalkStreamRecovery.frames(for: request, pinnedTo: api.pinnedFingerprint))
        streamTask = Task { [weak self] in
            do {
                try await pipeline.run(frames: frames)
            } catch SpeechModelStore.Failure.declined {
                self?.fail(nil)
            } catch {
                if !Task.isCancelled { self?.fail(String(localized: "The voice connection was lost.")) }
            }
        }
    }

    /// The frames on their way to the pipeline, seen by the controller first: it keeps the heard-so-far
    /// bookkeeping and holds back late chunks of an answer the person already cut off.
    private func observed(_ raw: AsyncThrowingStream<SpeechStreamFrame, Error>) -> AsyncThrowingStream<SpeechStreamFrame, Error> {
        AsyncThrowingStream { continuation in
            let reading = Task { @MainActor [weak self] in
                do {
                    for try await frame in raw {
                        let forward = self?.received(frame) ?? false
                        if forward { continuation.yield(frame) }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in reading.cancel() }
        }
    }

    /// Whether the frame goes on to the pipeline.
    func received(_ frame: SpeechStreamFrame) -> Bool {
        switch frame {
        case .chunk(let chunk):
            // The person cut this answer off; its late chunks must neither play nor count as heard.
            guard !TalkTurnPolicy.isStale(chunkId: chunk.chunkId, interruptedTurn: interruptedTurn) else { return false }
            noteTurn(of: chunk.chunkId)
            if chunk.textEnd <= chunk.textStart {
                cueChunks.insert(chunk.chunkId)
            } else {
                let key = TalkTurnPolicy.segmentKey(chunkId: chunk.chunkId)
                if key != receivingSegment {
                    receivingSegment = key
                    chunkBoundaries = []
                }
                if chunkEnds[chunk.chunkId] == nil { chunkBoundaries.append(chunk.textEnd) }
                chunkEnds[chunk.chunkId] = chunk.textEnd
            }
            inFlightChunks.insert(chunk.chunkId)
        case .interrupt:
            inFlightChunks.removeAll()
            cueChunks.removeAll()
            chunkEnds.removeAll()
            chunkBoundaries = []
        case .end(let reason, _):
            fail(TalkStreamRecovery.endNotice(reason: reason))
        case .audio, .unknown:
            break
        }
        return true
    }

    /// Tracks the newest turn heard from; a chunk of a later turn than the one the person's text waits behind means it is being answered.
    private func noteTurn(of chunkId: String) {
        guard let turn = TalkTurnPolicy.turn(ofChunkId: chunkId) else { return }
        highestTurn = max(highestTurn ?? turn, turn)
        if answerQueued, turn > (queuedBehindTurn ?? Int.min) { answerQueued = false }
    }

    func chunkPlayed(_ chunkId: String) {
        inFlightChunks.remove(chunkId)
        if cueChunks.remove(chunkId) == nil {
            spokenSegment = TalkTurnPolicy.segmentKey(chunkId: chunkId)
            spokenEnd = chunkEnds.removeValue(forKey: chunkId) ?? spokenEnd
        }
        guard let api else { return }
        let sessionId = sessionId
        Task { await api.talkPlayback(chunkId: chunkId, sessionId: sessionId) }
    }

    /// The chunk could not be played (interrupted, failed to synthesize, the route moved): nothing was heard, nothing is reported.
    func chunkDropped(_ chunkId: String) {
        inFlightChunks.remove(chunkId)
        cueChunks.remove(chunkId)
        chunkEnds.removeValue(forKey: chunkId)
    }

    /// A chunk that could not be prepared or synthesized: the run goes on with the next one, the person is told once.
    func report(_ issue: SpeechChunkPipeline.Issue) {
        switch issue {
        case .models(let message): notice = message
        case .synthesis: notice = String(localized: "The voice could not speak this message.")
        }
    }
}
