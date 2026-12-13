// Services/SpeechSettingsModel.swift
// The "Voice" settings: what the runtime offers (`speechStatus`), the chosen voice and speed
// (the runtime's settings, so every client speaks alike) and the preview.

import Foundation
import Observation

@MainActor
@Observable
final class SpeechSettingsModel {
    /// The speeds the picker offers; the runtime clamps to 0.5...2.
    static let speeds: [Double] = [0.8, 1, 1.2, 1.5]

    private(set) var status: SpeechStatus?
    private(set) var voiceId: String?
    private(set) var speed: Double = 1
    private(set) var loadFailed = false

    var voices: [SpeechVoice] { status?.voices ?? [] }

    /// Voices of one language group first: the multilingual preset voices, then the single-language ones.
    var orderedVoices: [SpeechVoice] {
        voices.sorted { lhs, rhs in
            if lhs.languages.count != rhs.languages.count { return lhs.languages.count > rhs.languages.count }
            return lhs.id < rhs.id
        }
    }

    func load(api: MokunAPIService) async {
        guard let status = try? await api.speechStatus() else {
            loadFailed = true
            return
        }
        loadFailed = false
        self.status = status
        voiceId = status.settings.voiceId
        speed = status.settings.speed
    }

    /// `nil` is the automatic voice: the runtime is told `null`, not left as it was.
    func select(voiceId: String?, api: MokunAPIService) {
        self.voiceId = voiceId
        save(api: api)
    }

    func select(speed: Double, api: MokunAPIService) {
        self.speed = speed
        save(api: api)
    }

    /// Saves, then plays a sample with what was saved (the runtime reads its settings per synthesis).
    func preview(api: MokunAPIService, voice: VoiceService) {
        let sample = String(localized: "This is how Mokun sounds.")
        let voiceId = voiceId
        let speed = speed
        Task {
            _ = try? await api.setSpeechPreferences(voiceId: voiceId, speed: speed)
            voice.toggleReadAloud(messageId: Self.previewMessageId, text: sample, api: api, sessionId: nil)
        }
    }

    static let previewMessageId = "speech-preview"

    private func save(api: MokunAPIService) {
        let voiceId = voiceId
        let speed = speed
        Task { _ = try? await api.setSpeechPreferences(voiceId: voiceId, speed: speed) }
    }
}
