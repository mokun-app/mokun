import Foundation

/// A web source cited by a tool result (runtime `MessageCitation`, `StoreMessage.citations`).
public struct MessageCitation: Codable, Identifiable, Hashable, Sendable {
    public let url: String
    public var title: String?
    public var publishedAt: String?
    /// Short excerpt for source cards.
    public var snippet: String?
    /// The site's icon as a raster `data:` URL — the runtime sets it only on a page it loaded.
    public var favicon: String?
    /// The label the producing tool printed for this source (`S3`).
    public var label: String?

    public init(
        url: String, title: String? = nil, publishedAt: String? = nil, snippet: String? = nil,
        favicon: String? = nil, label: String? = nil
    ) {
        self.url = url
        self.title = title
        self.publishedAt = publishedAt
        self.snippet = snippet
        self.favicon = favicon
        self.label = label
    }

    public var id: String { url }

    /// Hostname without "www.", e.g. "devblogs.example.com" — chip label.
    public var domain: String {
        // Attachment citations are `file:///…/uploads/…/Report.pdf#page=3` — label by filename.
        if let parsed = URL(string: url), parsed.isFileURL, !parsed.lastPathComponent.isEmpty {
            return parsed.lastPathComponent
        }
        guard let host = URL(string: url)?.host else { return url }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    /// http(s) sources open in the browser; `file://` points at a path on the computer, which a
    /// phone cannot open.
    public var webURL: URL? {
        guard let parsed = URL(string: url),
              let scheme = parsed.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else { return nil }
        return parsed
    }

    public var displayTitle: String {
        if let title, !title.trimmingCharacters(in: .whitespaces).isEmpty { return title }
        if let parsed = URL(string: url) {
            if parsed.isFileURL { return parsed.lastPathComponent }
            if let host = parsed.host(), !host.isEmpty { return host }
        }
        return url
    }
}
