import MokunGUIKit
import Foundation

struct InspectorArtifact: Identifiable, Hashable {
    enum Origin: String, Hashable {
        case generated
        case uploaded

        var label: String {
            switch self {
            case .generated: return String(localized: "Generated")
            case .uploaded: return String(localized: "Uploaded")
            }
        }
    }

    typealias Kind = ArtifactFileKind

    let id: String
    let path: String
    let source: String
    let origin: Origin
    var sourceMessageId: String? = nil
    /// Runtime ref (`artifacts/…`, `skill_output/…`, `uploads/…`, `library/…`)
    /// when the file lives in the chat's folder or the project library.
    var ref: String? = nil
    /// A library entry: where it came from, as the runtime states it.
    var libraryOrigin: LibraryOrigin? = nil
    /// The runtime can open this page in the Design tab (`listChatFiles` `canOpenInDesign`).
    var canOpenInDesign = false
    /// Where the file was copied from (`listChatFiles` `lineage`); nil when it is no copy.
    var lineage: ArtifactLineage? = nil
    /// Whether the copy's source changed or vanished, or its copies changed (`listChatFiles` `lineageFacts`).
    var lineageFacts: ArtifactLineageFacts? = nil
    /// The chat that kept it (kept files only).
    var keptBySessionId: String? = nil
    /// The ref a kept file had in its chat (`artifacts/…`), which earlier messages still name.
    var keptFrom: String? = nil
    /// Every chat of the project knows this file (the runtime's `inContext`).
    var inContext = false

    var url: URL { URL(fileURLWithPath: path) }
    /// Lives in the project (`library/…`): kept by a chat, or handed over by a design.
    var isKept: Bool { ref?.hasPrefix(ChatFileRoots.libraryFolder + "/") == true }
    /// Session artifacts and skill output can be kept in the project.
    var canKeep: Bool {
        guard let ref else { return false }
        return ref.hasPrefix("artifacts/") || ref.hasPrefix("skill_output/")
    }

    /// `library/<top>` — what deleting a kept file removes (the whole folder).
    var keptUnit: String? {
        guard isKept, let ref else { return nil }
        let segments = ref.split(separator: "/")
        return segments.count >= 2 ? "library/\(segments[1])" : nil
    }
    /// The folder name a delete names (`library/<name>`), else the file name.
    var keptEntryName: String {
        keptUnit.map { String($0.dropFirst("library/".count)) } ?? displayName
    }
    /// The runtime listing's facts about this file (`ref` is set by the caller).
    mutating func apply(_ file: ChatFileEntry) {
        libraryOrigin = file.origin
        canOpenInDesign = file.canOpenInDesign
        lineage = file.lineage
        lineageFacts = file.lineageFacts
        keptBySessionId = file.isKept ? file.sourceSessionId : nil
        keptFrom = file.keptFrom
        inContext = file.inContext
    }

    var displayName: String { url.lastPathComponent.nilIfEmpty ?? path }
    var metadata: ArtifactMetadata? { ArtifactMetadata.load(for: url) }

    var friendlyPath: String {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        if path.hasPrefix(home) { return "~" + path.dropFirst(home.count) }
        return path
    }

    /// By extension; only a path with no known extension asks the disk whether it is a folder.
    var kind: Kind {
        let byExtension = Kind.forExtension(url.pathExtension)
        guard byExtension == .unknown else { return byExtension }
        var isDirectory: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && isDirectory.boolValue
            ? .folder : .unknown
    }

    var sizeLabel: String { Self.sizeLabel(of: url) }

    /// Reads the disk; list rows resolve it off the main thread, not in `body`. Empty when the file is not on this disk.
    nonisolated static func sizeLabel(of url: URL) -> String {
        guard let values = try? url.resourceValues(forKeys: [.fileSizeKey]), let bytes = values.fileSize else {
            return ""
        }
        return Self.fileSizeFormatter.string(fromByteCount: Int64(bytes))
    }

    private nonisolated(unsafe) static let fileSizeFormatter: ByteCountFormatter = {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter
    }()
}

