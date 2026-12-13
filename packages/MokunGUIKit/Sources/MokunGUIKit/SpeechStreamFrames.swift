// SpeechStreamFrames.swift
// Decoder for the runtime's speech stream (`GET /api/speech/stream/<id>`,
// `application/x-mokun-speech`). The wire format is owned by the runtime
// (`packages/runtime/src/speech/speech-wire.ts`): each frame is
// `[u32 LE headerLen][UTF-8 JSON header][u32 LE payloadLen][payload]`.

import Foundation

/// One decoded frame of the speech stream.
public enum SpeechStreamFrame: Equatable, Sendable {
    /// PCM for a chunk (`s16le`, mono); the chunk's last frame has an empty payload and `endOfChunk`.
    case audio(SpeechAudioFrame)
    /// Text mode: words the client synthesizes itself.
    case chunk(SpeechTextChunk)
    /// The runtime stopped the turn; drop everything buffered.
    case interrupt(reason: String, seq: Int)
    /// The stream is over.
    case end(reason: String, seq: Int)
    /// A frame kind this client does not know; skipped, never fatal.
    case unknown(kind: String, seq: Int)
}

public struct SpeechAudioFrame: Equatable, Sendable {
    public let seq: Int
    public let chunkId: String
    public let sampleRate: Int
    public let textStart: Int
    public let textEnd: Int
    public let messageId: String?
    public let endOfChunk: Bool
    /// Little-endian 16-bit signed mono samples.
    public let pcm: Data
    /// Playback pace: the engine speaks at its own, the player stretches time (never pitch) by this.
    public let rate: Double
}

public struct SpeechTextChunk: Equatable, Sendable {
    public let seq: Int
    public let chunkId: String
    public let text: String
    public let lang: String
    public let engine: String
    public let textStart: Int
    public let textEnd: Int
    public let messageId: String?

    public init(
        seq: Int, chunkId: String, text: String, lang: String, engine: String, textStart: Int, textEnd: Int,
        messageId: String? = nil
    ) {
        self.seq = seq
        self.chunkId = chunkId
        self.text = text
        self.lang = lang
        self.engine = engine
        self.textStart = textStart
        self.textEnd = textEnd
        self.messageId = messageId
    }
}

/// Incremental decoder: feed bytes as they arrive, take the frames that are complete.
public struct SpeechStreamDecoder: Sendable {
    /// Largest header or payload a frame may announce; anything bigger is a broken stream.
    public static let maxSectionBytes = 16 * 1024 * 1024

    public enum DecodeError: Error, Equatable {
        case sectionTooLarge(Int)
        case malformedHeader
    }

    private var buffer = Data()

    public init() {}

    /// Appends `bytes` and returns every frame now complete, in order.
    public mutating func push(_ bytes: Data) throws -> [SpeechStreamFrame] {
        buffer.append(bytes)
        var frames: [SpeechStreamFrame] = []
        while let frame = try nextFrame() { frames.append(frame) }
        return frames
    }

    private mutating func nextFrame() throws -> SpeechStreamFrame? {
        guard let headerLength = try sectionLength(at: 0) else { return nil }
        let payloadLengthOffset = 4 + headerLength
        guard let payloadLength = try sectionLength(at: payloadLengthOffset) else { return nil }
        let total = payloadLengthOffset + 4 + payloadLength
        guard buffer.count >= total else { return nil }
        let start = buffer.startIndex
        let header = buffer.subdata(in: (start + 4)..<(start + payloadLengthOffset))
        let payload = buffer.subdata(in: (start + payloadLengthOffset + 4)..<(start + total))
        buffer.removeSubrange(start..<(start + total))
        return try Self.frame(header: header, payload: payload)
    }

    private func sectionLength(at offset: Int) throws -> Int? {
        guard buffer.count >= offset + 4 else { return nil }
        let base = buffer.startIndex + offset
        let value = buffer[base..<(base + 4)].enumerated().reduce(0) { sum, byte in
            sum | (Int(byte.element) << (8 * byte.offset))
        }
        guard value <= Self.maxSectionBytes else { throw DecodeError.sectionTooLarge(value) }
        return value
    }

    private static func frame(header: Data, payload: Data) throws -> SpeechStreamFrame {
        guard let object = try? JSONSerialization.jsonObject(with: header) as? [String: Any],
              let kind = object["kind"] as? String else { throw DecodeError.malformedHeader }
        let seq = object["seq"] as? Int ?? 0
        switch kind {
        case "audio":
            return .audio(SpeechAudioFrame(
                seq: seq,
                chunkId: object["chunkId"] as? String ?? "",
                sampleRate: object["sampleRate"] as? Int ?? 0,
                textStart: object["textStart"] as? Int ?? 0,
                textEnd: object["textEnd"] as? Int ?? 0,
                messageId: object["messageId"] as? String,
                endOfChunk: object["endOfChunk"] as? Bool ?? false,
                pcm: payload,
                rate: (object["rate"] as? Double).flatMap { $0 > 0 ? $0 : nil } ?? 1))
        case "chunk":
            return .chunk(SpeechTextChunk(
                seq: seq,
                chunkId: object["chunkId"] as? String ?? "",
                text: object["text"] as? String ?? "",
                lang: object["lang"] as? String ?? "",
                engine: object["engine"] as? String ?? "",
                textStart: object["textStart"] as? Int ?? 0,
                textEnd: object["textEnd"] as? Int ?? 0,
                messageId: object["messageId"] as? String))
        case "interrupt":
            return .interrupt(reason: object["reason"] as? String ?? "", seq: seq)
        case "end":
            return .end(reason: object["reason"] as? String ?? "", seq: seq)
        default:
            return .unknown(kind: kind, seq: seq)
        }
    }
}
