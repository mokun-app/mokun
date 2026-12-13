// DesignHandoffPicker.swift
// "Have it built as an app" asks which code project builds the design: the recent
// code folders (the one the Code tab opens first), or a folder the user picks.
// The runtime writes the hand-off into that folder (`prepareDesignHandoff`
// `target`); this is only the choice.

import Foundation

/// One code folder the hand-off can go into.
struct DesignHandoffTarget: Identifiable, Equatable {
    /// Standardized absolute path — also the identity.
    let path: String
    let name: String
    /// `path` with the home folder as `~`.
    let displayPath: String
    /// The folder the Code tab opens now.
    let isCurrent: Bool

    var id: String { path }

    /// The current code folder first, then the recents most recent first;
    /// one row per folder, only folders that still exist.
    static func list(
        recents: [RecentProjectsStore.RecentProject],
        currentPath: String?,
        home: String = NSHomeDirectory(),
        exists: (String) -> Bool = DesignHandoffTarget.isDirectory
    ) -> [DesignHandoffTarget] {
        let current = currentPath.flatMap { $0.isEmpty ? nil : standardized($0) }
        var candidates: [String] = []
        if let current { candidates.append(current) }
        candidates += recents.sorted { $0.lastOpened > $1.lastOpened }.map { standardized($0.path) }
        var seen = Set<String>()
        return candidates.compactMap { path in
            guard seen.insert(path).inserted, exists(path) else { return nil }
            return DesignHandoffTarget(
                path: path,
                name: URL(fileURLWithPath: path).lastPathComponent,
                displayPath: abbreviated(path, home: home),
                isCurrent: path == current
            )
        }
    }

    static func abbreviated(_ path: String, home: String) -> String {
        let home = home.hasSuffix("/") ? String(home.dropLast()) : home
        guard !home.isEmpty else { return path }
        if path == home { return "~" }
        return path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path
    }

    static func standardized(_ path: String) -> String {
        URL(fileURLWithPath: path).standardizedFileURL.path
    }

    static func isDirectory(_ path: String) -> Bool {
        var isDirectory: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && isDirectory.boolValue
    }
}

/// The open picker: for which design, the rows, the highlighted row and the
/// runtime's refusal of the last choice (shown in the window, which stays).
struct DesignHandoffPicker: Identifiable, Equatable {
    let projectId: String
    let targets: [DesignHandoffTarget]
    var selection: String?
    var error: String?

    var id: String { projectId }

    init(projectId: String, targets: [DesignHandoffTarget]) {
        self.projectId = projectId
        self.targets = targets
        selection = targets.first?.path
    }

    var selectedTarget: DesignHandoffTarget? {
        targets.first { $0.path == selection }
    }

    /// Arrow keys: one row up or down, held at the ends.
    mutating func moveSelection(by delta: Int) {
        guard !targets.isEmpty else { return }
        let index = targets.firstIndex { $0.path == selection } ?? (delta > 0 ? -1 : targets.count)
        selection = targets[min(max(index + delta, 0), targets.count - 1)].path
    }
}

/// The hand-off prompt waiting for the Code tab's composer in `target`.
struct DesignCodePrefill: Equatable {
    let text: String
    let target: String
}

extension DesignCodePrefill {
    /// The hand-off prompt in a composer: alone in an empty one, else after
    /// the draft that is already there (separated by a blank line).
    static func merged(_ prompt: String, into draft: String) -> String {
        guard !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return prompt }
        let separator = draft.hasSuffix("\n\n") ? "" : (draft.hasSuffix("\n") ? "\n" : "\n\n")
        return draft + separator + prompt
    }
}
