import Foundation

/// Where a copied page came from, in plain words, and where a click on it leads (the `provenance` chip of
/// the `design.preview` and `canvas.page` bars, the "Copied from" row of a page's history). Worded from the
/// runtime's lineage `source`; a copy never follows its source, so the way back is a plain navigation, and a
/// source that is no longer there leads nowhere. Mirrors Tauri `domain/artifact-provenance.ts`.
struct ArtifactProvenance: Equatable {
    /// Where a click goes; a chat's `page` is nil because a unit source names no single page.
    enum Route: Equatable {
        case chat(projectId: String, sessionId: String, page: String?)
        case design(projectId: String)
        case workspace(path: String, file: String?)
        case library
    }

    /// What the app knows about the places a source may lie in.
    struct World {
        var chatProjectIds: Set<String>
        var designProjectIds: Set<String>
        /// The chat project on screen: a source that names none belongs to it.
        var activeChatProjectId: String?
        /// Whether a folder of the Mac is still there.
        var folderExists: (String) -> Bool
    }

    /// What the chip says: where the page came from, that the other side is newer or changed, or that the source is gone.
    enum State: Equatable {
        case from, newer, changed, gone
    }

    /// "From your chat “Pitch Q4”" or "Newer version in “Pitch Q4” · View", with what is wrong with the source appended.
    let text: String
    /// Nil: nothing to open (the source is gone).
    let route: Route?
    var state: State = .from

    /// "From your chat “X”" or, for the start of a page's history, "Copied from your chat “X”".
    static func text(for source: ArtifactLineage.Source, copied: Bool = false) -> String {
        let name = Self.name(of: source)
        switch source.kind {
        case "chat":
            return copied
                ? name.map { String(localized: "Copied from your chat “\($0)”") } ?? String(localized: "Copied from your chat")
                : name.map { String(localized: "From your chat “\($0)”") } ?? String(localized: "From your chat")
        case "design":
            return copied
                ? name.map { String(localized: "Copied from the design “\($0)”") } ?? String(localized: "Copied from the design")
                : name.map { String(localized: "From the design “\($0)”") } ?? String(localized: "From the design")
        case "workspace":
            return copied
                ? name.map { String(localized: "Copied from your app “\($0)”") } ?? String(localized: "Copied from your app")
                : name.map { String(localized: "From your app “\($0)”") } ?? String(localized: "From your app")
        default:
            return copied ? String(localized: "Copied from the library") : String(localized: "From the library")
        }
    }

    /// The name the wording quotes: the chat page's or design's title, the workspace's folder.
    static func name(of source: ArtifactLineage.Source) -> String? {
        switch source.kind {
        case "workspace":
            return source.path.map { URL(fileURLWithPath: $0).lastPathComponent }?.nilIfEmpty ?? source.title
        case "library":
            return nil
        default:
            return source.title
        }
    }

    /// The chip of a copy: where it came from, or that its source is newer (`facts.sourceNewer`) or gone;
    /// its words, and where it leads (nil: nowhere).
    static func make(_ lineage: ArtifactLineage, facts: ArtifactLineageFacts? = nil, world: World) -> ArtifactProvenance {
        let text = text(for: lineage.source)
        if facts?.sourceGone != true, let route = route(of: lineage.source, world: world) {
            if facts?.sourceNewer != nil {
                return ArtifactProvenance(text: newerText(for: lineage.source), route: route, state: .newer)
            }
            return ArtifactProvenance(text: text, route: route)
        }
        return ArtifactProvenance(text: String(localized: "\(text) (no longer available)"), route: nil, state: .gone)
    }

    /// The chip of a page: a copy's (`make`), or, for a source page, the quiet one that says a copy changed;
    /// nil for a page with neither.
    static func chip(lineage: ArtifactLineage?, facts: ArtifactLineageFacts?, world: World) -> ArtifactProvenance? {
        if let lineage { return make(lineage, facts: facts, world: world) }
        guard let facts else { return nil }
        for copy in facts.copiesNewer.sorted(by: { $0.modifiedAt > $1.modifiedAt }) {
            guard let route = route(of: copy.target, world: world) else { continue }
            let text: String
            switch copy.target.kind {
            case "design": text = String(localized: "Changed in Design · View")
            case "library": text = String(localized: "Changed in the library · View")
            default: text = String(localized: "Changed in your app · View")
            }
            return ArtifactProvenance(text: text, route: route, state: .changed)
        }
        return nil
    }

    /// "Newer version in “X” · View": the source of a copy changed after the copy was taken.
    static func newerText(for source: ArtifactLineage.Source) -> String {
        if source.kind == "library" { return String(localized: "Newer version in the library · View") }
        guard let name = name(of: source) else { return String(localized: "Newer version available · View") }
        return String(localized: "Newer version in “\(name)” · View")
    }

    private static func route(of target: ArtifactLineage.Target, world: World) -> Route? {
        switch target.kind {
        case "design":
            guard let projectId = target.projectId, world.designProjectIds.contains(projectId) else { return nil }
            return .design(projectId: projectId)
        case "library":
            return .library
        case "code":
            guard let path = target.path, world.folderExists(path) else { return nil }
            return .workspace(path: path, file: nil)
        default:
            return nil
        }
    }

    private static func route(of source: ArtifactLineage.Source, world: World) -> Route? {
        switch source.kind {
        case "chat":
            guard let projectId = source.projectId ?? world.activeChatProjectId, let sessionId = source.sessionId,
                  world.chatProjectIds.contains(projectId) else { return nil }
            // A unit folder names no page; the chat opens without a pin.
            let page = source.ref.flatMap { $0.split(separator: "/").last.map(String.init)?.contains(".") == true ? $0 : nil }
            return .chat(projectId: projectId, sessionId: sessionId, page: page)
        case "design":
            guard let projectId = source.projectId, world.designProjectIds.contains(projectId) else { return nil }
            return .design(projectId: projectId)
        case "workspace":
            guard let path = source.path, world.folderExists(path) else { return nil }
            return .workspace(path: path, file: source.ref)
        case "library":
            return .library
        default:
            return nil
        }
    }
}
