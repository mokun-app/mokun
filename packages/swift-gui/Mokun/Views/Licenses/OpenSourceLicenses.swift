import AppKit
import Foundation

/// Where the licence texts sit in the app bundle and how the viewer finds
/// matches in them. The staged names and folder must equal what
/// `scripts/bundle-runtime.sh` writes (pinned by
/// `third-party-notices.inventory.test.mjs`).
enum OpenSourceLicenses {
    /// Folder of the staged runtime, relative to the bundle's resource URL.
    static let stagedDirectory = "Resources/runtime"
    /// The project's own licence first, then the generated list of third-party notices.
    static let stagedFiles = ["LICENSE", "THIRD_PARTY_NOTICES"]
    /// Upper bound of highlighted-match bookkeeping on a multi-megabyte text.
    /// @provenance cap
    static let matchLimit = 5_000

    static func fileURLs(resourceURL: URL? = Bundle.main.resourceURL) -> [URL] {
        guard let resourceURL else { return [] }
        return stagedFiles.map {
            resourceURL.appendingPathComponent(stagedDirectory).appendingPathComponent($0)
        }
    }

    /// The text of every staged file, joined; nil when none of them exists
    /// (a development build without the bundled runtime).
    static func loadText(resourceURL: URL? = Bundle.main.resourceURL) -> String? {
        let parts = fileURLs(resourceURL: resourceURL).compactMap { url -> String? in
            guard let data = try? Data(contentsOf: url) else { return nil }
            return String(decoding: data, as: UTF8.self)
        }
        return parts.isEmpty ? nil : parts.joined(separator: "\n\n")
    }

    /// Case- and diacritic-insensitive matches in order, capped at `matchLimit`.
    static func matches(of query: String, in text: String) -> [NSRange] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return [] }
        let haystack = text as NSString
        var found: [NSRange] = []
        var from = 0
        while found.count < matchLimit, from < haystack.length {
            let range = haystack.range(
                of: needle,
                options: [.caseInsensitive, .diacriticInsensitive],
                range: NSRange(location: from, length: haystack.length - from)
            )
            if range.location == NSNotFound { break }
            found.append(range)
            from = range.location + max(range.length, 1)
        }
        return found
    }
}
