// ViewModels/KeptWorktreesModel.swift
// The copies of a project that stayed on disk because a sub-agent's changes did not all reach the
// project: what a code project's home lists, what differed in words, and discarding one.

import Foundation
import Observation

struct KeptWorktree: Decodable, Equatable, Identifiable, Sendable {
    struct Reason: Decodable, Equatable, Sendable {
        /// Relative to the copy; `.` when the whole copy could not be compared.
        let path: String
        let reason: String?
    }

    let id: String
    let projectRoot: String
    /// The copy's folder.
    let path: String
    /// ISO 8601.
    let keptAt: String
    let sessionId: String?
    let reasons: [Reason]
    let sizeBytes: Int64
    /// False: `sizeBytes` is a lower bound.
    let sizeComplete: Bool

    var keptDate: Date? {
        try? Date(keptAt, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }
}

struct KeptWorktreeDiscardReply: Decodable, Equatable, Sendable {
    let success: Bool
    /// `running` | `not_kept`.
    let code: String?
    let error: String?
}

enum KeptWorktreeWording {
    /// Lines of "what differed" shown per copy, at most; the rest is counted.
    static let shownReasons = 3

    static func size(_ entry: KeptWorktree) -> String {
        let size = ByteCountFormatter.string(fromByteCount: entry.sizeBytes, countStyle: .file)
        return entry.sizeComplete ? size : String(localized: "At least \(size)", comment: "Size of a folder that was too large to measure completely")
    }

    static func differences(_ entry: KeptWorktree) -> [String] {
        // A folder found without any record says nothing about what is in it.
        guard !entry.reasons.isEmpty else { return [String(localized: "Left over from an earlier run")] }
        var lines = entry.reasons.prefix(shownReasons).map(line)
        let more = entry.reasons.count - shownReasons
        if more > 0 { lines.append(String(localized: "and \(more) more")) }
        return lines
    }

    static func line(_ reason: KeptWorktree.Reason) -> String {
        let path = reason.path
        switch reason.reason {
        case "parent-changed":
            return String(localized: "\(path) was also changed in your project")
        case "ignored-exists":
            return String(localized: "Your project has its own version of \(path)")
        case "ignored-bulk":
            return String(localized: "The folder \(path) was too large to copy over")
        case "checkpoint":
            return String(localized: "\(path) could not be saved for undo, so it was not copied over")
        case "unsafe-link":
            return String(localized: "\(path) is a link that leads outside the project")
        case "consent":
            return String(localized: "Only you can change \(path), so it was not copied over")
        case "unsupported":
            return String(localized: "\(path) is not a regular file")
        case "error":
            return String(localized: "\(path) could not be copied over")
        case "run-ended-unmerged":
            return path == "."
                ? String(localized: "The copy could not be compared with your project")
                : String(localized: "\(path) never reached your project")
        default:
            return path
        }
    }
}

/// The runtime calls of the list. Injected so the model is testable without IPC.
@MainActor
protocol KeptWorktreesPort: AnyObject {
    func listKeptWorktrees() async throws -> [KeptWorktree]
    func discardKeptWorktree(id: String) async throws -> KeptWorktreeDiscardReply
}

@MainActor
@Observable
final class KeptWorktreesModel {
    private(set) var entries: [KeptWorktree] = []
    /// Why the last discard did not happen.
    private(set) var failure: String?
    private(set) var isWorking = false
    var candidate: KeptWorktree?
    var showDiscardConfirm = false

    private var root = ""
    private var otherRoots: Set<String> = []

    /// The runtime also lists the other projects it knows; `otherRoots` keeps theirs off this project's page
    /// while a git worktree of this project, outside its folder, stays.
    func load(port: KeptWorktreesPort, root: String, otherRoots: [String]) async {
        self.root = Self.resolved(root)
        self.otherRoots = Set(otherRoots.map(Self.resolved)).subtracting([self.root])
        await reload(port: port)
    }

    /// Without the project's runtime there is nothing to show.
    func clear() {
        entries = []
        failure = nil
    }

    func askToDiscard(_ entry: KeptWorktree) {
        candidate = entry
        showDiscardConfirm = true
    }

    func discard(_ entry: KeptWorktree, port: KeptWorktreesPort) async {
        guard !isWorking else { return }
        isWorking = true
        defer { isWorking = false }
        failure = nil
        do {
            let reply = try await port.discardKeptWorktree(id: entry.id)
            if reply.code == "running" {
                failure = String(localized: "The sub-agent is still working, so its copy stays.")
            } else if !reply.success {
                failure = reply.error
            }
        } catch {
            failure = error.localizedDescription
        }
        await reload(port: port)
    }

    /// A runtime that cannot answer leaves the list as it was.
    private func reload(port: KeptWorktreesPort) async {
        guard let listed = try? await port.listKeptWorktrees() else { return }
        entries = listed.filter { !otherRoots.contains(Self.resolved($0.projectRoot)) }
    }

    private static func resolved(_ path: String) -> String {
        URL(fileURLWithPath: path).resolvingSymlinksInPath().path
    }
}
