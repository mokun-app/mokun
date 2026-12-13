import Foundation
import Observation

/// What the Code start page takes when it opens: the folder its chip starts at (nil: the last used one) and
/// a prompt already typed (the onboarding starter, which the page puts into the composer).
struct CodeStartSeed: Equatable {
    var folderPath: String?
    var draft: String?
}

/// One line of the folder chip's menu.
enum CodeStartChipItem: Equatable {
    case folder(URL, isCurrent: Bool)
    case choose
}

extension Array where Element == CodeStartChipItem {
    /// The folder lines of a chip menu, in order.
    var folders: [(url: URL, isCurrent: Bool)] {
        compactMap { item in
            if case .folder(let url, let isCurrent) = item { return (url, isCurrent) }
            return nil
        }
    }
}

/// A start that did not finish; `message` is what the page says.
struct CodeStartFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

/// The Code tab's start page before a workspace exists: the folder the first chat starts in and the start
/// itself. The text and files are the composer's; opening the folder, attaching its runtime and creating the
/// chat are injected, so a failure leaves the composer as it was.
@MainActor
@Observable
final class CodeStartModel {
    static let recentLimit = 6

    private(set) var folder: URL?
    private(set) var recents: [URL] = []
    private(set) var isStarting = false
    private(set) var error: String?

    /// Sending needs a folder, and only one start at a time.
    var canSend: Bool { folder != nil && !isStarting }

    /// Why sending is off when the missing folder is the reason; nil otherwise.
    var sendDisabledReason: String? {
        folder == nil ? String(localized: "Mokun works in a project folder — choose one to start.") : nil
    }

    var chipItems: [CodeStartChipItem] { Self.menuItems(recents: recents, current: folder) }

    /// The first of `preferred` that is a folder on disk; a folder that is gone is skipped, never prefilled.
    static func prefill(preferred: [String?], isFolder: (String) -> Bool) -> URL? {
        preferred.lazy.compactMap { $0 }.first(where: isFolder).map { URL(fileURLWithPath: $0) }
    }

    /// The recently used folders that still exist, newest first, at most `recentLimit`, each once.
    static func existingRecents(_ paths: [String], isFolder: (String) -> Bool) -> [URL] {
        var seen = Set<String>()
        var result: [URL] = []
        for path in paths where result.count < recentLimit {
            let root = SessionListCatalog.standardizedRoot(path)
            guard seen.insert(root).inserted, isFolder(path) else { continue }
            result.append(URL(fileURLWithPath: path))
        }
        return result
    }

    /// Recent folders (the chosen one first when it is not among them), then "Choose folder…".
    static func menuItems(recents: [URL], current: URL?) -> [CodeStartChipItem] {
        var urls = recents
        if let current, !urls.contains(where: { same($0, current) }) { urls.insert(current, at: 0) }
        return urls.map { url in .folder(url, isCurrent: current.map { same(url, $0) } ?? false) } + [.choose]
    }

    nonisolated static func isFolder(_ path: String) -> Bool {
        var isDirectory: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && isDirectory.boolValue
    }

    private static func same(_ left: URL, _ right: URL) -> Bool {
        SessionListCatalog.standardizedRoot(left.path) == SessionListCatalog.standardizedRoot(right.path)
    }

    /// Opens the page: the chip takes the first existing of `preferred`, the list the recent folders.
    func configure(preferred: [String?], recentPaths: [String], isFolder: (String) -> Bool = CodeStartModel.isFolder) {
        folder = Self.prefill(preferred: preferred, isFolder: isFolder)
        reloadRecents(recentPaths, isFolder: isFolder)
    }

    func reloadRecents(_ paths: [String], isFolder: (String) -> Bool = CodeStartModel.isFolder) {
        recents = Self.existingRecents(paths, isFolder: isFolder)
    }

    func choose(_ url: URL) {
        folder = url
        error = nil
    }

    /// `start` opens `folder` as the workspace and starts a chat there with the request; it throws a
    /// `CodeStartFailure` when it cannot. True when the chat started.
    func send(_ request: ComposerStartRequest, start: (URL, ComposerStartRequest) async throws -> Void) async -> Bool {
        guard canSend, let folder else { return false }
        isStarting = true
        error = nil
        defer { isStarting = false }
        do {
            try await start(folder, request)
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}
