// Services/MokunAPIService+LocalModels.swift
// Mokun's own engine and its models (runtime `IpcLocalModelMethods`). What changes by itself arrives
// with the state as `localEngine`.

import Foundation

/// What the local-model views ask of the runtime; tests answer in its place.
@MainActor
protocol LocalModelsServing: AnyObject {
    func localLibrary() async throws -> LocalLibrary
    func suggestLocalModel() async throws
    func searchLocalModels(_ words: String) async throws -> [LocalSearchResult]
    func modelMakers(_ ids: [String]) async throws -> [HubMaker]
    func localModelVersions(repo: String, measure: Bool) async throws -> LocalRepository
    func downloadLocalModel(repo: String, version: String) async throws
    func actOnLocalModel(_ action: LocalModelAction, id: String) async throws
    func unloadLocalModel() async throws
    func clearLocalEngineSaved() async throws
    func actOnHubAccount(_ action: HubAccountAction) async throws
    func localEngineLog() async throws -> String
    func localModelSetup(_ id: String, choices: LocalModelChoices?, downloadBytes: Double?) async throws -> LocalModelSetup
    func customizeLocalModel(_ id: String, choices: LocalModelChoices) async throws
    func useLocalModelFolder(_ path: String, as use: LocalModelFolderUse) async throws
}

/// The calls that name one model or download.
enum LocalModelAction: String {
    case resume = "resumeLocalDownload"
    case pause = "pauseLocalDownload"
    case cancel = "cancelLocalDownload"
    case remove = "removeLocalModel"
}

/// The sign-in at Hugging Face; how it goes comes with the state (`LocalEngineStatus.account`).
enum HubAccountAction: String {
    case signIn = "signInToHub"
    case cancel = "cancelHubSignIn"
    case signOut = "signOutOfHub"
}

extension MokunAPIService: LocalModelsServing {
    /// Measuring a model for the first time starts two short programs and reads its header from the network.
    private static let localModelTimeout: TimeInterval = 120

    func localLibrary() async throws -> LocalLibrary {
        try await localModels("getLocalLibrary", answer: "library")
    }

    func suggestLocalModel() async throws {
        try await localModels("suggestLocalModel")
    }

    func searchLocalModels(_ words: String) async throws -> [LocalSearchResult] {
        try await localModels("searchLocalModels", ["words": words], answer: "models")
    }

    func modelMakers(_ ids: [String]) async throws -> [HubMaker] {
        try await localModels("getModelMakers", ["ids": ids], answer: "makers")
    }

    func localModelVersions(repo: String, measure: Bool) async throws -> LocalRepository {
        try await localModels("getLocalModelVersions", ["repo": repo, "measure": measure], answer: "repository")
    }

    func downloadLocalModel(repo: String, version: String) async throws {
        try await localModels("downloadLocalModel", ["repo": repo, "version": version])
    }

    func actOnLocalModel(_ action: LocalModelAction, id: String) async throws {
        try await localModels(action.rawValue, ["id": id])
    }

    func unloadLocalModel() async throws {
        try await localModels("unloadLocalModel")
    }

    func clearLocalEngineSaved() async throws {
        try await localModels("clearLocalEngineSaved")
    }

    func actOnHubAccount(_ action: HubAccountAction) async throws {
        try await localModels(action.rawValue)
    }

    func localEngineLog() async throws -> String {
        try await localModels("getLocalEngineLog", answer: "log")
    }

    func localModelSetup(_ id: String, choices: LocalModelChoices?, downloadBytes: Double?) async throws -> LocalModelSetup {
        var params: [String: Any] = ["id": id]
        if let choices { params["choices"] = try wire(choices) }
        if let downloadBytes { params["downloadBytes"] = downloadBytes }
        return try await localModels("getLocalModelSetup", params, answer: "setup")
    }

    func customizeLocalModel(_ id: String, choices: LocalModelChoices) async throws {
        try await localModels("customizeLocalModel", ["id": id, "choices": wire(choices)])
    }

    func useLocalModelFolder(_ path: String, as use: LocalModelFolderUse) async throws {
        try await localModels("useLocalModelFolder", ["path": path, "use": use.rawValue])
    }

    private func wire(_ choices: LocalModelChoices) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(choices))
    }

    @discardableResult
    private func localModels(_ method: String, _ params: [String: Any] = [:]) async throws -> [String: Any] {
        guard let result = try await performActionRaw(method: method, params: params, timeout: Self.localModelTimeout) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw (result["code"] as? String).flatMap(LocalModelsRefusal.init) ?? .fallback
        }
        return result
    }

    private func localModels<Answer: Decodable>(_ method: String, _ params: [String: Any] = [:], answer key: String) async throws -> Answer {
        guard let answer = try await localModels(method, params)[key] else { throw APIError.decodingError }
        return try decoder.decode(Answer.self, from: JSONSerialization.data(withJSONObject: answer, options: .fragmentsAllowed))
    }
}
