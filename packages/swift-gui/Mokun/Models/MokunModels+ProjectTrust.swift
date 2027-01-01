// Models/MokunModels+ProjectTrust.swift
// What the open project brings along, and the part of it that waits for a decision.

import Foundation

/// Runtime `getProjectExtras`.
struct ProjectExtras: Decodable {
    /// Sources with at least one hook to decide on.
    var hooks: [ProjectHookSource] = []
    var found = Found()

    /// Files of the project that start nothing by themselves.
    struct Found: Decodable, Equatable {
        var agents = 0
        var commands = 0
        var skills = 0
        var denyRules = 0

        /// What there is, each with its count; empty when there is nothing.
        var lines: [String] {
            [
                agents > 0 ? String(localized: "\(agents) sub-agents") : nil,
                commands > 0 ? String(localized: "\(commands) commands") : nil,
                skills > 0 ? String(localized: "\(skills) skills") : nil,
                denyRules > 0 ? String(localized: "\(denyRules) deny rules") : nil,
            ].compactMap { $0 }
        }
    }
}

/// Connectors and hooks the user decides on together.
struct ProjectTrustChoice: Equatable {
    var servers: [PendingMcpServerInfo] = []
    var hooks: [ProjectHookSource] = []

    var isEmpty: Bool { servers.isEmpty && hooks.isEmpty }

    /// The files that declare them, each once.
    var declaringFiles: [String] {
        let servers = PendingMcpServerInfo.declaringFiles(of: servers)
        return servers + hooks.map(\.path).filter { !servers.contains($0) }
    }

    func filter(server: (PendingMcpServerInfo) -> Bool, hook: (ProjectHook) -> Bool) -> ProjectTrustChoice {
        ProjectTrustChoice(
            servers: servers.filter(server),
            hooks: hooks.compactMap { source in
                let kept = source.hooks.filter(hook)
                return kept.isEmpty ? nil : source.with(kept)
            }
        )
    }
}

private extension ProjectHookSource {
    func with(_ hooks: [ProjectHook]) -> ProjectHookSource {
        ProjectHookSource(id: id, kind: kind, path: path, name: name, state: state, hash: hash, hooks: hooks)
    }
}
