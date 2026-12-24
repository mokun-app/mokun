// ViewModels/RestoredFolderGrantsModel.swift
// The restored folder access waiting for the user: allow it, or leave it off for good.

import Foundation
import Observation

/// The runtime calls of the list. Injected so the model is testable without IPC.
@MainActor
protocol RestoredFolderGrantsPort: AnyObject {
    func listRestoredFolderGrants() async throws -> RestoredFolderGrantsReply
    func confirmRestoredFolderGrants(ids: [String]) async throws -> RestoredFolderGrantsReply
    func dropRestoredFolderGrants(ids: [String]) async throws -> RestoredFolderGrantsReply
}

extension MokunAPIService: RestoredFolderGrantsPort {}

@MainActor
@Observable
final class RestoredFolderGrantsModel {
    private(set) var grants: [RestoredFolderGrant] = []
    /// Why an entry could not be allowed, by grant id.
    private(set) var errors: [String: String] = [:]
    /// A call that did not get through at all.
    private(set) var failure: String?
    private(set) var isWorking = false

    var groups: [RestoredGrantGroup] { RestoredGrantGroup.make(grants) }

    /// What a restore just answered with.
    func show(_ grants: [RestoredFolderGrant]) {
        self.grants = grants
        errors = [:]
        failure = nil
    }

    /// A runtime that cannot answer leaves what is shown.
    func load(port: RestoredFolderGrantsPort) async {
        guard let reply = try? await port.listRestoredFolderGrants() else { return }
        grants = reply.grants
    }

    /// `afterAllow` reloads what the new access changed: the project list and project settings.
    func allow(ids: [String], port: RestoredFolderGrantsPort, afterAllow: @MainActor () async -> Void) async {
        guard let reply = await send({ try await port.confirmRestoredFolderGrants(ids: ids) }) else { return }
        let failed = reply.failed ?? []
        for id in ids { errors[id] = nil }
        for entry in failed { errors[entry.id] = entry.message }
        if ids.count > failed.count { await afterAllow() }
    }

    func drop(ids: [String], port: RestoredFolderGrantsPort) async {
        guard await send({ try await port.dropRestoredFolderGrants(ids: ids) }) != nil else { return }
        for id in ids { errors[id] = nil }
    }

    private func send(_ call: @MainActor () async throws -> RestoredFolderGrantsReply) async -> RestoredFolderGrantsReply? {
        guard !isWorking else { return nil }
        isWorking = true
        defer { isWorking = false }
        failure = nil
        do {
            let reply = try await call()
            grants = reply.grants
            return reply
        } catch {
            failure = error.localizedDescription
            return nil
        }
    }
}
