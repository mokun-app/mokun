import MokunGUIKit
import Foundation

struct WorkspaceFileNode: Identifiable, Hashable {
    let id: String
    let name: String
    let relativePath: String
    let isDirectory: Bool
    var children: [WorkspaceFileNode]?
    var childrenLoaded: Bool

    init(
        id: String,
        name: String,
        relativePath: String,
        isDirectory: Bool,
        children: [WorkspaceFileNode]? = nil,
        childrenLoaded: Bool = false
    ) {
        self.id = id
        self.name = name
        self.relativePath = relativePath
        self.isDirectory = isDirectory
        self.children = children
        self.childrenLoaded = childrenLoaded
    }
}

enum WorkspaceFileTreeBuilder {
    static func listImmediateChildren(workspaceRoot: String, relativePath: String) -> [WorkspaceFileNode] {
        guard let absPath = absolutePath(
            workspaceRoot: workspaceRoot,
            relativePath: relativePath
        ) else { return [] }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: absPath, isDirectory: &isDir), isDir.boolValue else {
            return []
        }

        let entries: [URL]
        do {
            entries = try FileManager.default.contentsOfDirectory(
                at: URL(fileURLWithPath: absPath, isDirectory: true),
                includingPropertiesForKeys: [.isDirectoryKey, .isHiddenKey],
                options: []
            )
        } catch {
            return []
        }

        return entries
            .filter { !hiddenEntryNames.contains($0.lastPathComponent) }
            .map { url -> WorkspaceFileNode in
                let name = url.lastPathComponent
                let childRel = relativePath.isEmpty ? name : "\(relativePath)/\(name)"
                let isDirectory = (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
                return WorkspaceFileNode(
                    id: childRel,
                    name: name,
                    relativePath: childRel,
                    isDirectory: isDirectory,
                    children: isDirectory ? [] : nil,
                    childrenLoaded: !isDirectory
                )
            }
            .sorted { lhs, rhs in
                if lhs.isDirectory != rhs.isDirectory { return lhs.isDirectory && !rhs.isDirectory }
                return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
            }
    }

    /// Never shown: git internals (the Changes tab owns git) and Finder litter.
    static let hiddenEntryNames: Set<String> = [".git", ".DS_Store"]

    static func loadChildren(workspaceRoot: String, for node: WorkspaceFileNode) -> WorkspaceFileNode {
        guard node.isDirectory else { return node }
        let children = listImmediateChildren(workspaceRoot: workspaceRoot, relativePath: node.relativePath)
        var updated = node
        updated.children = children
        updated.childrenLoaded = true
        return updated
    }

    static func rootNode(workspaceRoot: String) -> WorkspaceFileNode? {
        let url = URL(fileURLWithPath: workspaceRoot, isDirectory: true)
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else {
            return nil
        }
        let children = listImmediateChildren(workspaceRoot: workspaceRoot, relativePath: "")
        return WorkspaceFileNode(
            id: "",
            name: url.lastPathComponent,
            relativePath: "",
            isDirectory: true,
            children: children,
            childrenLoaded: true
        )
    }

    /// Resolves a workspace-relative path, or nil when it escapes the workspace.
    ///
    /// Relative paths reach us from the runtime (tool results, project maps), not
    /// just from the file tree — `../../` in one of those must not become a real
    /// open/read/write. Returning nil forces every caller to decide, instead of
    /// handing out a path outside the sandbox.
    static func absolutePath(workspaceRoot: String, relativePath: String) -> String? {
        let rootPath = URL(fileURLWithPath: workspaceRoot, isDirectory: true)
            .standardizedFileURL.path
        if relativePath.isEmpty { return rootPath }
        let joined = (workspaceRoot as NSString).appendingPathComponent(relativePath)
        let resolved = URL(fileURLWithPath: joined).standardizedFileURL.path
        guard resolved == rootPath || resolved.hasPrefix(rootPath + "/") else { return nil }
        // A symlink inside the workspace that points out of it is not inside it.
        let realRoot = URL(fileURLWithPath: rootPath).resolvingSymlinksInPath().path
        let real = URL(fileURLWithPath: resolved).resolvingSymlinksInPath().path
        guard real == realRoot || real.hasPrefix(realRoot + "/") else { return nil }
        return resolved
    }

    static func fileIcon(for fileName: String) -> String {
        ArtifactFileKind.glyph(forFileName: fileName)
    }

    /// Kinds the editor renders instead of editing as text.
    static func isImageFile(_ path: String) -> Bool {
        ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "heic", "tiff", "tif", "avif", "svg"]
            .contains((path as NSString).pathExtension.lowercased())
    }

    static func isMarkdownFile(_ path: String) -> Bool {
        ["md", "markdown", "mdx"].contains((path as NSString).pathExtension.lowercased())
    }

    static func language(for relativePath: String) -> String {
        let ext = (relativePath as NSString).pathExtension.lowercased()
        switch ext {
        case "swift": return "swift"
        case "ts": return "typescript"
        case "tsx": return "typescript"
        case "js", "jsx", "mjs", "cjs": return "javascript"
        case "py": return "python"
        case "rs": return "rust"
        case "go": return "go"
        case "java": return "java"
        case "kt": return "kotlin"
        case "rb": return "ruby"
        case "php": return "php"
        case "cs": return "csharp"
        case "css": return "css"
        case "scss": return "scss"
        case "html", "htm": return "html"
        case "json": return "json"
        case "yaml", "yml": return "yaml"
        case "toml": return "toml"
        case "xml": return "xml"
        case "sql": return "sql"
        case "sh", "bash", "zsh": return "bash"
        case "md": return "markdown"
        case "dockerfile": return "dockerfile"
        default:
            if (relativePath as NSString).lastPathComponent.lowercased() == "dockerfile" { return "dockerfile" }
            if (relativePath as NSString).lastPathComponent.lowercased() == "makefile" { return "bash" }
            return "plaintext"
        }
    }

    static func isLikelyTextFile(at absolutePath: String) -> Bool {
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: absolutePath, isDirectory: &isDir), !isDir.boolValue else {
            return false
        }
        if let attrs = try? FileManager.default.attributesOfItem(atPath: absolutePath),
           let size = attrs[.size] as? NSNumber,
           size.intValue > 2_000_000 {
            return false
        }
        if let handle = FileHandle(forReadingAtPath: absolutePath) {
            defer { try? handle.close() }
            let sample = handle.readData(ofLength: 8192)
            if sample.contains(0) { return false }
        }
        return true
    }
}

func workspaceHasGitRepository(at workspaceRoot: String?) -> Bool {
    guard let workspaceRoot, !workspaceRoot.isEmpty else { return false }
    var isDirectory: ObjCBool = false
    let gitPath = (workspaceRoot as NSString).appendingPathComponent(".git")
    return FileManager.default.fileExists(atPath: gitPath, isDirectory: &isDirectory)
}
