// Services/TalkModeController+Audio.swift
// Talk mode's audio graph: one engine with voice processing (or half-duplex without it), the
// recognizer on its microphone tap, and the rebuild when the route moves under it.

import AVFoundation
import MokunGUIKit
import Foundation

extension TalkModeController {
    /// Everything one bring-up built; none of it belongs to the controller until `adopt`.
    @MainActor
    struct AudioRig {
        let player: SpeechPlayer
        let engine: AVAudioEngine
        let recognition: SpeechRecognitionSession
        /// No echo of the answer reaches the microphone: voice processing runs, or the playback is isolated.
        let echoCancelling: Bool
        let fingerprint: String

        func release() {
            engine.inputNode.removeTap(onBus: 0)
            player.teardown()
            Task { await recognition.cancel() }
        }
    }

    /// What the audio bring-up needs to know about the inputs; looked up off the main actor.
    struct StartInputs: Sendable {
        let chosen: VoiceService.DictationInputDevice?
        let systemUID: String
        let chosenUID: String?
        let failedVoiceProcessing: Set<String>
        /// Headphones (or a headset): the answer cannot reach the microphone through the air.
        let isolatedPlayback: Bool
        let outputTransport: VoiceService.AudioTransport
        /// The microphone talk listens to (chosen or system) is the built-in one.
        let inputBuiltIn: Bool

        /// Which devices these are; a change of it means the graph has to be built again.
        var fingerprint: String { "\(systemUID)|\(chosenUID ?? "-")|\(isolatedPlayback)|\(outputTransport)" }
    }

    nonisolated static func inputsForStart() -> StartInputs {
        let resolved = VoiceService.resolvedDictationInputDevice()
        let chosen = resolved.flatMap { $0.isSystemDefault ? nil : $0 }
        let output = VoiceService.talkOutputRoute()
        let systemInput = VoiceService.dictationInputUID(of: nil)
        let chosenInput = chosen.flatMap { VoiceService.dictationInputUID(of: $0) }
        let isolated = TalkAudioPlan.isolatesPlayback(
            transport: output.transport,
            isHeadphoneJack: output.isHeadphoneJack,
            sharesDeviceWithInput: output.uid != nil && output.uid == (chosenInput ?? systemInput)
        )
        return StartInputs(
            chosen: chosen,
            systemUID: TalkAudioPlan.pairKey(input: systemInput, output: output.uid, role: "system-input"),
            chosenUID: chosenInput.map { TalkAudioPlan.pairKey(input: $0, output: output.uid, role: "chosen-input") },
            failedVoiceProcessing: TalkAudioPlan.failedInputs(),
            isolatedPlayback: isolated,
            outputTransport: output.transport,
            inputBuiltIn: resolved?.isBuiltIn ?? false
        )
    }

    /// Voice processing (echo cancellation) on the microphone chosen under Dictation (or the
    /// system input when none is); it fails on some inputs (virtual, Continuity), and talk then runs
    /// half-duplex on the same microphone. An input that failed it once is remembered, so the next start goes straight to
    /// the attempt that works.
    func bringUpAudioPreferringEchoCancellation(voice: VoiceService, inputs: StartInputs) async throws -> AudioRig {
        let attempts = TalkAudioPlan.attempts(
            hasChosenInput: inputs.chosen != nil, systemUID: inputs.systemUID,
            chosenUID: inputs.chosenUID, failed: inputs.failedVoiceProcessing,
            isolatedPlayback: inputs.isolatedPlayback
        )
        TalkDebugLog.write("audio decision: output=\(inputs.outputTransport), isolated=\(inputs.isolatedPlayback), attempts=\(attempts.map(\.voiceProcessing))")
        var lastError: Error?
        for attempt in attempts {
            let device = attempt.usesChosenInput ? inputs.chosen : nil
            let began = ContinuousClock.now
            do {
                let rig = try await buildRig(
                    voiceProcessing: attempt.voiceProcessing, input: device,
                    echoCancelling: TalkAudioPlan.listensWhilePlaying(
                        voiceProcessing: attempt.voiceProcessing, isolatedPlayback: inputs.isolatedPlayback,
                        inputBuiltIn: inputs.inputBuiltIn, outputTransport: inputs.outputTransport
                    ),
                    fingerprint: inputs.fingerprint
                )
                TalkDebugLog.write("audio attempt vp=\(attempt.voiceProcessing) device=\(device?.name ?? "system") ok in \(Self.since(began))")
                return rig
            } catch {
                TalkDebugLog.write("audio attempt vp=\(attempt.voiceProcessing) device=\(device?.name ?? "system") failed in \(Self.since(began)): \(error)")
                lastError = error
                // Remembered at once: the next start skips this input and output pair from the first try on.
                if attempt.voiceProcessing, TalkAudioPlan.isVoiceProcessingFailure(error),
                   let key = attempt.usesChosenInput ? inputs.chosenUID : inputs.systemUID {
                    TalkAudioPlan.remember(failed: [key])
                }
            }
        }
        throw lastError ?? SpeechRecognitionError.unavailable
    }

