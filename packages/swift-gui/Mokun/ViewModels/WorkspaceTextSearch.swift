import Foundation
import Observation

/// The lines of a project's files that hold a text (`searchWorkspaceText`), grouped by file.
struct WorkspaceTextMatches: Decodable, Equatable {
    struct Line: Decodable, Hashable, Identifiable {
        let line: Int
        let text: String
        /// Matched characters of `text` as `[start, end)` in UTF-16 units.
        let ranges: [[Int]]
        var id: Int { line }

        /// The line without its indentation, and the matched characters in it.
        var shown: (text: String, positions: [Int]) {
            let indent = text.prefix(while: \.isWhitespace).utf16.count
            let matched = ranges.filter { $0.count == 2 && $0[0] < $0[1] }.flatMap { Array($0[0]..<$0[1]) }
            return (String(text.drop(while: \.isWhitespace)), matched.map { $0 - indent })
        }
    }

    struct File: Decodable, Equatable, Identifiable {
        let path: String
        let matches: [Line]
        var id: String { path }
    }

    var files: [File] = []
    var matchCount = 0
    /// More lines match than are listed.
    var truncated = false
    /// Why there is no result.
    var error: String?
}

@MainActor
protocol WorkspaceTextSearching: AnyObject {
    /// `limit` lines at most; nil takes the runtime's own maximum.
    func searchWorkspaceText(query: String, root: WorkspaceFileRoot, limit: Int?) async throws -> WorkspaceTextMatches
}

extension MokunAPIService: WorkspaceTextSearching {
    func searchWorkspaceText(query: String, root: WorkspaceFileRoot, limit: Int?) async throws -> WorkspaceTextMatches {
        var params: [String: Any] = ["query": query]
        if root != .workspace { params["root"] = root.rawValue }
        if let limit { params["limit"] = limit }
        let raw = try await performActionRaw(method: "searchWorkspaceText", params: params)
        let data = try JSONSerialization.data(withJSONObject: raw as? [String: Any] ?? [:])
        return try JSONDecoder().decode(WorkspaceTextMatches.self, from: data)
    }
}

/// The Folder panel's search in file contents.
@MainActor
@Observable
final class WorkspaceTextSearchModel {
    private(set) var matches = WorkspaceTextMatches()
    private(set) var isSearching = false
    @ObservationIgnored private var task: Task<Void, Never>?

    /// Waits for a pause in typing: a search reads every file of the project.
    private static let pause = Duration.milliseconds(250)

    func search(_ query: String, root: WorkspaceFileRoot, in source: any WorkspaceTextSearching) {
        task?.cancel()
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else {
            matches = WorkspaceTextMatches()
            isSearching = false
            return
        }
        isSearching = true
        task = Task { [weak self] in
            try? await Task.sleep(for: Self.pause)
            guard !Task.isCancelled else { return }
            var found = WorkspaceTextMatches()
            do {
                found = try await source.searchWorkspaceText(query: query, root: root, limit: nil)
            } catch {
                found.error = error.localizedDescription
            }
            guard !Task.isCancelled, let self else { return }
            self.matches = found
            self.isSearching = false
        }
    }

    func cancelPendingWork() {
        task?.cancel()
        isSearching = false
    }
}
