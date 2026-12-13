import Foundation
import WebKit

// The design page transport every client shares: a `mokun-design:` URL per page, served by
// `DesignPreviewSchemeHandler` from the runtime's authenticated `/api/artifacts` route, because
// WebKit cannot add the token header to a page's subresource requests.

/// Where the runtime listens and the token it wants.
public struct DesignPreviewEndpoint: Equatable, Sendable {
    public let baseURL: String
    public let token: String

    public init(baseURL: String, token: String) {
        self.baseURL = baseURL
        self.token = token
    }
}

/// Where the native view loads design pages: a `mokun-design:` URL per page
/// that `DesignPreviewSchemeHandler` proxies to the runtime's authenticated
/// `GET /api/artifacts/<sid>/<ref>?view=design[&version=]`. Relative assets of
/// the page resolve under the same URL, so they come from the page's folder.
public enum DesignPreviewRoute {
    public static let scheme = "mokun-design"
    public static let host = "preview"

    private static let segmentAllowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))

    /// A file by its absolute path (`@fs/<path>`): a chat file, or a file of
    /// the chat's working folder or grants — the runtime's preview gate decides.
    /// The chat's page views (Canvas, inspector, windows, Present) name pages so.
    public static func fileRef(path: String) -> String {
        "@fs" + URL(fileURLWithPath: path).standardizedFileURL.path
    }

    /// `mokun-design://preview/<sid>/<ref>?view=design[&version=<id>][&draft=1&rev=<n>][#<slide>]`.
    /// `draftRevision` asks for the draft of a write in progress (the runtime's
    /// `draft=1`; `rev` only names the revision so each reload is its own
    /// request). `slide` is a deck page's one-based address hash.
    public static func pageURL(
        sessionId: String, ref: String, version: String? = nil, draftRevision: Int? = nil, slide: Int? = nil
    ) -> URL? {
        guard let path = encodedPath(sessionId: sessionId, ref: ref) else { return nil }
        var components = URLComponents()
        components.scheme = scheme
        components.host = host
        components.percentEncodedPath = path
        components.queryItems = [URLQueryItem(name: "view", value: "design")]
            + (draftRevision.map { [URLQueryItem(name: "draft", value: "1"), URLQueryItem(name: "rev", value: String($0))] }
                ?? version.map { [URLQueryItem(name: "version", value: $0)] } ?? [])
        components.fragment = slide.map(String.init)
        return components.url
    }

    /// `/<sessionId>/<ref…>` percent-encoded per segment; nil for an empty chat or a ref that climbs.
    private static func encodedPath(sessionId: String, ref: String) -> String? {
        let segments = [sessionId] + ref.split(separator: "/").map(String.init)
        guard !sessionId.isEmpty, segments.count > 1, !segments.contains(where: { $0 == ".." || $0 == "." }) else { return nil }
        return "/" + segments
            .map { $0.addingPercentEncoding(withAllowedCharacters: segmentAllowed) ?? $0 }
            .joined(separator: "/")
    }

    /// The runtime request for the end of the source the model has streamed so far for a page
    /// (`?view=design&draft=1&source=1`, plain text); nil for an unreadable ref or no connection.
    public static func draftSourceURL(baseURL: String, sessionId: String, ref: String) -> URL? {
        guard !baseURL.isEmpty, let path = encodedPath(sessionId: sessionId, ref: ref),
              var components = URLComponents(string: baseURL) else { return nil }
        components.percentEncodedPath += "/api/artifacts" + path
        components.queryItems = [
            URLQueryItem(name: "view", value: "design"),
            URLQueryItem(name: "draft", value: "1"),
            URLQueryItem(name: "source", value: "1")
        ]
        return components.url
    }

    /// The page's folder (`/<sid>/<ref dir>/`): the only part of the route the page may reach.
    public static func folderPrefix(of pageURL: URL) -> String? {
        guard pageURL.scheme == scheme, pageURL.host == host else { return nil }
        let path = pageURL.path
        guard let slash = path.lastIndex(of: "/"), slash != path.startIndex else { return nil }
        return String(path[...slash])
    }

    /// A route URL inside `prefix`, with no dot segments anywhere in the decoded path.
    public static func isInside(_ url: URL, prefix: String?) -> Bool {
        guard let prefix, url.scheme == scheme, url.host == host else { return false }
        let path = url.path
        guard !path.split(separator: "/").contains(where: { $0 == ".." || $0 == "." }) else { return false }
        return path.hasPrefix(prefix) && path.count > prefix.count
    }

    /// The runtime request a route URL stands for. Every request asks for
    /// `view=design` (the runtime gives any HTML document the agent — a page a
    /// link opens too — and serves assets unchanged); `version` and `draft` only
    /// ride on the page the client opened (`openedPage`), never on a link target. No
    /// other query parameter of the page's request reaches the runtime: a page
    /// must not be able to start an export or any other query-driven route.
    public static func runtimeURL(for url: URL, baseURL: String, openedPage: URL? = nil) -> URL? {
        guard url.scheme == scheme, url.host == host, !baseURL.isEmpty,
              var components = URLComponents(string: "\(baseURL)/api/artifacts"),
              let source = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        components.percentEncodedPath += source.percentEncodedPath
        var items = [URLQueryItem(name: "view", value: "design")]
        if let opened = openedPage, opened.path == url.path {
            if isDraft(opened), isDraft(url) {
                items.append(URLQueryItem(name: "draft", value: "1"))
            } else if let version = Self.version(of: opened), Self.version(of: url) == version {
                items.append(URLQueryItem(name: "version", value: version))
            }
        }
        components.queryItems = items
        return components.url
    }

    /// The agent's `location.href` and the web view's URL name one document
    /// (compared by decoded path; an address either side cannot read counts as the same).
    public static func sameDocument(_ reported: String, _ shown: URL?) -> Bool {
        guard let shown, let url = URL(string: reported), url.scheme == shown.scheme else { return true }
        return url.path == shown.path
    }

    /// Whether a route URL asks for the draft of a write in progress.
    public static func isDraft(_ url: URL) -> Bool {
        URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains { $0.name == "draft" && $0.value == "1" } == true
    }

    /// The earlier version a route URL asks for.
    public static func version(of url: URL) -> String? {
        URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first { $0.name == "version" }?.value.flatMap { $0.isEmpty ? nil : $0 }
    }
}

