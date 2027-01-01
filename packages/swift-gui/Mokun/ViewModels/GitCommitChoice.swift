import Foundation

/// One place that changed in a file (runtime `ipc/workspace-git-commit-parts.ts`).
struct GitCommitHunk: Decodable, Equatable, Identifiable {
    let id: String
    /// The hunk as git prints it.
    let text: String
    /// It holds changes that are not the chat's.
    var otherChanges: Bool?
}

/// What a commit takes; a file in `parts` gives only the named hunks.
struct GitCommitChoice: Equatable {
    var paths: [String]
    var parts: [String: [String]] = [:]

    var params: [String: Any] {
        guard !parts.isEmpty else { return ["paths": paths] }
        let named = paths.compactMap { path in parts[path].map { ["path": path, "hunks": $0] as [String: Any] } }
        return ["paths": paths, "parts": named]
    }
}

/// Per file: whole, some of its hunks, or not at all.
struct GitCommitSelection: Equatable {
    enum Extent: Equatable {
        case none, part, whole
    }

    private enum Entry: Equatable {
        case whole
        case hunks(Set<String>)
    }

    private var entries: [String: Entry] = [:]

    init() {}

    init(startingWith files: [GitCommitFile]) {
        for file in files {
            if file.included {
                entries[file.path] = .whole
            } else if let own = file.chatHunks, !own.isEmpty {
                entries[file.path] = .hunks(Set(own))
            }
        }
    }

    func extent(of path: String) -> Extent {
        switch entries[path] {
        case nil: .none
        case .hunks: .part
        case .whole: .whole
        }
    }

    func holds(_ hunk: String, of path: String) -> Bool {
        switch entries[path] {
        case nil: false
        case .hunks(let chosen): chosen.contains(hunk)
        case .whole: true
        }
    }

    mutating func setWhole(_ path: String, _ included: Bool) {
        entries[path] = included ? .whole : nil
    }

    /// All hunks are the whole file again, none leaves it out. `offered`: the file's hunks now.
    mutating func toggleHunk(_ id: String, of path: String, offered: [String]) {
        let next = offered.filter { holds($0, of: path) != ($0 == id) }
        entries[path] = next.isEmpty ? nil : next.count == offered.count ? .whole : .hunks(Set(next))
    }

    /// As the runtime takes it, in the order the card lists the files.
    func choice(among files: [GitCommitFile]) -> GitCommitChoice {
        var choice = GitCommitChoice(paths: files.map(\.path).filter { entries[$0] != nil })
        for path in choice.paths {
            if case .hunks(let chosen) = entries[path] { choice.parts[path] = chosen.sorted() }
        }
        return choice
    }
}
