import Foundation
import SwiftUI

/// One visible line of the explorer tree.
struct ExplorerRow: Identifiable, Equatable {
    let node: WorkspaceFileNode
    let depth: Int
    let isExpanded: Bool

    var id: String { node.relativePath }
}

/// The inline text field the explorer is showing, if any.
enum ExplorerInlineEdit: Equatable {
    case newFile(parent: String)
    case newFolder(parent: String)
    case rename(path: String)

    /// Folder the new entry goes into (rename: the subject's folder).
    var parent: String {
        switch self {
        case .newFile(let parent), .newFolder(let parent): return parent
        case .rename(let path): return ExplorerTreeModel.parentPath(of: path)
        }
    }
}

/// Pure explorer logic: tree flattening, path algebra, git roll-up, name
/// validation, keyboard navigation. No I/O — the store feeds it listings.
enum ExplorerTreeModel {
    // MARK: - Tree

    /// Depth-first visible rows. `children` is keyed by directory path ("" = root).
    static func flatten(children: [String: [WorkspaceFileNode]], expanded: Set<String>) -> [ExplorerRow] {
        var rows: [ExplorerRow] = []
        func visit(_ dir: String, depth: Int) {
            for node in children[dir] ?? [] {
                let open = node.isDirectory && expanded.contains(node.relativePath)
                rows.append(ExplorerRow(node: node, depth: depth, isExpanded: open))
                if open { visit(node.relativePath, depth: depth + 1) }
            }
        }
        visit("", depth: 0)
        return rows
    }

    /// Row index after which an inline "new entry" field appears, or -1 for
    /// the top of the root. The field sits at the top of the parent's children.
    static func insertionIndex(forNewEntryIn parent: String, rows: [ExplorerRow]) -> Int {
        guard !parent.isEmpty else { return -1 }
        return rows.firstIndex { $0.id == parent } ?? -1
    }

    // MARK: - Paths

    static func parentPath(of path: String) -> String {
        guard let slash = path.lastIndex(of: "/") else { return "" }
        return String(path[..<slash])
    }

    static func name(of path: String) -> String {
        guard let slash = path.lastIndex(of: "/") else { return path }
        return String(path[path.index(after: slash)...])
    }

    static func join(_ parent: String, _ name: String) -> String {
        parent.isEmpty ? name : "\(parent)/\(name)"
    }

    /// Every ancestor directory of `path`, outermost first ("" excluded).
    static func ancestors(of path: String) -> [String] {
        var result: [String] = []
        var current = parentPath(of: path)
        while !current.isEmpty {
            result.insert(current, at: 0)
            current = parentPath(of: current)
        }
        return result
    }

    /// `absolute` as a path relative to `root`; nil when it lies outside it (or is the root).
    static func relativePath(of absolute: String, under root: String) -> String? {
        let base = URL(fileURLWithPath: root).resolvingSymlinksInPath().path
        let path = URL(fileURLWithPath: absolute).resolvingSymlinksInPath().path
        guard path.hasPrefix(base + "/") else { return nil }
        return String(path.dropFirst(base.count + 1))
    }

    static func isSameOrDescendant(_ path: String, of ancestor: String) -> Bool {
        ancestor.isEmpty || path == ancestor || path.hasPrefix(ancestor + "/")
    }

    /// Where `path` lives after `from` moved to `to` (itself or anything below
    /// it); nil when it is unaffected.
    static func remap(_ path: String, from: String, to: String) -> String? {
        if path == from { return to }
        guard path.hasPrefix(from + "/") else { return nil }
        return to + path.dropFirst(from.count)
    }

    /// Folder a drop onto `node` lands in: the folder itself, or a file's folder.
    static func dropFolder(for node: WorkspaceFileNode?) -> String {
        guard let node else { return "" }
        return node.isDirectory ? node.relativePath : parentPath(of: node.relativePath)
    }

    /// Destination of moving `source` into `folder`; nil when it is a no-op or
    /// would put a folder inside itself.
    static func moveDestination(of source: String, into folder: String) -> String? {
        if parentPath(of: source) == folder { return nil }
        if isSameOrDescendant(folder, of: source) { return nil }
        return join(folder, name(of: source))
    }

