// ViewModels/ChatgptPlanViewModel.swift
// State of the ChatGPT-plan sign-in shown in the Providers pane and the
// onboarding key dialog. The runtime runs the browser flow; while it waits
// for the user this polls its status until the state changes.

import Foundation
import Observation

@MainActor
@Observable
final class ChatgptPlanViewModel {
    private(set) var status = ChatgptPlanStatus.signedOut
    private(set) var isBusy = false
    /// Transport failure of the last call; the runtime's own `status.error` stays on the status.
    private(set) var errorMessage: String?
    /// False after a sign-out the runtime could not revoke at OpenAI.
    private(set) var lastSignOutRevoked = true

    /// A browser sign-in finishes within one interval of the user's last click.
    var pollInterval: Duration = .seconds(1)
    private var pollTask: Task<Void, Never>?

    /// Models can only be listed once the plan is signed in.
    var canFetchModels: Bool { status.state == .signedIn }

    func apply(_ next: ChatgptPlanStatus, api: any ChatgptPlanAPI) {
        status = next
        if next.state == .signingIn {
            startPolling(api: api)
        } else {
            stopPolling()
        }
    }

    func refresh(api: any ChatgptPlanAPI) async {
        await run { apply(try await api.getChatgptPlanStatus(), api: api) }
    }

    func signIn(api: any ChatgptPlanAPI) async {
        lastSignOutRevoked = true
        await run { apply(try await api.startChatgptPlanSignIn(openBrowser: true), api: api) }
    }

    /// The address to open in the browser, profile or container of the user's
    /// choice: the running sign-in's own, or one from a sign-in started
    /// without opening a browser. Never logged.
    func signInLink(api: any ChatgptPlanAPI) async -> String? {
        if status.state != .signingIn || status.signInUrl == nil {
            lastSignOutRevoked = true
            await run { apply(try await api.startChatgptPlanSignIn(openBrowser: false), api: api) }
        }
        return status.signInUrl
    }

    func cancelSignIn(api: any ChatgptPlanAPI) async {
        await run { apply(try await api.cancelChatgptPlanSignIn(), api: api) }
    }

    func signOut(api: any ChatgptPlanAPI) async {
        await run {
            let result = try await api.signOutChatgptPlan()
            lastSignOutRevoked = result.revoked
            apply(result.status, api: api)
        }
    }

    func stopPolling() {
        pollTask?.cancel()
        pollTask = nil
    }

    private func run(_ call: () async throws -> Void) async {
        isBusy = true
        defer { isBusy = false }
        do {
            try await call()
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func startPolling(api: any ChatgptPlanAPI) {
        guard pollTask == nil else { return }
        pollTask = Task { [weak self] in
            guard let start = self?.pollInterval else { return }
            var backoff = PollBackoff(start: start, ceiling: start * 8, failureLimit: Self.pollFailureLimit)
            while !Task.isCancelled {
                try? await Task.sleep(for: backoff.wait)
                guard !Task.isCancelled, let self else { return }
                do {
                    let next = try await api.getChatgptPlanStatus()
                    guard !Task.isCancelled else { return }
                    errorMessage = nil
                    backoff.answered(progressed: true)
                    apply(next, api: api)
                } catch {
                    guard !Task.isCancelled else { return }
                    errorMessage = error.localizedDescription
                    if backoff.failed() {
                        stopPolling()
                        return
                    }
                }
            }
        }
    }

    /// Failed status reads in a row after which the sign-in is no longer watched.
    private static let pollFailureLimit = 20
}