public enum DesignPreviewLoadPolicy {
    /// A load a newer one replaced, or one the navigation policy stopped — not a failure to show.
    public static func isSuperseded(_ error: Error) -> Bool {
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return true }
        // WebKitErrorFrameLoadInterruptedByPolicyChange
        return nsError.domain == "WebKitErrorDomain" && nsError.code == 102
    }

    /// Response headers that carry over from the runtime to the page. The
    /// CSP and `nosniff` keep a non-page file (it gets `default-src 'none';
    /// sandbox`) from running as a document; `Content-Disposition` marks a download.
    public static let forwardedHeaders: Set<String> = [
        "content-type", "content-security-policy", "x-content-type-options", "content-disposition",
        "access-control-allow-origin"
    ]

    /// Whether a main-frame response may be shown as a document: a page is
    /// (the runtime gives it the page agent and its CSP); anything else only
    /// under the runtime's `sandbox` CSP, and never a download.
    public static func mayShow(mimeType: String?, headers: [AnyHashable: Any]) -> Bool {
        func header(_ name: String) -> String {
            headers.first { ($0.key as? String)?.lowercased() == name }.flatMap { $0.value as? String } ?? ""
        }
        if header("content-disposition").lowercased().hasPrefix("attachment") { return false }
        let mime = (mimeType ?? "").lowercased()
        if mime == "text/html" || mime == "application/xhtml+xml" { return true }
        return header("content-security-policy").lowercased().contains("sandbox")
    }

    /// The runtime's headers the page needs, and never cached: a reload after
    /// a write must read the page's stylesheets and scripts again too.
    public static func forwarded(_ headers: [AnyHashable: Any]) -> [String: String] {
        var kept: [String: String] = ["Cache-Control": "no-store"]
        for (key, value) in headers {
            guard let name = key as? String, forwardedHeaders.contains(name.lowercased()), let text = value as? String else { continue }
            kept[name] = text
        }
        return kept
    }
}

