import Foundation
import Testing
@testable import MokunGUIKit

@Suite struct SpeechStreamFramesTests {
    private func frame(_ header: [String: Any], payload: Data = Data()) throws -> Data {
        let json = try JSONSerialization.data(withJSONObject: header)
        var out = Data()
        out.append(contentsOf: withUnsafeBytes(of: UInt32(json.count).littleEndian, Array.init))
        out.append(json)
        out.append(contentsOf: withUnsafeBytes(of: UInt32(payload.count).littleEndian, Array.init))
        out.append(payload)
        return out
    }

    @Test func decodesFramesSplitAtAnyByte() throws {
        let pcm = Data([0x01, 0x00, 0xFF, 0x7F])
        var bytes = try frame([
            "kind": "audio", "seq": 0, "chunkId": "1.0.0", "sampleRate": 44100,
            "format": "s16le", "channels": 1, "textStart": 0, "textEnd": 12, "rate": 1.5
        ], payload: pcm)
        bytes.append(try frame(["kind": "audio", "seq": 1, "chunkId": "1.0.0", "sampleRate": 44100,
                                "textStart": 0, "textEnd": 12, "endOfChunk": true]))
        bytes.append(try frame(["kind": "end", "seq": 2, "reason": "done"]))

        var decoder = SpeechStreamDecoder()
        var frames: [SpeechStreamFrame] = []
        for byte in bytes { frames += try decoder.push(Data([byte])) }

        #expect(frames.count == 3)
        guard case .audio(let first) = frames[0], case .audio(let last) = frames[1] else {
            Issue.record("expected two audio frames"); return
        }
        #expect(first.pcm == pcm && first.chunkId == "1.0.0" && first.sampleRate == 44100)
        #expect(!first.endOfChunk && last.endOfChunk && last.pcm.isEmpty)
        // The pace rides the frame; a frame without one plays at the engine's own pace.
        #expect(first.rate == 1.5 && last.rate == 1)
        #expect(frames[2] == .end(reason: "done", seq: 2))
    }

    @Test func decodesTextChunksAndSkipsUnknownKinds() throws {
        var bytes = try frame(["kind": "chunk", "seq": 0, "chunkId": "2.0.0", "text": "Guten Morgen.",
                               "lang": "de", "engine": "supertonic", "textStart": 0, "textEnd": 13])
        bytes.append(try frame(["kind": "later-kind", "seq": 1]))
        bytes.append(try frame(["kind": "interrupt", "seq": 2, "reason": "barge_in"]))

        var decoder = SpeechStreamDecoder()
        let frames = try decoder.push(bytes)

        guard case .chunk(let chunk) = frames[0] else { Issue.record("expected a chunk"); return }
        #expect(chunk.text == "Guten Morgen." && chunk.lang == "de")
        #expect(frames[1] == .unknown(kind: "later-kind", seq: 1))
        #expect(frames[2] == .interrupt(reason: "barge_in", seq: 2))
    }

    @Test func refusesAnAbsurdSectionLength() {
        var decoder = SpeechStreamDecoder()
        let bytes = Data(withUnsafeBytes(of: UInt32.max.littleEndian, Array.init))
        #expect(throws: SpeechStreamDecoder.DecodeError.self) { try decoder.push(bytes) }
    }
}
