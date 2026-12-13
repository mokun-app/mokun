// Services/SpeechPlayer.swift
// Plays the runtime's speech stream: s16le PCM per chunk through one AVAudioEngine.
// Talk mode captures on the same engine (voice processing needs the played signal as its
// echo reference), so the engine is shared with `VoiceService`'s talk capture.

import AVFoundation
import AudioToolbox
import MokunGUIKit
import CoreAudio
import Foundation

/// The audio level the being reads at draw rate; written from audio threads, read by the canvas.
final class SpeechLevelBox: @unchecked Sendable {
    nonisolated(unsafe) var value: Float = 0
}

/// Chunk bookkeeping apart from the audio graph: a chunk is played when its last buffer finished
/// and the runtime sent its closing frame.
struct SpeechChunkLedger {
    private struct Entry { var scheduled = 0; var finished = 0; var closed = false }
    private var entries: [String: Entry] = [:]

    mutating func scheduled(_ chunkId: String) { entries[chunkId, default: Entry()].scheduled += 1 }

    /// The closing frame of the chunk arrived; true when every buffer had already played.
    mutating func closed(_ chunkId: String) -> Bool {
        entries[chunkId, default: Entry()].closed = true
        return completeIfPlayed(chunkId)
    }

    /// One buffer of the chunk finished playing; true when that completes the chunk.
    mutating func finished(_ chunkId: String) -> Bool {
        entries[chunkId, default: Entry()].finished += 1
        return completeIfPlayed(chunkId)
    }

    mutating func reset() { entries.removeAll() }

    /// Forgets a chunk that never played (its audio was dropped): it must not complete.
    mutating func discard(_ chunkId: String) { entries[chunkId] = nil }

    private mutating func completeIfPlayed(_ chunkId: String) -> Bool {
        guard let entry = entries[chunkId], entry.closed, entry.finished >= entry.scheduled else { return false }
        entries[chunkId] = nil
        return true
    }
}

/// The soft tick that says "I heard you": a short sine with a quick decay, synthesized here so
/// there is no audio asset to license.
enum TalkEarcon {
    /// @provenance design — long enough to be heard as a tick, short enough not to talk over anything.
    static let duration: TimeInterval = 0.16
    /// @provenance design — well below speech level.
    static let peak: Float = 0.16

    static func samples(sampleRate: Double) -> [Float] {
        let count = Int(duration * sampleRate)
        let attack = 0.008
        let tail = 0.012
        return (0..<count).map { index in
            let time = Double(index) / sampleRate
            let tone = sin(2 * .pi * 880 * time) + 0.3 * sin(2 * .pi * 1_320 * time)
            let rise = min(1, time / attack)
            let fall = min(1, (duration - time) / tail)
            return Float(tone * exp(-time / 0.04) * rise * fall) * peak / 1.3
        }
    }
}

@MainActor
final class SpeechPlayer {
    /// Fixed play format: the mixer adapts it to the device, chunks of any engine rate convert to it.
    nonisolated static let playbackSampleRate: Double = 48_000

    let engine = AVAudioEngine()
    /// Smoothed RMS of what plays, 0...1 (the being's mouth).
    let level = SpeechLevelBox()
    /// A chunk played to its end (every buffer rendered) — the runtime's `talkPlayback`.
    var onChunkPlayed: ((String) -> Void)?
    /// A chunk's audio could not be played (the engine was not running): it was not heard, so it is not reported as played.
    var onChunkDropped: ((String) -> Void)?
    /// Playback went from silent to audible or back.
    var onPlayingChange: ((Bool) -> Void)?

    private let node = AVAudioPlayerNode()
    /// The listener's pace: the runtime's audio comes at the engine's own pace and is stretched here,
    /// pitch unchanged (`rate` on each frame).
    private let pace = AVAudioUnitTimePitch()
    private let format = AVAudioFormat(
        commonFormat: .pcmFormatFloat32, sampleRate: SpeechPlayer.playbackSampleRate, channels: 1, interleaved: false
    )!
    private var converters: [Int: AVAudioConverter] = [:]
    private var ledger = SpeechChunkLedger()
    /// Completions of buffers scheduled before a `stop()` are stale.
    private var generation = 0
    private var outstanding = 0
    private var isPrepared = false
    /// Audio of the chunk that has not started yet, held until `TalkTurnPolicy.shouldStartPlayback`.
    private var pending: [(chunkId: String, buffer: AVAudioPCMBuffer)] = []
    private var pendingSeconds: TimeInterval = 0
    private var pendingFlush: Task<Void, Never>?
    /// Chunks whose converter state was reset: a chunk's tail must not leak into the next one.
    private var openedChunks = Set<String>()
    /// Chunks that lost at least one frame; their closing frame reports a drop, not a played chunk.
    private var droppedChunks = Set<String>()

