import Foundation

/// Pure decisions of talk mode's listening side: when an utterance is over, whether speech over the
/// answer is a barge-in, and which late audio still belongs to an answer the user cut off. No audio,
/// no network: each platform's `TalkModeController` feeds it facts and acts on the verdict.

public enum TalkTurnPolicy {
    /// Silence after a final recognizer result before the utterance is handed on.
    /// @provenance design — long enough to keep a breath inside a sentence, short enough to feel answered.
    public static let silenceAfterFinal: Duration = .milliseconds(700)

    /// Without a final result (the recognizer keeps its last words volatile) the utterance is
    /// handed on after this much stillness.
    /// @provenance design
    public static let stillnessWithoutFinal: Duration = .milliseconds(1_800)

    /// Latin-equivalent length of recognized text that counts as the user taking the floor
    /// while the answer is spoken; a backchannel ("mhm") stays below it.
    /// @provenance design
    public static let bargeInMinimumLength = 8

    /// Speech this long above the noise floor counts as the user talking (not a click or a cough).
    /// @provenance design
    public static let minimumSpeech: TimeInterval = 0.3

    /// Quiet this long after such speech ends the utterance, without waiting for the recognizer's final.
    /// @provenance design — a breath inside a sentence is shorter, a finished thought longer.
    public static let silenceEndsUtterance: TimeInterval = 0.6

    /// After this much quiet the speech seen before it was noise, not an utterance.
    /// @provenance design
    public static let staleQuiet: TimeInterval = 3

    /// How far above the noise floor the microphone level has to rise to count as voice (0…1 scale).
    /// @provenance design
    public static let voiceMargin: Float = 0.12

    /// The lowest level that can be voice, however quiet the room (0…1 scale).
    /// @provenance design
    public static let minimumVoiceLevel: Float = 0.15

    /// The noise floor never rises above this: a loud room must not hide the user's voice (0…1 scale).
    /// @provenance design
    public static let noiseFloorCap: Float = 0.35

    /// How fast the noise floor may rise per second (it drops at once to any quieter reading).
    /// @provenance design
    public static let noiseFloorRise: Float = 0.02

    /// How often the microphone level is looked at for the end of an utterance.
    /// @provenance design — the level itself is published at 20 Hz.
    public static let levelPollInterval: Duration = .milliseconds(50)

    /// Recognized text shorter than this (Latin-equivalent) is noise, not a turn, unless the answer
    /// before it was a question ("ja", "no"); a stray "you" from the room stays below it.
    /// @provenance design
    public static let noiseFloorLength = 4

    /// Audio a chunk collects before the first one of a burst starts playing: the engine's next
    /// frame is then already there, so the voice does not stutter on a tiny first buffer.
    /// @provenance design — a few frames of the engines' synthesis cadence.
    public static let startBuffer: TimeInterval = 0.15

    /// Whether queued audio may start playing: enough of it, or the chunk is complete.
    public static func shouldStartPlayback(bufferedSeconds: TimeInterval, chunkClosed: Bool) -> Bool {
        chunkClosed || bufferedSeconds >= startBuffer
    }

    /// Until when (system uptime) the microphone carries Mokun's own answer and must feed the
    /// recognizer nothing: without echo cancellation, while audio plays and for a short tail after it.
    public static func inputClosedUntil(echoCancelling: Bool, playing: Bool, now: TimeInterval) -> TimeInterval {
        guard !echoCancelling else { return 0 }
        return playing ? .infinity : now + echoTail
    }

    public enum Verdict: Equatable {
        /// Hand the text to the runtime as the user's turn.
        case submit
        /// A backchannel over the answer: forget it.
        case drop
    }

    public static func submitDelay(isFinal: Bool) -> Duration {
        isFinal ? silenceAfterFinal : stillnessWithoutFinal
    }

    /// Without echo cancellation, how long after playback ends the room still carries the answer
    /// (speaker decay plus output latency). @provenance design
    public static let echoTail: TimeInterval = 0.4

    /// While the answer is spoken, long recognized text is the user taking the floor. With echo
    /// cancellation (`fullDuplex`) the microphone carries no echo of the answer, so a final result
    /// of any length above the noise floor is one too: a partial one stays under the longer
    /// threshold because it can still be the answer's own tail.
    public static func isBargeIn(text: String, phase: String?, isFinal: Bool = false, fullDuplex: Bool = false) -> Bool {
        guard phase == "speaking" else { return false }
        if latinEquivalentLength(text) >= bargeInMinimumLength { return true }
        return isFinal && fullDuplex && !isNoise(text: text, afterQuestion: false)
    }

