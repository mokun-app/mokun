import AVFoundation
import Foundation

/// Which devices talk mode's microphone and speaker are right now, and what that means for echo.
struct TalkRoute: Equatable, Sendable {
    enum Output: Equatable, Sendable {
        /// The iPhone's own speaker or receiver.
        case builtIn
        /// Wired headphones.
        case wired
        case bluetooth
        case usb
        /// AirPlay, a car, a line or HDMI sink: the answer can reach the microphone through the air.
        case other
    }

    let inputUID: String?
    let outputUID: String?
    let inputBuiltIn: Bool
    let output: Output

    /// Which devices these are; a change of it means the audio graph has to be built again.
    var fingerprint: String { "\(inputUID ?? "-")|\(outputUID ?? "-")|\(output)" }

    /// Whether the answer cannot reach the microphone through the air.
    var isolatesPlayback: Bool {
        TalkAudioPlan.isolatesPlayback(output: output, sharesDeviceWithInput: outputUID != nil && outputUID == inputUID)
    }

    @MainActor
    static func current() -> TalkRoute {
        let route = AVAudioSession.sharedInstance().currentRoute
        let input = route.inputs.first
        let output = route.outputs.first
        return TalkRoute(
            inputUID: input?.uid, outputUID: output?.uid, inputBuiltIn: input?.portType == .builtInMic,
            output: output.map { Self.output(of: $0.portType) } ?? .other)
    }

    static func output(of port: AVAudioSession.Port) -> Output {
        switch port {
        case .builtInSpeaker, .builtInReceiver: .builtIn
        case .headphones: .wired
        case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE: .bluetooth
        case .usbAudio: .usb
        default: .other
        }
    }
}

/// Pure decisions of talk mode's audio graph: which attempts it makes and whether it may listen
/// while its answer plays.
enum TalkAudioPlan {
    /// Whether the answer cannot reach the microphone through the air: headphones on the jack or a
    /// Bluetooth link, or a USB device that is both the input and the output (a headset).
    static func isolatesPlayback(output: TalkRoute.Output, sharesDeviceWithInput: Bool) -> Bool {
        switch output {
        case .wired, .bluetooth: true
        case .usb: sharesDeviceWithInput
        case .builtIn, .other: false
        }
    }

    /// Without acoustic echo (isolated playback) one plain attempt, full duplex. Otherwise voice
    /// processing first, then the plain input without it (the voice-processing unit can refuse a
    /// route); the entries say whether voice processing runs.
    static func attempts(isolatedPlayback: Bool) -> [Bool] {
        isolatedPlayback ? [false] : [true, false]
    }

    /// Whether talk may listen while its answer plays. Voice processing removes the answer well
    /// enough only with the iPhone's own microphone and speaker (one device clock); beside any other
    /// output the recognizer would hear the answer and turn it into barge-ins and turns of its own.
    static func listensWhilePlaying(voiceProcessing: Bool, route: TalkRoute) -> Bool {
        route.isolatesPlayback || (voiceProcessing && route.inputBuiltIn && route.output == .builtIn)
    }

    /// Whether the audio graph has to be built again after a route or configuration change: its
    /// engine stopped, the devices (and so the echo decision) are no longer the ones it was built
    /// for, or the microphone now delivers another sample rate than the tap was made for.
    static func needsRebuild(engineRunning: Bool, builtFor: String, now: String, inputRateChanged: Bool) -> Bool {
        !engineRunning || builtFor != now || inputRateChanged
    }
}

/// Tells talk mode that the audio route moved under it, or that the session was interrupted (a call,
/// Siri, another app). Any number of route signals in a row is one callback, once things have been
/// quiet for `settle`.
@MainActor
final class TalkRouteWatcher {
    /// How long the route must be quiet before `onChange` fires; a device switch emits several signals.
    /// @provenance design
    static let settle: Duration = .milliseconds(350)

    var onChange: (() -> Void)?
    /// Another app or the system took the audio session.
    var onInterruption: (() -> Void)?

    private var observers: [NSObjectProtocol] = []
    private var settleTask: Task<Void, Never>?

    init(engine: AVAudioEngine) {
        let center = NotificationCenter.default
        observers.append(center.addObserver(
            forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in MainActor.assumeIsolated { self?.signal() } })
        observers.append(center.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in MainActor.assumeIsolated { self?.signal() } })
        observers.append(center.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
        ) { [weak self] note in
            let began = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt)
                .flatMap(AVAudioSession.InterruptionType.init(rawValue:)) == .began
            MainActor.assumeIsolated { if began { self?.onInterruption?() } }
        })
    }

    func stop() {
        settleTask?.cancel()
        settleTask = nil
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers = []
        onChange = nil
        onInterruption = nil
    }

    private func signal() {
        settleTask?.cancel()
        settleTask = Task { [weak self] in
            try? await Task.sleep(for: Self.settle)
            guard !Task.isCancelled else { return }
            self?.onChange?()
        }
    }
}
