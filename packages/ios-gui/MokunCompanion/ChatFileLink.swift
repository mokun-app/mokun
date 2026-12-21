import MokunGUIKit
import SwiftUI

/// Where a file a chat names opens on the phone: the ref the runtime's artifact route serves for it.
/// A relative path resolves against a base ref — the chat's own folder (""), a code chat's working
/// folder (`@fs/<root>`), or the folder of the markdown file that links it. The runtime's preview
/// gate decides what may load; this only builds the address.
enum ChatFileLink {
    private static let fsArea = "@fs"

    /// The ref of a `file:` link or of a link without a scheme; nil for every other link and for a bare `#anchor`.
    /// A `#L12` line anchor is dropped: the preview shows the whole file.
    static func ref(for url: URL, base: String) -> String? {
        if url.isFileURL { return url.path.isEmpty ? nil : DesignPreviewRoute.fileRef(path: url.path) }
        guard url.scheme == nil else { return nil }
        return ref(forPath: url.path, base: base)
    }

    /// The ref of a path a tool or a link names: absolute → `@fs/<path>`, relative → under `base`.
    /// nil for an empty path or one that climbs above `base`'s root.
    static func ref(forPath raw: String, base: String) -> String? {
        let path = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !path.isEmpty else { return nil }
        if path.hasPrefix("/") { return DesignPreviewRoute.fileRef(path: path) }
        var segments = base.split(separator: "/").map(String.init)
        let floor = segments.first == fsArea ? 1 : 0
        for part in path.split(separator: "/") where part != "." {
            if part == ".." {
                guard segments.count > floor else { return nil }
                segments.removeLast()
            } else {
                segments.append(String(part))
            }
        }
        return segments.count > floor ? segments.joined(separator: "/") : nil
    }

    /// An image or link address as markdown writes it: a `file:` URL, or a path (percent-encoded or not).
    static func ref(forAddress address: String, base: String) -> String? {
        if address.lowercased().hasPrefix("file:") { return URL(string: address).flatMap { ref(for: $0, base: base) } }
        if URL(string: address)?.scheme != nil { return nil }
        return ref(forPath: address.removingPercentEncoding ?? address, base: base)
    }

    /// A ref that names an absolute Mac path (`@fs/<path>`) rather than one relative to the chat's folders.
    static func namesMacPath(_ ref: String) -> Bool {
        ref.split(separator: "/", maxSplits: 1).first.map(String.init) == fsArea
    }

    /// The folder of a ref: the base its own relative links resolve against.
    static func folder(of ref: String) -> String {
        (ref as NSString).deletingLastPathComponent
    }

    /// The base a chat's own paths resolve against: a code chat's working folder, else the chat's folder.
    static func chatBase(isCode: Bool, workspaceRoot: String?) -> String {
        guard isCode, let root = workspaceRoot?.trimmingCharacters(in: .whitespacesAndNewlines), !root.isEmpty
        else { return "" }
        return DesignPreviewRoute.fileRef(path: root)
    }

    /// A path a tool reported, as a link the chat's link route opens (`file:` when absolute, relative otherwise).
    static func link(forPath path: String) -> URL? {
        if path.hasPrefix("/") { return URL(fileURLWithPath: path) }
        return path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed).flatMap { URL(string: $0) }
    }
}

extension ArtifactEntry {
    /// A file opened by its ref (a link, a changed file) rather than from the chat's file list.
    init(ref: String) {
        self.init(path: ref, size: nil, modifiedAt: nil)
    }
}

/// The files a markdown view's text names: the base its relative paths resolve against, and how one
/// file's bytes come from the Mac. Set by the chat (its folder) and by a markdown file's preview (that
/// file's folder); without it, images show their description and file links keep the system's way.
struct ChatFileContext {
    let sessionId: String
    let base: String
    let fetch: @MainActor (String) async -> Data?
}

private struct ChatFileContextKey: EnvironmentKey {
    static let defaultValue: ChatFileContext? = nil
}

extension EnvironmentValues {
    var chatFileContext: ChatFileContext? {
        get { self[ChatFileContextKey.self] }
        set { self[ChatFileContextKey.self] = newValue }
    }
}

extension CompanionAPI {
    /// The context of one chat's files, resolved against `base`.
    func chatFileContext(sessionId: String, base: String) -> ChatFileContext {
        ChatFileContext(sessionId: sessionId, base: base) { [weak self] ref in
            await self?.artifactData(sessionId: sessionId, path: ref)
        }
    }

    /// One file's bytes over the authorized artifacts route, a code chat's repo file over the workspace;
    /// nil on any failure.
    func artifactData(sessionId: String, path: String) async -> Data? {
        let key = "art|\(sessionId)|\(path)"
        guard let request = artifactRequest(sessionId: sessionId, path: path),
              let (data, response) = try? await pinnedSession.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else {
            if let repo = await codeRepoFileData(ref: path, maxBytes: Self.maxWorkspaceImageBytes) {
                Self.cacheImage(repo, key: key)
                return repo
            }
            return ChatCache.loadImage(key: key)
        }
        Self.cacheImage(data, key: key)
        return data
    }
}