    private func buildRig(
        voiceProcessing: Bool, input: VoiceService.DictationInputDevice?, echoCancelling: Bool, fingerprint: String
    ) async throws -> AudioRig {
        let player = SpeechPlayer()
        let engine = player.engine
        var recognition: SpeechRecognitionSession?
        var succeeded = false
        defer {
            if !succeeded {
                engine.inputNode.removeTap(onBus: 0)
                player.teardown()
                if let recognition { Task { await recognition.cancel() } }
            }
        }
        if let input, !voiceProcessing { _ = VoiceService.selectDictationInputDevice(input, on: engine.inputNode) }
        // Voice processing goes on after the player graph is wired: enabled before it, the output
        // unit fails to initialize (-10875) even on the built-in microphone and speakers. It changes
        // the input format, so the format is read only after it.
        player.prepare()
        if voiceProcessing {
            try engine.inputNode.setVoiceProcessingEnabled(true)
            // A microphone that cannot be selected must fail this attempt: left alone, voice
            // processing listens to the system default input instead.
            if let input {
                let status = VoiceService.selectDictationInputDevice(input, on: engine.inputNode, element: 1)
                if status != noErr { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
            }
        }
        let explicit = UserDefaults.standard.string(forKey: MokunDefaultsKey.readAloudAudioDeviceId)
        if let explicit, explicit != VoiceService.readAloudAudioDeviceAuto, explicit != VoiceService.readAloudAudioDeviceSystemDefault {
            player.selectOutputDevice(await Task.detached { VoiceService.resolvedReadAloudAudioDevice() }.value)
        }
        // A tap on the input node takes the node's output format; with voice processing on,
        // the hardware-side input format can read as 0 Hz until the engine runs.
        let micFormat = engine.inputNode.outputFormat(forBus: 0)
        guard micFormat.sampleRate > 0 else { throw SpeechRecognitionError.unavailable }
        let selection = UserDefaults.standard.string(forKey: MokunDefaultsKey.dictationLanguage) ?? VoiceService.dictationLanguageAuto
        let started = try await SpeechRecognitionSession.start(
            selection: selection, micFormat: micFormat,
            onPreparing: { [weak self] preparing in self?.setModelPreparation(preparing ? .init(fraction: nil) : nil) },
            onProgress: { [weak self] fraction in self?.setModelPreparation(.init(fraction: fraction)) }
        )
        recognition = started
        let feeder = started.feeder
        let level = micLevel
        engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: micFormat) { @Sendable buffer, _ in
            if let next = feeder.publishableLevel(buffer) { level.value = next }
            feeder.append(buffer)
        }
        try player.start()
        succeeded = true
        return AudioRig(player: player, engine: engine, recognition: started, echoCancelling: echoCancelling, fingerprint: fingerprint)
    }

    /// Makes a rig the controller's audio: callbacks, echo-cancellation decision and the route watch.
    func adopt(_ rig: AudioRig) {
        player = rig.player
        engine = rig.engine
        recognition = rig.recognition
        locale = rig.recognition.locale.identifier(.bcp47)
        audioFingerprint = rig.fingerprint
        echoCancelling = rig.echoCancelling
        notice = echoCancelling ? nil : String(localized: "Echo cancellation does not work with this microphone, so Mokun does not listen while it speaks.")
        rig.recognition.onUpdate = { [weak self] update in self?.heard(update) }
        rig.player.onChunkPlayed = { [weak self] chunkId in self?.chunkPlayed(chunkId) }
        rig.player.onChunkDropped = { [weak self] chunkId in self?.chunkDropped(chunkId) }
        let feeder = rig.recognition.feeder
        let echoCancelling = rig.echoCancelling
        rig.player.onPlayingChange = { playing in
            feeder.closedUntil = TalkTurnPolicy.inputClosedUntil(
                echoCancelling: echoCancelling, playing: playing, now: ProcessInfo.processInfo.systemUptime
            )
        }
        routeWatcher?.stop()
        let watcher = TalkAudioRouteWatcher(engine: rig.engine)
        watcher.onChange = { [weak self] in Task { await self?.rebuildAudioIfRouteChanged() } }
        routeWatcher = watcher
    }

    /// Brings the audio graph and recognition down, leaving the session state alone.
    func releaseAudio() {
        routeWatcher?.stop()
        routeWatcher = nil
        engine?.inputNode.removeTap(onBus: 0)
        player?.teardown()
        player = nil
        engine = nil
        let finished = recognition
        recognition = nil
        Task { await finished?.cancel() }
    }

    /// The route moved (device switch, engine configuration change): when the engine stopped or
    /// the devices differ from the ones the graph was built for, the graph and the echo-cancellation
    /// decision are made again.
    func rebuildAudioIfRouteChanged() async {
        guard stage == .running, !isRebuildingAudio, let voice else { return }
        let inputs = await Task.detached { Self.inputsForStart() }.value
        guard stage == .running, TalkAudioPlan.needsRebuild(
            engineRunning: engine?.isRunning ?? false, builtFor: audioFingerprint, now: inputs.fingerprint
        ) else { return }
        isRebuildingAudio = true
        defer { isRebuildingAudio = false }
        let generation = runGeneration
        TalkDebugLog.write("audio route changed, rebuilding")
        releaseAudio()
        liveText = ""
        utterance.reset()
        do {
            let rig = try await bringUpAudioPreferringEchoCancellation(voice: voice, inputs: inputs)
            guard stage == .running, runGeneration == generation else { return rig.release() }
            adopt(rig)
        } catch {
            guard runGeneration == generation else { return }
            fail(error.localizedDescription)
        }
    }
}
