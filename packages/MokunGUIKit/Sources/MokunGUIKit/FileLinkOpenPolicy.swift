import Foundation

/// What the file system says about a link target. The caller reads it (the
/// policy stays pure); `resolvedPath` is the target with symlinks followed.
public struct FileLinkFacts: Equatable, Sendable {
    public var resolvedPath: String
    public var isExecutable: Bool
    /// A directory, which includes every bundle (`.app`, `.pkg`, `.workflow`, ...).
    public var isDirectory: Bool

    public init(resolvedPath: String, isExecutable: Bool, isDirectory: Bool) {
        self.resolvedPath = resolvedPath
        self.isExecutable = isExecutable
        self.isDirectory = isDirectory
    }
}

/// Whether a `file:` link written by the model may be opened or only revealed.
/// A link is text the model produced (it can quote a fetched page), so the
/// default is Finder; opening is an allowlist of document types inside the
/// folders the chat may touch. Mirrors the Tauri client, which re-validates the
/// path against its managed roots before it opens anything.
public enum FileLinkOpenPolicy {
    public enum Disposition: Equatable, Sendable {
        /// Documents the default app shows without running anything.
        case openWithSystem
        /// Text and source Mokun shows in its own viewer; no other app gets it,
        /// because the default app of a script type may run it.
        case openInApp
        case reveal
    }

    /// Open with the default app of the system.
    public static let systemExtensions: Set<String> = [
        "png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff", "bmp", "ico",
        "pdf", "txt", "md", "markdown", "rtf", "csv", "tsv", "json",
        "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "pages", "numbers", "key",
        "mp3", "m4a", "wav", "aac", "flac", "aiff", "ogg", "mp4", "mov", "m4v", "webm",
    ]

    /// Open in Mokun only (editor, Canvas); the system never launches these.
    public static let inAppExtensions: Set<String> = [
        "html", "htm", "ts", "tsx", "js", "jsx", "mjs", "cjs", "css", "scss", "swift", "kt", "java", "go", "rs",
        "c", "h", "cpp", "hpp", "cs", "php", "sql", "yaml", "yml", "toml", "xml", "ini", "cfg", "conf", "log",
        "py", "rb", "pl", "sh", "zsh", "bash", "lua", "r", "vue", "svelte", "svg",
    ]

    /// `roots`: the folders links may point into; nil leaves the folder check
    /// to the caller. The type is read from the resolved target, never from the
    /// link's own name, so a symlink cannot borrow a document extension.
    /// Files, bundles, extensionless names and executables reveal.
    public static func disposition(path: String, facts: FileLinkFacts, roots: [String]?) -> Disposition {
        guard !facts.isDirectory, !facts.isExecutable else { return .reveal }
        if let roots, !roots.contains(where: { isInside(facts.resolvedPath, root: $0) }) { return .reveal }
        let ext = (facts.resolvedPath as NSString).pathExtension.lowercased()
        if systemExtensions.contains(ext) { return .openWithSystem }
        if inAppExtensions.contains(ext) { return .openInApp }
        return .reveal
    }

    /// True when `ext` is shown by Mokun itself (a script revealed for its executable bit still opens as text).
    public static func isInAppText(path: String) -> Bool {
        inAppExtensions.contains((path as NSString).pathExtension.lowercased())
    }

    static func isInside(_ path: String, root: String) -> Bool {
        let base = (root as NSString).standardizingPath
        guard base.count > 1 else { return false }
        let target = (path as NSString).standardizingPath
        return target == base || target.hasPrefix(base.hasSuffix("/") ? base : base + "/")
    }
}