/// Serves `mokun-design:` requests from the runtime's authenticated
/// `/api/artifacts` route (WebKit cannot add the token header to a page's
/// subresource requests). Only the shown page's folder is reachable; the
/// runtime re-checks every ref against the chat's roots.
@MainActor
public final class DesignPreviewSchemeHandler: NSObject, WKURLSchemeHandler {
    public var endpoint: @MainActor () -> DesignPreviewEndpoint?
    /// `/<sid>/<page folder>/` of the shown page; nil serves nothing.
    public var allowedPrefix: String?
    /// The page the client opened: only its own request keeps `version`.
    public var openedPage: URL?
    private var running: [ObjectIdentifier: Task<Void, Never>] = [:]
    private let session: URLSession
    /// Stamps each runtime request beyond the token (the Mac adds its time zone).
    private let decorate: @MainActor (inout URLRequest) -> Void

    /// `session` carries the client's trust rules (the phone pins the computer's certificate).
    public init(
        session: URLSession = DesignPreviewSchemeHandler.defaultSession(),
        endpoint: @escaping @MainActor () -> DesignPreviewEndpoint?,
        decorate: @escaping @MainActor (inout URLRequest) -> Void = { _ in }
    ) {
        self.endpoint = endpoint
        self.session = session
        self.decorate = decorate
    }

    /// Never answered from a cache: a reload after a write reads the page's files again.
    public static func defaultSession(delegate: URLSessionDelegate? = nil) -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
    }

    public func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        let id = ObjectIdentifier(urlSchemeTask)
        guard let url = urlSchemeTask.request.url,
              DesignPreviewRoute.isInside(url, prefix: allowedPrefix),
              let endpoint = endpoint(),
              let remote = DesignPreviewRoute.runtimeURL(for: url, baseURL: endpoint.baseURL, openedPage: openedPage) else {
            urlSchemeTask.didFailWithError(URLError(.noPermissionsToReadFile))
            return
        }
        var request = URLRequest(url: remote)
        request.setValue(endpoint.token, forHTTPHeaderField: "X-Mokun-Token")
        decorate(&request)
        request.timeoutInterval = 30
        let session = session
        running[id] = Task { [weak self] in
            let result: Result<(Data, URLResponse), Error>
            do {
                result = .success(try await session.data(for: request))
            } catch {
                result = .failure(error)
            }
            // Stopped meanwhile: WebKit no longer takes answers for this task.
            guard let self, self.running.removeValue(forKey: id) != nil else { return }
            switch result {
            case .success(let (data, response)):
                let http = response as? HTTPURLResponse
                guard let reply = HTTPURLResponse(
                    url: url,
                    statusCode: http?.statusCode ?? 502,
                    httpVersion: "HTTP/1.1",
                    headerFields: DesignPreviewLoadPolicy.forwarded(http?.allHeaderFields ?? [:])
                ) else {
                    urlSchemeTask.didFailWithError(URLError(.badServerResponse))
                    return
                }
                urlSchemeTask.didReceive(reply)
                urlSchemeTask.didReceive(data)
                urlSchemeTask.didFinish()
            case .failure(let error):
                urlSchemeTask.didFailWithError(error)
            }
        }
    }

    public func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        running.removeValue(forKey: ObjectIdentifier(urlSchemeTask))?.cancel()
    }

    /// The page load: never from a cache (a reload after a write reads it again).
    public static func pageRequest(_ url: URL) -> URLRequest {
        URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData)
    }

    /// How long a page load may take before WebKit gives up on its request: a paint that has not come by
    /// then will not come, so it is also how long a paint moment waits (`DesignMomentClock`).
    public static var pageLoadTimeout: TimeInterval {
        pageRequest(URL(fileURLWithPath: "/")).timeoutInterval
    }

    public func cancelAll() {
        for task in running.values { task.cancel() }
        running.removeAll()
    }
}
