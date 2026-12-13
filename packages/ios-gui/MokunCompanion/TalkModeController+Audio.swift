import MokunGUIKit
import AVFoundation
import Foundation

/// Talk mode's audio graph: one engine with voice processing (or listening only on headphones without
/// it), the recognizer on its microphone tap, and the rebuild when the route moves under it.
extension TalkModeController {
    /// Everything one bring-up built; none of it belongs to the controller until `adopt`.
    @MainActor
    struct AudioRig {
        let player: SpeechLocalPlayer
        let recognition: TalkRecognitionSession
        /// No echo of the answer reaches the microphone: voice processing runs, or the playback is isolated.
        let echoCancelling: Bool
        let route: TalkRoute
        let micSampleRate: Double

        func release() {
            player.teardown()
            Task { await recognition.cancel() }
        }
    }

    /// Voice processing (echo cancellation) on the microphone and speaker of the current route; the
    /// unit refuses some routes, and talk then runs on the plain input.
    func bringUpAudio() async throws -> AudioRig {
        try SpeechAudioSession.activate(.talk)
        let route = TalkRoute.current()
        var lastError: Error?
        for voiceProcessing in TalkAudioPlan.attempts(isolatedPlayback: route.isolatesPlayback) {
            do {
                return try await buildRig(voiceProcessing: voiceProcessing, route: route)
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                lastError = error
            }
        }
        throw lastError ?? TalkRecognitionError.unavailable
    }

    private func buildRig(voiceProcessing: Bool, route: TalkRoute) async throws -> AudioRig {
        let player = SpeechLocalPlayer()
        var recognition: TalkRecognitionSession?
        var succeeded = false
        defer {
            if !succeeded {
                player.teardown()
                if let recognition { Task { await recognition.cancel() } }
            }
        }
        // Voice processing goes on after the player graph is wired (`enableCapture`): it changes the
        // input format, which is read only after it.
        let micFormat = try player.enableCapture(voiceProcessing: voiceProcessing)
        let started = try await TalkRecognitionSession.start(
            preferred: Locale.preferredLanguages, micFormat: micFormat,
            onPreparing: { [weak self] preparing in self?.setModelPreparation(preparing ? .init(fraction: nil) : nil) },
            onProgress: { [weak self] fraction in self?.setModelPreparation(.init(fraction: fraction)) })
        recognition = started
        let feeder = started.feeder
        let level = micLevel
        player.installCaptureTap(format: micFormat) { buffer in
            if let next = feeder.publishableLevel(buffer) { level.value = next }
            feeder.append(buffer)
        }
        try player.start()
        succeeded = true
        return AudioRig(
            player: player, recognition: started,
            echoCancelling: TalkAudioPlan.listensWhilePlaying(voiceProcessing: voiceProcessing, route: route),
            route: route, micSampleRate: micFormat.sampleRate)
    }

    /// Makes a rig the controller's audio: callbacks, the echo decision, the pipeline and the route watch.
    func adopt(_ rig: AudioRig) {
        player = rig.player
        recognition = rig.recognition
        locale = rig.recognition.locale.identifier(.bcp47)
        audioFingerprint = rig.route.fingerprint
        micSampleRate = rig.micSampleRate
        echoCancelling = rig.echoCancelling
        notice = echoCancelling ? nil : String(localized: "This audio output does not cancel echo, so Mokun does not listen while it speaks. Headphones let you interrupt it.")
        rig.recognition.onUpdate = { [weak self] update in self?.heard(update) }
        let feeder = rig.recognition.feeder
        let echoCancelling = rig.echoCancelling
        rig.player.onPlayingChange = { playing in
            feeder.closedUntil = TalkTurnPolicy.inputClosedUntil(
                echoCancelling: echoCancelling, playing: playing, now: ProcessInfo.processInfo.systemUptime)
        }
        if let pipeline {
            pipeline.replacePlayer(rig.player)
        } else if let api, let speech {
            let created = speech.makePipeline(api: api, player: rig.player)
            created.onChunkPlayed = { [weak self] chunkId in self?.chunkPlayed(chunkId) }
            created.onChunkDropped = { [weak self] chunkId in self?.chunkDropped(chunkId) }
            created.onIssue = { [weak self] issue in self?.report(issue) }
            pipeline = created
        }
        routeWatcher?.stop()
        let watcher = TalkRouteWatcher(engine: rig.player.engine)
        watcher.onChange = { [weak self] in Task { await self?.rebuildAudioIfRouteChanged() } }
        watcher.onInterruption = { [weak self] in
            self?.fail(String(localized: "Talk mode ended because another app took the audio."))
        }
        routeWatcher = watcher
    }

    /// Brings the audio graph and recognition down, leaving the session state alone.
    func releaseAudio() {
        routeWatcher?.stop()
        routeWatcher = nil
        player?.teardown()
        player = nil
        let finished = recognition
        recognition = nil
        Task { await finished?.cancel() }
    }

    /// The route moved (headphones, the speaker, an engine configuration change): when the engine
    /// stopped or the devices differ from the ones the graph was built for, the graph and the echo
    /// decision are made again; what was queued on the old player was not heard.
    func rebuildAudioIfRouteChanged() async {
        guard stage == .running, !isRebuildingAudio, let player else { return }
        let route = TalkRoute.current()
        let rate = player.engine.inputNode.outputFormat(forBus: 0).sampleRate
        guard TalkAudioPlan.needsRebuild(
            engineRunning: player.engine.isRunning, builtFor: audioFingerprint, now: route.fingerprint,
            inputRateChanged: rate != micSampleRate
        ) else { return }
        isRebuildingAudio = true
        defer { isRebuildingAudio = false }
        let generation = runGeneration
        player.dropQueued()
        releaseAudio()
        liveText = ""
        utterance.reset()
        do {
            let rig = try await bringUpAudio()
            guard stage == .running, runGeneration == generation else { return rig.release() }
            adopt(rig)
        } catch {
            guard runGeneration == generation else { return }
            fail(error.localizedDescription)
        }
    }
}
