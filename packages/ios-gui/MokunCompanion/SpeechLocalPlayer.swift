import AVFoundation
import MokunGUIKit

/// The loudness of what plays, 0…1; written from the audio thread, read by the being at draw rate.
final class SpeechOutputLevel: @unchecked Sendable {
    nonisolated(unsafe) var value: Float = 0
}

/// Plays synthesized chunks through one persistent `AVAudioEngine` player node, with a time-stretch for
/// the listener's speed that leaves the pitch alone. Each chunk is one buffer; "played" means that
/// buffer finished rendering (`.dataPlayedBack`), so a chunk is reported once it was actually heard.
/// The audio session belongs to the caller (`SpeechAudioSession`).
@MainActor
final class SpeechLocalPlayer {
    /// Fixed play format: the mixer adapts it to the device, chunks of any engine rate convert to it.
    nonisolated static let playbackSampleRate: Double = 48_000

    let engine = AVAudioEngine()
    /// Smoothed RMS of what plays, 0…1 (the being's mouth).
    let level = SpeechOutputLevel()
    /// A chunk played to its end: phase B reports it as `talkPlayback`.
    var onChunkPlayed: ((String) -> Void)?
    /// A chunk could not be played (the engine was not running, or the route changed under it).
    var onChunkDropped: ((String) -> Void)?
    /// Playback went from silent to audible or back.
    var onPlayingChange: ((Bool) -> Void)?

    private let node = AVAudioPlayerNode()
    private let pace = AVAudioUnitTimePitch()
    private let format = AVAudioFormat(
        commonFormat: .pcmFormatFloat32, sampleRate: SpeechLocalPlayer.playbackSampleRate, channels: 1, interleaved: false
    )!
    /// Completions of buffers scheduled before a `stop()` are stale.
    private var generation = 0
    private var queued: [String: TimeInterval] = [:]
    private var order: [String] = []
    private var isPrepared = false
    private var configurationObserver: NSObjectProtocol?
    /// The microphone tap of talk mode is on the input node (`SpeechLocalPlayer+Capture`).
    var capturing = false

    private(set) var isPlaying = false {
        didSet { if isPlaying != oldValue { onPlayingChange?(isPlaying) } }
    }

    /// Seconds of audio scheduled and not yet played; the synthesis side waits on it to stay a little ahead.
    var queuedSeconds: TimeInterval { queued.values.reduce(0, +) }

    func prepare() {
        guard !isPrepared else { return }
        isPrepared = true
        engine.attach(node)
        engine.attach(pace)
        engine.connect(node, to: pace, format: format)
        engine.connect(pace, to: engine.mainMixerNode, format: format)
        let box = level
        /// Touched only by the tap's render thread.
        final class MeterBox: @unchecked Sendable { var meter = AudioLevelMeter() }
        let meterBox = MeterBox()
        node.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in
            guard let samples = buffer.floatChannelData?[0] else { return }
            let rms = AudioLevelMeter.rms(UnsafeBufferPointer(start: samples, count: Int(buffer.frameLength)))
            if let next = meterBox.meter.ingest(rms: rms, at: ProcessInfo.processInfo.systemUptime) { box.value = next }
        }
        configurationObserver = NotificationCenter.default.addObserver(
            forName: Notification.Name.AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.engineConfigurationChanged() }
        }
    }

    /// Starts the engine (after the audio session is active).
    func start() throws {
        prepare()
        if !engine.isRunning {
            engine.prepare()
            try engine.start()
        }
    }

    /// Queues one chunk behind what is already queued, so chunks follow without a gap.
    func enqueue(chunkId: String, pcm: SpeechPCM, speed: Double) {
        guard engine.isRunning, let buffer = Self.buffer(of: pcm, in: format) else {
            onChunkDropped?(chunkId)
            return
        }
        let next = SpeechVoiceMap.pace(speed)
        if pace.rate != next { pace.rate = next }
        let seconds = Double(buffer.frameLength) / format.sampleRate
        queued[chunkId, default: 0] += seconds
        order.append(chunkId)
        isPlaying = true
        let token = generation
        node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { @MainActor in self?.finished(chunkId, token: token) }
        }
        if !node.isPlaying { node.play() }
    }

    /// Drops everything queued and silences the output (interrupt, barge-in, leaving the chat).
    func stop() {
        generation += 1
        if isPrepared { node.stop() }
        queued.removeAll()
        order.removeAll()
        isPlaying = false
        level.value = 0
    }

    func teardown() {
        stop()
        guard isPrepared else { return }
        if let configurationObserver { NotificationCenter.default.removeObserver(configurationObserver) }
        configurationObserver = nil
        node.removeTap(onBus: 0)
        if capturing { engine.inputNode.removeTap(onBus: 0) }
        capturing = false
        engine.stop()
        engine.detach(node)
        engine.detach(pace)
        isPrepared = false
    }

    /// Returns once nothing is queued any more (or the task is cancelled).
    func waitUntilSilent() async {
        while isPlaying && !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
    }

    private func finished(_ chunkId: String, token: Int) {
        guard token == generation else { return }
        queued[chunkId] = nil
        order.removeAll { $0 == chunkId }
        if queued.isEmpty { isPlaying = false; level.value = 0 }
        onChunkPlayed?(chunkId)
    }

    /// A route change (headphones out, the session category switched) stops the engine and with it
    /// whatever was queued: those chunks were not heard.
    private func engineConfigurationChanged() {
        guard isPrepared, !engine.isRunning else { return }
        dropQueued()
        try? engine.start()
    }

    /// Silences the output and reports every chunk that was queued and not heard as dropped.
    func dropQueued() {
        let lost = order
        stop()
        for chunkId in lost { onChunkDropped?(chunkId) }
    }

    /// The chunk as one buffer in the play format; the converter flushes its filter tail with the end of stream.
    private static func buffer(of pcm: SpeechPCM, in format: AVAudioFormat) -> AVAudioPCMBuffer? {
        guard !pcm.samples.isEmpty,
              let source = AVAudioFormat(
                  commonFormat: .pcmFormatFloat32, sampleRate: Double(pcm.sampleRate), channels: 1, interleaved: false),
              let input = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: AVAudioFrameCount(pcm.samples.count)),
              let destination = input.floatChannelData?[0] else { return nil }
        pcm.samples.withUnsafeBufferPointer { destination.update(from: $0.baseAddress!, count: pcm.samples.count) }
        input.frameLength = AVAudioFrameCount(pcm.samples.count)
        if source.sampleRate == format.sampleRate { return input }
        guard let converter = AVAudioConverter(from: source, to: format) else { return nil }
        // No priming: a chunk must not start with the filter's warm-up ramp.
        converter.primeMethod = .none
        let ratio = format.sampleRate / source.sampleRate
        let capacity = AVAudioFrameCount(Double(input.frameLength) * ratio) + 4_096
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
        final class Once: @unchecked Sendable { var supplied = false }
        let once = Once()
        nonisolated(unsafe) let sourceBuffer = input
        var error: NSError?
        converter.convert(to: output, error: &error) { @Sendable _, status in
            if once.supplied {
                status.pointee = .endOfStream
                return nil
            }
            once.supplied = true
            status.pointee = .haveData
            return sourceBuffer
        }
        return error == nil && output.frameLength > 0 ? output : nil
    }
}
