// Services/TalkAudioRouteWatcher.swift
// Tells talk mode that the audio route moved under it: the engine stopped on its own configuration
// change, or the system's default input or output device switched. Any number of signals in a row
// is one callback, once things have been quiet for `settle`.

import AVFoundation
import CoreAudio
import Foundation

@MainActor
final class TalkAudioRouteWatcher {
    /// How long the route must be quiet before `onChange` fires; a device switch emits several signals.
    /// @provenance design
    static let settle: Duration = .milliseconds(350)

    var onChange: (() -> Void)?

    private var observer: NSObjectProtocol?
    private var settleTask: Task<Void, Never>?
    private var listeners: [(address: AudioObjectPropertyAddress, block: AudioObjectPropertyListenerBlock)] = []

    init(engine: AVAudioEngine) {
        observer = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.signal() }
        }
        for selector in [kAudioHardwarePropertyDefaultInputDevice, kAudioHardwarePropertyDefaultOutputDevice] {
            var address = AudioObjectPropertyAddress(
                mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain
            )
            let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
                Task { @MainActor in self?.signal() }
            }
            if AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &address, .main, block) == noErr {
                listeners.append((address, block))
            }
        }
    }

    func stop() {
        settleTask?.cancel()
        settleTask = nil
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        for var listener in listeners {
            AudioObjectRemovePropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &listener.address, .main, listener.block)
        }
        listeners = []
        onChange = nil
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
