import Foundation

/// What transcribing the working folder's recordings would cost (runtime `planFolderTranscription`).
struct FolderTranscriptionPlan: Decodable, Equatable, Sendable {
    let folder: String
    let enabled: Bool
    let available: Bool
    let engine: String?
    let reason: String?
    let files: Int
    let sizeBytes: Int
    let durationSeconds: Int
    let durationExact: Bool
    let estimatedSeconds: Int
    let examples: [String]
    let truncated: Bool
}

/// The folder-transcription port. Injected so the model is testable without IPC.
@MainActor
protocol FolderTranscriptionManaging: AnyObject {
    func folderTranscriptionPlan() async throws -> FolderTranscriptionPlan?
    func setFolderTranscription(_ enabled: Bool) async throws
}

extension MokunAPIService: FolderTranscriptionManaging {
    func folderTranscriptionPlan() async throws -> FolderTranscriptionPlan? {
        guard let raw = try await performActionRaw(method: "getFolderTranscriptionPlan", params: [:]) as? [String: Any],
              let plan = raw["plan"], !(plan is NSNull) else { return nil }
        return try IpcJSON.decode(plan, decoder: decoder)
    }

    func setFolderTranscription(_ enabled: Bool) async throws {
        let raw = try await performActionRaw(method: "setFolderTranscription", params: ["enabled": enabled]) as? [String: Any]
        if raw?["success"] as? Bool != true {
            throw NSError(domain: "Mokun", code: 1, userInfo: [NSLocalizedDescriptionKey: raw?["error"] as? String ?? String(localized: "Could not change transcription")])
        }
    }
}