    /// UTF-16 range of the name without its extension — what rename pre-selects.
    static func renameSelection(for name: String) -> NSRange {
        let ns = name as NSString
        let dot = ns.range(of: ".", options: .backwards)
        if dot.location != NSNotFound, dot.location > 0 {
            return NSRange(location: 0, length: dot.location)
        }
        return NSRange(location: 0, length: ns.length)
    }

    // MARK: - Validation

    /// Error message for a proposed entry name, or nil when it is acceptable.
    /// `siblings` are the names already in the target folder; `current` is the
    /// subject's own name on rename (case-only renames are allowed).
    static func validateName(_ raw: String, siblings: [String], current: String? = nil) -> String? {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty { return String(localized: "A name is required.") }
        if name == "." || name == ".." { return String(localized: "“\(name)” is not a valid name.") }
        if name.hasPrefix("/") || name.hasSuffix("/") { return String(localized: "A name cannot start or end with “/”.") }
        if name.split(separator: "/", omittingEmptySubsequences: false).contains(where: { $0.isEmpty || $0 == ".." || $0 == "." }) {
            return String(localized: "“\(name)” is not a valid path.")
        }
        if name.contains(":") { return String(localized: "A name cannot contain “:”.") }
        let firstSegment = name.split(separator: "/").first.map(String.init) ?? name
        if let current, current.caseInsensitiveCompare(firstSegment) == .orderedSame { return nil }
        if siblings.contains(where: { $0.caseInsensitiveCompare(firstSegment) == .orderedSame }),
           !name.contains("/") {
            return String(localized: "“\(firstSegment)” already exists here.")
        }
        return nil
    }

    // MARK: - Keyboard

    static func index(of path: String?, in rows: [ExplorerRow]) -> Int? {
        guard let path else { return nil }
        return rows.firstIndex { $0.id == path }
    }

    /// Row `delta` steps away from the selection (clamped). No selection starts
    /// at the first or last row.
    static func moved(from selection: String?, by delta: Int, in rows: [ExplorerRow]) -> String? {
        guard !rows.isEmpty else { return nil }
        guard let current = index(of: selection, in: rows) else {
            return delta >= 0 ? rows.first?.id : rows.last?.id
        }
        return rows[min(max(0, current + delta), rows.count - 1)].id
    }

    /// Next row after `selection` whose name starts with `prefix`, wrapping.
    static func typeAheadMatch(prefix: String, after selection: String?, in rows: [ExplorerRow]) -> String? {
        let needle = prefix.lowercased()
        guard !needle.isEmpty, !rows.isEmpty else { return nil }
        let start = (index(of: selection, in: rows) ?? -1)
        // A one-character prefix steps to the NEXT match; a growing prefix
        // refines in place (the current row may still match).
        let offset = needle.count == 1 ? 1 : 0
        for step in 0..<rows.count {
            let candidate = rows[(start + offset + step + rows.count) % rows.count]
            if candidate.node.name.lowercased().hasPrefix(needle) { return candidate.id }
        }
        return nil
    }
}

/// What a key press in the focused explorer tree means.
enum ExplorerKeyCommand: Equatable {
    case move(Int)
    case edge(last: Bool)
    case expandOrDescend
    case collapseOrAscend
    case openPinned
    case preview
    case delete
    case rename
    case typeAhead(String)

    /// NSF2FunctionKey — what AppKit reports for F2.
    static let f2 = "\u{F705}"

    /// Return opens, Space previews, ⌘⌫ / ⌦ delete, F2 renames, letters jump.
    static func resolve(key: KeyEquivalent, modifiers: EventModifiers, characters: String) -> ExplorerKeyCommand? {
        let command = modifiers.contains(.command)
        switch key {
        case .downArrow: return .move(1)
        case .upArrow: return .move(-1)
        case .rightArrow: return .expandOrDescend
        case .leftArrow: return .collapseOrAscend
        case .home: return .edge(last: false)
        case .end: return .edge(last: true)
        case .return: return .openPinned
        case .space: return .preview
        case .deleteForward: return .delete
        case .delete: return command ? .delete : nil
        default: break
        }
        if characters == f2 { return .rename }
        if command || modifiers.contains(.control) { return nil }
        guard characters.count == 1, let scalar = characters.unicodeScalars.first,
              CharacterSet.alphanumerics.contains(scalar) || characters == "." || characters == "_"
        else { return nil }
        return .typeAhead(characters)
    }
}