struct ArtifactMetadata: Decodable {
    struct Version: Decodable {
        let id: String
        let path: String
        let createdAt: String
        let bytes: Int?
        let reason: String?
    }

    struct Quality: Decodable {
        struct Check: Decodable {
            let id: String
            let label: String
            let status: String
            let message: String
        }

        let score: Int
        let summary: String
        let checks: [Check]

        var issueCount: Int {
            checks.filter { $0.status == "warn" || $0.status == "fail" }.count
        }
    }

    let title: String
    let template: String
    let updatedAt: String
    let localStorageKey: String?
    let versions: [Version]
    let quality: Quality?
    var updatedLabel: String {
        guard let date = Self.isoFormatter.date(from: updatedAt) else { return updatedAt }
        return date.formatted(date: .abbreviated, time: .shortened)
    }

    private nonisolated(unsafe) static let isoFormatter = ISO8601DateFormatter()

    static func manifestURL(for artifactURL: URL) -> URL {
        artifactURL
            .deletingLastPathComponent()
            .appendingPathComponent(".mokun", isDirectory: true)
            .appendingPathComponent("\(artifactURL.lastPathComponent).artifact.json")
    }

    static func load(for artifactURL: URL) -> ArtifactMetadata? {
        guard let data = try? Data(contentsOf: manifestURL(for: artifactURL)) else { return nil }
        return try? JSONDecoder().decode(ArtifactMetadata.self, from: data)
    }
}

/// Whether a page opens in the whiteboard editor, decided as the runtime does (`artifact-manifest.ts`): a readable
/// record says so by `spec.kind`. Without one the board's sidecar decides; where there is no record at all the page
/// must hold the board too. A board taken for a plain page could be saved over.
enum ArtifactBoardEvidence {
    static func isWhiteboard(_ artifactURL: URL) -> Bool {
        let manifest = ArtifactMetadata.manifestURL(for: artifactURL)
        let hasRecord = FileManager.default.fileExists(atPath: manifest.path)
        if hasRecord, let record = object(try? Data(contentsOf: manifest)) {
            return (record["spec"] as? [String: Any])?["kind"] as? String == "whiteboard"
        }
        let sidecar = manifest.deletingLastPathComponent()
            .appendingPathComponent("specs", isDirectory: true)
            .appendingPathComponent("\(artifactURL.lastPathComponent).whiteboard.json")
        guard FileManager.default.fileExists(atPath: sidecar.path) else { return false }
        return hasRecord || pageHoldsBoard(artifactURL)
    }

    /// The board a whiteboard file carries in itself (`readWhiteboardDocument`).
    private static func pageHoldsBoard(_ artifactURL: URL) -> Bool {
        guard let page = try? String(contentsOf: artifactURL, encoding: .utf8),
              let marker = page.range(of: "id=\"mokun-whiteboard-data\""),
              let open = page.range(of: ">", range: marker.upperBound..<page.endIndex),
              let close = page.range(of: "</script>", range: open.upperBound..<page.endIndex) else { return false }
        return object(Data(page[open.upperBound..<close.lowerBound].utf8))?["spec"] is [String: Any]
    }

    private static func object(_ data: Data?) -> [String: Any]? {
        data.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
    }
}

extension InspectorArtifact.Kind {
    var label: String {
        switch self {
        case .image:        return String(localized: "Image")
        case .pdf:          return "PDF"
        case .html:         return "HTML"
        case .text:         return String(localized: "Text")
        case .code:         return String(localized: "Code")
        case .spreadsheet:  return String(localized: "Spreadsheet")
        case .presentation: return String(localized: "Presentation")
        case .document:     return String(localized: "Document")
        case .archive:      return String(localized: "Archive")
        case .audio:        return String(localized: "Audio")
        case .video:        return String(localized: "Video")
        case .data:         return String(localized: "Data")
        case .folder:       return String(localized: "Folder")
        case .unknown:      return String(localized: "File")
        }
    }
}
