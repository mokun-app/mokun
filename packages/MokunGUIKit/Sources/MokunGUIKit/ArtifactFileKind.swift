import Foundation

/// The family of a file, by its extension alone (no disk access): the one
/// table every client reads for a file's kind and glyph, and the input of
/// the renderer table (`CanvasRenderer`).
public enum ArtifactFileKind: String, Hashable, Sendable {
    case image
    case pdf
    case html
    case text
    case code
    case spreadsheet
    case presentation
    case document
    case archive
    case audio
    case video
    case data
    case folder
    case unknown

    public static func forExtension(_ pathExtension: String) -> ArtifactFileKind {
        switch pathExtension.lowercased() {
        case "png", "jpg", "jpeg", "gif", "heic", "heif", "tiff", "tif", "webp", "bmp", "ico", "avif", "raw":
            return .image
        case "pdf":
            return .pdf
        case "html", "htm", "xhtml":
            return .html
        case "pptx", "ppt", "pptm", "potx", "odp", "key":
            return .presentation
        case "xlsx", "xls", "xlsm", "xltx", "ods", "numbers", "csv":
            return .spreadsheet
        case "docx", "doc", "docm", "dotx", "odt", "rtf", "pages", "epub", "mobi":
            return .document
        case "zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "dmg", "iso":
            return .archive
        case "mp3", "wav", "aac", "flac", "ogg", "m4a", "wma", "opus", "aiff":
            return .audio
        case "mp4", "mov", "avi", "mkv", "webm", "m4v", "flv", "wmv", "ogv":
            return .video
        case "db", "sqlite", "sqlite3", "parquet", "arrow", "feather", "pkl", "npy", "npz", "hdf5", "h5",
             "json", "jsonl", "ndjson", "xml":
            return .data
        case "txt", "log", "md", "markdown", "rst", "adoc", "tex":
            return .text
        case "swift", "ts", "tsx", "js", "jsx", "mjs", "cjs",
             "py", "pyw", "ipynb", "rb", "go", "rs",
             "c", "h", "cc", "cpp", "cxx", "hpp",
             "java", "kt", "kts", "cs", "vb", "fs",
             "php", "lua", "r", "dart", "ex", "exs", "erl", "hs", "ml", "clj", "zig",
             "sh", "zsh", "bash", "fish", "ps1",
             "css", "scss", "sass", "less",
             "sql", "graphql", "gql", "proto",
             "yaml", "yml", "toml", "ini", "cfg", "env",
             "dockerfile", "tf", "hcl":
            return .code
        default:
            return .unknown
        }
    }

    /// Kind of the file a path names.
    public static func forPath(_ path: String) -> ArtifactFileKind {
        forExtension((path as NSString).pathExtension)
    }

    /// SF Symbol of the family.
    public var icon: String {
        switch self {
        case .image:        return "photo"
        case .pdf:          return "doc.richtext"
        case .html:         return "safari"
        case .text:         return "doc.text"
        case .code:         return "chevron.left.forwardslash.chevron.right"
        case .spreadsheet:  return "tablecells"
        case .presentation: return "rectangle.on.rectangle"
        case .document:     return "doc.text.fill"
        case .archive:      return "archivebox"
        case .audio:        return "waveform"
        case .video:        return "film"
        case .data:         return "cylinder"
        case .folder:       return "folder"
        case .unknown:      return "doc"
        }
    }

    /// The glyph of one file by its name: special names and extensions first
    /// (Dockerfile, Makefile, dotfiles, lockfiles, Xcode and config types),
    /// then the family glyph; a name nothing recognises is a plain document.
    public static func glyph(forFileName fileName: String) -> String {
        let lower = fileName.lowercased()
        if lower == "dockerfile" || lower.hasPrefix("dockerfile.") { return "shippingbox" }
        if lower == "makefile" || lower == "gnumakefile" { return "hammer" }
        if lower == "package.json" || lower == "cargo.toml" || lower == "package.swift" { return "shippingbox" }
        if lower.hasPrefix(".env") { return "key" }
        if lower.hasPrefix(".git") { return "arrow.triangle.branch" }
        if lower == "license" || lower.hasPrefix("license.") { return "checkmark.seal" }
        switch (fileName as NSString).pathExtension.lowercased() {
        case "swift": return "swift"
        case "ts", "tsx", "js", "jsx", "mjs", "cjs": return "curlybraces"
        case "json", "yaml", "yml", "toml", "xml", "plist", "xcstrings", "pbxproj", "ini", "cfg":
            return "doc.text"
        case "md", "mdx", "txt", "rst": return "doc.plaintext"
        case "svg": return "photo"
        case "html", "htm": return "globe"
        case "css", "scss", "sass", "less": return "paintbrush"
        case "py", "rb", "php", "java", "kt", "cs", "c", "h", "cpp", "hpp", "m", "mm", "lua":
            return "chevron.left.forwardslash.chevron.right"
        case "rs": return "gearshape.2"
        case "go": return "g.circle"
        case "sh", "bash", "zsh", "fish", "ps1": return "terminal"
        case "sql", "db", "sqlite": return "cylinder.split.1x2"
        case "zip", "gz", "tgz", "tar", "rar", "7z": return "doc.zipper"
        case "mp4", "mov", "webm", "mp3", "wav", "m4a": return "play.rectangle"
        case "lock": return "lock"
        default: return forPath(fileName).icon
        }
    }
}
