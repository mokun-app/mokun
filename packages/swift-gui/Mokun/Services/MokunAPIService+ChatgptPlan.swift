// Services/MokunAPIService+ChatgptPlan.swift
// IPC for the ChatGPT-plan provider sign-in. The runtime opens the system
// browser itself; none of these methods is session scoped.

import Foundation

@MainActor
protocol ChatgptPlanAPI: AnyObject {
    func getChatgptPlanStatus() async throws -> ChatgptPlanStatus
    /// `openBrowser: false` starts the sign-in and waits without opening a browser.
    func startChatgptPlanSignIn(openBrowser: Bool) async throws -> ChatgptPlanStatus
    func cancelChatgptPlanSignIn() async throws -> ChatgptPlanStatus
    func signOutChatgptPlan() async throws -> ChatgptPlanSignOutResult
}

extension MokunAPIService: ChatgptPlanAPI {
    func getChatgptPlanStatus() async throws -> ChatgptPlanStatus {
        try await chatgptPlanCall("getChatgptPlanStatus", as: ChatgptPlanStatus.self)
    }

    func startChatgptPlanSignIn(openBrowser: Bool) async throws -> ChatgptPlanStatus {
        try await chatgptPlanCall(
            "startChatgptPlanSignIn",
            params: openBrowser ? [:] : ["openBrowser": false],
            as: ChatgptPlanStatus.self
        )
    }

    func cancelChatgptPlanSignIn() async throws -> ChatgptPlanStatus {
        try await chatgptPlanCall("cancelChatgptPlanSignIn", as: ChatgptPlanStatus.self)
    }

    func signOutChatgptPlan() async throws -> ChatgptPlanSignOutResult {
        try await chatgptPlanCall("signOutChatgptPlan", as: ChatgptPlanSignOutResult.self)
    }

    private func chatgptPlanCall<T: Decodable>(
        _ method: String,
        params: [String: Any] = [:],
        as type: T.Type
    ) async throws -> T {
        guard let result = try await performActionRaw(method: method, params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder)
    }
}
