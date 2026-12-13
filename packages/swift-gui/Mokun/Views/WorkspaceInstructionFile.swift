import Foundation

/// First-found instruction file at a workspace root. Same candidate order as
/// runtime `PROJECT_FILE_CANDIDATES` in `project-instructions.ts` — presentation
/// only; the runtime still owns what is injected.
enum WorkspaceInstructionFile {
    static let candidates = ["AGENTS.md", "CLAUDE.md", ".cursorrules", "mokun.md"]

    static func presentName(
        at rootPath: String,
        fileExists: (String) -> Bool = { FileManager.default.fileExists(atPath: $0) }
    ) -> String? {
        guard !rootPath.isEmpty else { return nil }
        let root = URL(fileURLWithPath: rootPath, isDirectory: true)
        for name in candidates {
            if fileExists(root.appendingPathComponent(name).path) { return name }
        }
        return nil
    }
}

extension WorkspaceInstructionFile {
    /// How much of the file a read-only preview shows. @provenance cap
    static let previewByteLimit = 16 * 1024

    /// The start of the instruction file `name` at `rootPath`, and whether the file goes on; nil when it cannot be read.
    static func preview(at rootPath: String, name: String, limit: Int = previewByteLimit) -> (text: String, isCut: Bool)? {
        let url = URL(fileURLWithPath: rootPath, isDirectory: true).appendingPathComponent(name)
        guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? handle.close() }
        guard let data = try? handle.read(upToCount: limit + 1) else { return nil }
        let isCut = data.count > limit
        let text = String(decoding: data.prefix(limit), as: UTF8.self)
        return (text, isCut)
    }
}
