import Foundation
import SwiftUI

enum GitPathStatus: Equatable {
    case modified
    case added
    case deleted
    case renamed
    case copied
    case untracked
    case ignored
    case conflict
    case unknown(String)

    init(porcelainPrefix: String) {
        let code = porcelainPrefix.padding(toLength: 2, withPad: " ", startingAt: 0)
        if code == "??" {
            self = .untracked
            return
        }
        if code.contains("!") {
            self = .ignored
            return
        }
        if ["DD", "AU", "UD", "UA", "DU", "AA", "UU"].contains(code) {
            self = .conflict
            return
        }
        if code.contains("D") {
            self = .deleted
            return
        }
        if code.contains("R") {
            self = .renamed
            return
        }
        if code.contains("C") {
            self = .copied
            return
        }
        if code.contains("A") {
            self = .added
            return
        }
        if code.contains("M") {
            self = .modified
            return
        }
        if code.contains("?") {
            self = .untracked
            return
        }
        self = .unknown(code.trimmingCharacters(in: .whitespaces))
    }

    var badge: String {
        switch self {
        case .modified: return "M"
        case .added: return "A"
        case .deleted: return "D"
        case .renamed: return "R"
        case .copied: return "C"
        case .untracked: return "U"
        case .ignored: return "!"
        case .conflict: return "!"
        case .unknown(let code): return String(code.prefix(1))
        }
    }

    /// The one git-status tint table (explorer rows, Changes chips), shared with
    /// Tauri through `contracts/categorical-tints.json`.
    var color: Color {
        switch self {
        case .modified: return MokunTheme.accent
        case .added, .untracked, .copied: return MokunTheme.success
        case .deleted, .conflict: return MokunTheme.danger
        case .renamed: return MokunTheme.tintPurple
        case .ignored: return MokunTheme.inkMuted.opacity(MokunOpacity.dimmed)
        case .unknown: return MokunTheme.inkMuted
        }
    }
}

/// The one argv prefix for a host-side `git` read. Mirrors the runtime's
/// inspect overrides (`HOST_GIT_INSPECT_CONFIG` in `workspace/host-git.ts`): a
/// sandboxed shell can write `.git/config`, and a later host `git status`
/// would run whatever it names (`core.fsmonitor`, `core.hooksPath`).
enum HostGit {
    static let executable = "/usr/bin/git"

    static let inspectConfig = ["core.fsmonitor=false", "core.hooksPath=/dev/null"]

    /// Read-only: no hooks, no fsmonitor daemon, and no index refresh that
    /// would take `index.lock` from under the agent's own git commands.
    static func inspectArguments(_ arguments: [String]) -> [String] {
        inspectConfig.flatMap { ["-c", $0] } + ["--no-optional-locks"] + arguments
    }
}

enum WorkspaceGitStatusLoader {
    /// Seconds between two reads while the tree or the changes list is on screen.
    static let pollInterval: TimeInterval = 4

    static func load(workspaceRoot: String) async -> [String: GitPathStatus] {
        guard workspaceHasGitRepository(at: workspaceRoot) else { return [:] }
        do {
            let result = try await InspectorProcess.run(
                HostGit.executable,
                HostGit.inspectArguments(["status", "--porcelain=v1", "-z", "-uall"]),
                cwd: workspaceRoot,
                treatExitOneAsSuccess: true
            )
            return parsePorcelain(result.output)
        } catch {
            return [:]
        }
    }

    /// Parses `git status --porcelain=v1 -z`: NUL-terminated `XY path` entries,
    /// paths verbatim (no quoting of non-ASCII or spaces). A rename or copy is
    /// followed by an extra NUL-terminated entry holding its source path.
    static func parsePorcelain(_ output: String) -> [String: GitPathStatus] {
        var map: [String: GitPathStatus] = [:]
        var entries = output.utf8.split(separator: 0, omittingEmptySubsequences: true)
            .map { String(decoding: $0, as: UTF8.self) }
            .makeIterator()
        while let entry = entries.next() {
            guard entry.utf8.count >= 4 else { continue }
            let prefix = String(decoding: entry.utf8.prefix(2), as: UTF8.self)
            let path = String(decoding: entry.utf8.dropFirst(3), as: UTF8.self)
            if prefix.contains("R") || prefix.contains("C") { _ = entries.next() }
            map[path] = GitPathStatus(porcelainPrefix: prefix)
        }
        return map
    }
}