    private(set) var isPlaying = false {
        didSet { if isPlaying != oldValue { onPlayingChange?(isPlaying) } }
    }

    /// Wires the graph; call before anything starts the engine (and before voice processing is enabled).
    func prepare() {
        guard !isPrepared else { return }
        isPrepared = true
        engine.attach(node)
        engine.attach(pace)
        engine.connect(node, to: pace, format: format)
        engine.connect(pace, to: engine.mainMixerNode, format: format)
        let box = level
        /// Touched only by the tap's render thread.
        final class MeterBox: @unchecked Sendable { var meter = DictationLevelMeter() }
        let meterBox = MeterBox()
        node.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in
            guard let samples = buffer.floatChannelData?[0] else { return }
            let rms = DictationLevelMeter.rms(UnsafeBufferPointer(start: samples, count: Int(buffer.frameLength)))
            if let next = meterBox.meter.ingest(rms: rms, at: ProcessInfo.processInfo.systemUptime) { box.value = next }
        }
    }

    /// Routes the engine's output to a CoreAudio device (by UID); a nil device keeps the system default.
    func selectOutputDevice(_ device: VoiceService.SpeechOutputDevice?) {
        guard let device, let deviceID = VoiceService.audioDeviceID(forUID: device.id),
              let unit = engine.outputNode.audioUnit else { return }
        var id = deviceID
        let status = AudioUnitSetProperty(
            unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0,
            &id, UInt32(MemoryLayout<AudioDeviceID>.size)
        )
        if status != noErr { NSLog("[speech] could not route playback to %@ (error %d)", device.name, Int(status)) }
    }

    func start() throws {
        prepare()
        if !engine.isRunning {
            engine.prepare()
            try engine.start()
        }
    }

    /// Longest a held first buffer waits for its chunk to complete or fill up.
    /// @provenance design — a chunk's frames arrive within one synthesis step.
    private static let pendingLimit: Duration = .milliseconds(400)

    /// Queues one audio frame; the chunk's closing frame (`endOfChunk`) carries no samples. Audio
    /// that arrives while the node is silent is held until a short head start is queued; while it
    /// plays, every frame goes straight behind the one before, so chunks follow without a gap.
    func enqueue(_ frame: SpeechAudioFrame) {
        let chunkId = frame.chunkId
        if !engine.isRunning { droppedChunks.insert(chunkId) }
        if !frame.pcm.isEmpty {
            applyPace(frame.rate)
            guard engine.isRunning, let buffer = makeBuffer(frame) else {
                droppedChunks.insert(chunkId)
                if frame.endOfChunk { closeDropped(chunkId) }
                return
            }
            if outstanding > 0 {
                schedule(buffer, chunkId: chunkId)
            } else {
                pending.append((chunkId, buffer))
                pendingSeconds += Double(buffer.frameLength) / buffer.format.sampleRate
                armPendingFlush()
                if TalkTurnPolicy.shouldStartPlayback(bufferedSeconds: pendingSeconds, chunkClosed: frame.endOfChunk) {
                    flushPending()
                }
            }
        }
        if frame.endOfChunk {
            flushPending()
            openedChunks.remove(chunkId)
            if droppedChunks.contains(chunkId) {
                closeDropped(chunkId)
            } else {
                if engine.isRunning, let tail = drainedResampler(rate: frame.sampleRate) { schedule(tail, chunkId: chunkId) }
                if ledger.closed(chunkId) { onChunkPlayed?(chunkId) }
            }
        }
    }

    /// The pace range the runtime stores (`speechSetPreferences`). @provenance contract
    private static let paceRange: ClosedRange<Double> = 0.5...2

    private func applyPace(_ rate: Double) {
        let next = Float(min(max(rate, Self.paceRange.lowerBound), Self.paceRange.upperBound))
        if pace.rate != next { pace.rate = next }
    }

    private func closeDropped(_ chunkId: String) {
        droppedChunks.remove(chunkId)
        ledger.discard(chunkId)
        onChunkDropped?(chunkId)
    }

    private func armPendingFlush() {
        guard pendingFlush == nil else { return }
        pendingFlush = Task { [weak self] in
            try? await Task.sleep(for: Self.pendingLimit)
            guard !Task.isCancelled else { return }
            self?.flushPending()
        }
    }

    private func flushPending() {
        pendingFlush?.cancel()
        pendingFlush = nil
        let held = pending
        pending.removeAll()
        pendingSeconds = 0
        for entry in held { schedule(entry.buffer, chunkId: entry.chunkId) }
    }

    private func schedule(_ buffer: AVAudioPCMBuffer, chunkId: String) {
        ledger.scheduled(chunkId)
        outstanding += 1
        isPlaying = true
        let token = generation
        node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { @MainActor in self?.bufferFinished(chunkId: chunkId, token: token) }
        }
        if !node.isPlaying { node.play() }
    }

    /// The acknowledgement tick; it does not belong to any chunk.
    func playEarcon() {
        guard engine.isRunning else { return }
        let samples = TalkEarcon.samples(sampleRate: format.sampleRate)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
              let destination = buffer.floatChannelData?[0] else { return }
        samples.withUnsafeBufferPointer { destination.update(from: $0.baseAddress!, count: samples.count) }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        outstanding += 1
        isPlaying = true
        let token = generation
        node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { @MainActor in
                guard let self, token == self.generation else { return }
                self.outstanding = max(0, self.outstanding - 1)
                if self.outstanding == 0 { self.isPlaying = false }
            }
        }
        if !node.isPlaying { node.play() }
    }

    /// Drops everything queued and silences the output (interrupt frame, barge-in, Beenden).
    func stop() {
        generation += 1
        pendingFlush?.cancel()
        pendingFlush = nil
        pending.removeAll()
        pendingSeconds = 0
        openedChunks.removeAll()
        droppedChunks.removeAll()
        node.stop()
        ledger.reset()
        outstanding = 0
        isPlaying = false
        level.value = 0
    }

    func teardown() {
        stop()
        if isPrepared { node.removeTap(onBus: 0) }
        engine.stop()
    }

    private func bufferFinished(chunkId: String, token: Int) {
        guard token == generation else { return }
        outstanding = max(0, outstanding - 1)
        if outstanding == 0 { isPlaying = false }
        if ledger.finished(chunkId) { onChunkPlayed?(chunkId) }
    }

    private func makeBuffer(_ frame: SpeechAudioFrame) -> AVAudioPCMBuffer? {
        let sampleCount = frame.pcm.count / MemoryLayout<Int16>.size
        guard sampleCount > 0,
              let source = AVAudioFormat(
                  commonFormat: .pcmFormatFloat32, sampleRate: Double(max(frame.sampleRate, 8_000)), channels: 1, interleaved: false
              ),
              let input = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: AVAudioFrameCount(sampleCount)),
              let destination = input.floatChannelData?[0] else { return nil }
        frame.pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for index in 0..<sampleCount {
                destination[index] = Float(Int16(littleEndian: samples[index])) / 32_768
            }
        }
        input.frameLength = AVAudioFrameCount(sampleCount)
        if source.sampleRate == format.sampleRate { return input }
        if openedChunks.insert(frame.chunkId).inserted { converters[frame.sampleRate]?.reset() }
        return resampled(input, from: source, rate: frame.sampleRate)
    }

    /// The resampler's filter holds back the last samples of a chunk (about 75 ms at 24 kHz, the
    /// tail of the final syllable) until it is told the stream ended: drained at the closing
    /// frame, then reset for the next chunk. Nil when the chunk needed no resampling.
    private func drainedResampler(rate: Int) -> AVAudioPCMBuffer? {
        guard let converter = converters[rate],
              let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8_192) else { return nil }
        var error: NSError?
        converter.convert(to: output, error: &error) { @Sendable _, status in
            status.pointee = .endOfStream
            return nil
        }
        converter.reset()
        return error == nil && output.frameLength > 0 ? output : nil
    }

    /// One converter per source rate keeps its filter state across the frames of a chunk.
    private func resampled(_ input: AVAudioPCMBuffer, from source: AVAudioFormat, rate: Int) -> AVAudioPCMBuffer? {
        let converter = converters[rate] ?? AVAudioConverter(from: source, to: format)
        guard let converter else { return nil }
        // No priming: a frame must not start with the filter's warm-up ramp.
        converter.primeMethod = .none
        converters[rate] = converter
        let ratio = format.sampleRate / source.sampleRate
        let capacity = AVAudioFrameCount(Double(input.frameLength) * ratio) + 64
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
        final class Once: @unchecked Sendable { var done = false }
        let once = Once()
        nonisolated(unsafe) let sourceBuffer = input
        var error: NSError?
        converter.convert(to: output, error: &error) { @Sendable _, status in
            if once.done {
                status.pointee = .noDataNow
                return nil
            }
            once.done = true
            status.pointee = .haveData
            return sourceBuffer
        }
        return error == nil && output.frameLength > 0 ? output : nil
    }
}

extension SpeechPlayer {
    /// Returns once nothing is queued any more (or the task is cancelled).
    func waitUntilSilent() async {
        while isPlaying && !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(100))
        }
    }
}