    /// No letter or digit at all, or too short to be a turn (unless it answers a question).
    public static func isNoise(text: String, afterQuestion: Bool) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let hasWord = trimmed.unicodeScalars.contains { $0.properties.isAlphabetic || $0.properties.numericType != nil }
        guard hasWord else { return true }
        return !afterQuestion && latinEquivalentLength(trimmed) < noiseFloorLength
    }

    /// Whether `text` ends in a question mark (Latin, fullwidth or Arabic): the next short reply is an answer.
    public static func endsWithQuestion(_ text: String?) -> Bool {
        guard let last = text?.trimmingCharacters(in: .whitespacesAndNewlines).last else { return false }
        return "?？؟".contains(last)
    }

    /// What to do with the utterance once it has been still long enough.
    /// `bargedIn`: the voice was already stopped for this utterance, so it is a turn whatever its length.
    public static func verdict(text: String, phase: String?, afterQuestion: Bool = false, bargedIn: Bool = false) -> Verdict {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if isNoise(text: trimmed, afterQuestion: afterQuestion) { return .drop }
        if !bargedIn && phase == "speaking" && latinEquivalentLength(trimmed) < bargeInMinimumLength { return .drop }
        return .submit
    }

    /// Characters weighed by script: a CJK character carries about three Latin ones, so the same
    /// floor means the same amount of speech in every language.
    public static func latinEquivalentLength(_ text: String) -> Int {
        text.unicodeScalars.reduce(0) { total, scalar in
            guard !scalar.properties.isWhitespace else { return total }
            return total + (isDenseScript(scalar) ? 3 : 1)
        }
    }

    private static func isDenseScript(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.value {
        case 0x3040...0x30FF, 0x3400...0x4DBF, 0x4E00...0x9FFF, 0xAC00...0xD7AF, 0xF900...0xFAFF: true
        default: false
        }
    }

    /// The turn a chunk or cue id belongs to: the number before its first dot (turns only rise in a session).
    public static func turn(ofChunkId chunkId: String) -> Int? {
        chunkId.split(separator: ".", maxSplits: 1).first.flatMap { Int($0) }
    }

    /// Whether audio of `chunkId` still belongs to an answer the user already cut off: its turn is at
    /// or below the interrupted one. An id without a turn is never stale.
    public static func isStale(chunkId: String, interruptedTurn: Int?) -> Bool {
        guard let interruptedTurn, let turn = turn(ofChunkId: chunkId) else { return false }
        return turn <= interruptedTurn
    }

    /// `<turn>.<segment>.<n>` -> `<turn>.<segment>`: chunks of one stretch of streamed text share their offsets.
    public static func segmentKey(chunkId: String) -> String {
        chunkId.split(separator: ".").prefix(2).joined(separator: ".")
    }
}

/// Ends an utterance from the microphone alone: voice for a moment, then quiet. Levels are the
/// normalized 0…1 readings of `AudioLevelMeter`; times are seconds on any monotonic clock.
public struct UtteranceEndDetector {
    private var noiseFloor: Float?
    private var lastTime: TimeInterval?
    private var speechSeconds: TimeInterval = 0
    private var quietSeconds: TimeInterval = 0

    public init() {}

    /// Speech happened and the quiet after it has lasted long enough.
    public var isUtteranceOver: Bool {
        speechSeconds >= TalkTurnPolicy.minimumSpeech && quietSeconds >= TalkTurnPolicy.silenceEndsUtterance
    }

    public mutating func ingest(level: Float, at time: TimeInterval) {
        // A gap in the readings (the app was busy) must not count as speech or silence.
        let elapsed = lastTime.map { min(max(0, time - $0), 0.25) } ?? 0
        lastTime = time
        let previous = noiseFloor ?? min(level, TalkTurnPolicy.noiseFloorCap)
        let floor = min(level, previous + TalkTurnPolicy.noiseFloorRise * Float(elapsed), TalkTurnPolicy.noiseFloorCap)
        noiseFloor = floor
        if level > max(floor + TalkTurnPolicy.voiceMargin, TalkTurnPolicy.minimumVoiceLevel) {
            speechSeconds += elapsed
            quietSeconds = 0
        } else {
            quietSeconds += elapsed
            if quietSeconds >= TalkTurnPolicy.staleQuiet { speechSeconds = 0 }
        }
    }

    /// The utterance was handed on (or the microphone changed hands): start over, keep the noise floor.
    public mutating func reset() {
        speechSeconds = 0
        quietSeconds = 0
        lastTime = nil
    }
}
