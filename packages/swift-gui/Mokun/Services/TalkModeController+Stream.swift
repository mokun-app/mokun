// Services/TalkModeController+Stream.swift
// Talk mode's runtime stream: the audio frames in, the heard-so-far mark and the playback
// reports out, and the reconnect inside the runtime's grace window.

import MokunGUIKit
import Foundation

extension TalkModeController {
    func readStream(streamId: String, api: MokunAPIService) {
        guard let request = try? api.speechStreamRequest(streamId: streamId) else {
            return fail(String(localized: "The voice connection could not be opened."))
        }
        streamTask = Task { [weak self] in await self?.runStream(request: request) }
    }

    /// Reads the stream; when the connection drops it connects again for as long as the runtime
    /// keeps the session (`TalkStreamRecovery`), and only then gives the session up.
    private func runStream(request: URLRequest) async {
        var lostAt: ContinuousClock.Instant?
        var attempt = 0
        while !Task.isCancelled {
            let connectedAt = ContinuousClock.now
            do {
                for try await frame in SpeechStreamReader.frames(for: request, endless: true) {
                    guard !Task.isCancelled else { return }
                    if case .end(let reason, _) = frame {
                        TalkDebugLog.write("stream end frame: \(reason)")
                        return runtimeEnded(reason: reason)
                    }
                    received(frame)
                }
                TalkDebugLog.write("stream body ended without end frame")
            } catch {
                guard !Task.isCancelled else { return }
                TalkDebugLog.write("stream error: \(error)")
                guard TalkStreamRecovery.isRetryable(error) else { return connectionLost() }
            }
            // A connection that held longer than the grace window starts a new count.
            if ContinuousClock.now - connectedAt > TalkStreamRecovery.graceWindow { lostAt = nil; attempt = 0 }
            let began = lostAt ?? .now
            lostAt = began
            guard let pause = TalkStreamRecovery.delay(beforeAttempt: attempt, elapsed: .now - began) else {
                return connectionLost()
            }
            attempt += 1
            try? await Task.sleep(for: pause)
        }
    }

    private func connectionLost() {
        fail(String(localized: "The voice connection was lost."))
    }

    func received(_ frame: SpeechStreamFrame) {
        switch frame {
        case .audio(let audio):
            // The user cut this answer off; its late frames must neither play nor count as heard.
            guard !TalkTurnPolicy.isStale(chunkId: audio.chunkId, interruptedTurn: interruptedTurn) else { return }
            noteTurn(of: audio.chunkId)
            let isCue = audio.textEnd <= audio.textStart
            if isCue {
                cueChunks.insert(audio.chunkId)
            } else {
                let key = TalkTurnPolicy.segmentKey(chunkId: audio.chunkId)
                if key != receivingSegment {
                    receivingSegment = key
                    chunkBoundaries = []
                }
                if chunkEnds[audio.chunkId] == nil { chunkBoundaries.append(audio.textEnd) }
                chunkEnds[audio.chunkId] = audio.textEnd
            }
            if inFlightChunks.insert(audio.chunkId).inserted {
                if let ranDryAt {
                    TalkDebugLog.write("chunk \(audio.chunkId) arrived \(Self.since(ranDryAt)) after the voice ran dry")
                    self.ranDryAt = nil
                }
                TalkDebugLog.write("chunk \(audio.chunkId) first frame \(audio.pcm.count) bytes, cue=\(isCue)")
            }
            player?.enqueue(audio)
        case .interrupt:
            player?.stop()
            inFlightChunks.removeAll()
            cueChunks.removeAll()
            chunkEnds.removeAll()
            chunkBoundaries = []
        case .end, .chunk, .unknown:
            break
        }
    }

    /// Tracks the newest turn heard from; audio of a later turn than the one the user's text waits behind means it is being answered.
    private func noteTurn(of chunkId: String) {
        guard let turn = TalkTurnPolicy.turn(ofChunkId: chunkId) else { return }
        highestTurn = max(highestTurn ?? turn, turn)
        if answerQueued, turn > (queuedBehindTurn ?? Int.min) { answerQueued = false }
    }

    /// The runtime ended the session (its end of the stream), not the user.
    private func runtimeEnded(reason: String) {
        fail(TalkStreamRecovery.endNotice(reason: reason))
    }

    func chunkPlayed(_ chunkId: String) {
        inFlightChunks.remove(chunkId)
        if inFlightChunks.isEmpty { ranDryAt = .now }
        TalkDebugLog.write("chunk \(chunkId) played")
        if cueChunks.remove(chunkId) == nil {
            spokenSegment = TalkTurnPolicy.segmentKey(chunkId: chunkId)
            spokenEnd = chunkEnds.removeValue(forKey: chunkId) ?? spokenEnd
        }
        guard let api else { return }
        let sessionId = sessionId
        Task { await api.talkPlayback(chunkId: chunkId, sessionId: sessionId) }
    }

    /// The player could not play the chunk (engine down): nothing was heard, nothing is reported.
    func chunkDropped(_ chunkId: String) {
        inFlightChunks.remove(chunkId)
        cueChunks.remove(chunkId)
        chunkEnds.removeValue(forKey: chunkId)
    }
}
