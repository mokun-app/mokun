import MokunGUIKit
import Foundation

/// The runtime's artifact and browser-frame routes: authorized requests built against the surface's base URL.
extension CompanionAPI {
    /// The chat's own files (`ArtifactEntry.belongs(to:)`); the runtime's listing also carries the project's library.
    func listArtifacts(sessionId: String) async -> [ArtifactEntry] {
        guard let request = artifactRequest(sessionId: sessionId, path: nil) else { return [] }
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let decoded = try? JSONDecoder().decode(ArtifactListResult.self, from: data)
        else { return [] }
        return decoded.artifacts.filter { $0.belongs(to: sessionId) }
    }

    /// Every project's Library files (`listProjectArtifacts` over all projects); nil when the Mac refused or failed it.
    func listLibrary() async -> LibraryListing? {
        guard let reply = await rawAction("listProjectArtifacts", params: ["scope": "all"]) else { return nil }
        return CompanionLibrary.decode(reply: reply.data)
    }

    /// Largest picture a tool row reads from the workspace. @provenance design
    static let maxWorkspaceImageBytes = 8_000_000
    /// Largest file the viewer reads from the workspace: the artifact route's own cap. @provenance contract
    static let maxWorkspaceFileBytes = 10 * 1024 * 1024

    /// A file a chat names, as a local copy for the viewer. The artifact route serves the phone only the
    /// chat's own folders; a code chat's repo files (a changed file, a relative link in its answer) come
    /// over `readWorkspaceFile` instead, from the chat's working folder, then the repo.
    func chatFileCopy(sessionId: String, ref: String, fileName: String) async throws -> URL {
        do {
            return try await ArtifactFileDownloader.download(
                request: artifactRequest(sessionId: sessionId, path: ref), session: pinnedSession, fileName: fileName)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            guard let data = await codeRepoFileData(ref: ref, maxBytes: Self.maxWorkspaceFileBytes) else { throw error }
            return try ArtifactFileDownloader.store(data, fileName: fileName)
        }
    }

    /// A ref of a code chat that names a path relative to its folders, read from there; nil on the chat
    /// surface and for an `@fs/` ref (an absolute Mac path the phone is not given).
    func codeRepoFileData(ref: String, maxBytes: Int) async -> Data? {
        guard !ChatFileLink.namesMacPath(ref) else { return nil }
        return await workspaceFileData(atPath: ref, maxBytes: maxBytes)
    }

    /// Authorized request for an artifact file (or the listing when `path` is
    /// nil). The token rides in the header — fine for the main document; the
    /// artifacts are self-contained single files.
    func artifactRequest(sessionId: String, path: String?) -> URLRequest? {
        guard let baseURL else { return nil }
        var urlString = baseURL.absoluteString + "/api/artifacts/\(sessionId)"
        if let path {
            guard let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)
            else { return nil }
            urlString += "/\(encoded)"
        }
        guard let url = URL(string: urlString) else { return nil }
        var request = URLRequest(url: url)
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        return request
    }

    /// The runtime's export of an HTML page (`?export=<format>`): self-contained, rendered on the Mac. Rendering
    /// takes a while, so it waits longer than a file download.
    func artifactExportRequest(sessionId: String, path: String, export format: String) -> URLRequest? {
        guard var request = artifactRequest(sessionId: sessionId, path: path),
              var components = request.url.flatMap({ URLComponents(url: $0, resolvingAgainstBaseURL: false) })
        else { return nil }
        components.queryItems = [URLQueryItem(name: "export", value: format)]
        request.url = components.url
        request.timeoutInterval = ArtifactSharePolicy.exportTimeout
        return request
    }

    /// Where a design page's files come from: the surface's base and its token.
    var designEndpoint: DesignPreviewEndpoint? {
        guard let baseURL else { return nil }
        let base = baseURL.absoluteString
        return DesignPreviewEndpoint(baseURL: base.hasSuffix("/") ? String(base.dropLast()) : base, token: token)
    }

    /// The transport of one shown page (a design or a chat's HTML file): only the page's own folder,
    /// through the runtime's design route, over the pinned connection.
    func pageTransport(for page: URL) -> DesignPreviewSchemeHandler {
        let handler = DesignPreviewSchemeHandler(session: pinnedSession) { [weak self] in self?.designEndpoint }
        handler.allowedPrefix = DesignPreviewRoute.folderPrefix(of: page)
        handler.openedPage = page
        return handler
    }

    /// One browser frame long poll (`GET /api/browser-pane/frame`); the body
    /// of a 200, else nil. `afterSeq` is the ack of the last frame read.
    func browserFrameBody(sessionId: String, afterSeq: Int?, waitMs: Int) async -> Data? {
        guard let baseURL,
              var components = URLComponents(
                url: baseURL.appendingPathComponent("api/browser-pane/frame"), resolvingAgainstBaseURL: false)
        else { return nil }
        var items = [URLQueryItem(name: "sessionId", value: sessionId), URLQueryItem(name: "waitMs", value: String(waitMs))]
        if let afterSeq { items.append(URLQueryItem(name: "afterSeq", value: String(afterSeq))) }
        components.queryItems = items
        guard let url = components.url else { return nil }
        var request = URLRequest(url: url)
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }
}
