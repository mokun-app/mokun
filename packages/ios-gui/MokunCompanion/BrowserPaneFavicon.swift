import Foundation
import UIKit

/// The icon of a page as the runtime sends it (`favicon` of launchpad servers, recent pages and tabs):
/// a small raster `data:` URL. Anything else reads as absent and the view draws a letter tile.
enum BrowserPaneFavicon {
    /// The largest decoded icon the runtime sends. @provenance contract
    static let maxBytes = 8 * 1024

    private static let prefixes = [
        "data:image/png;base64,", "data:image/x-icon;base64,", "data:image/vnd.microsoft.icon;base64,",
        "data:image/jpeg;base64,", "data:image/gif;base64,", "data:image/webp;base64,"
    ]

    /// NSCache is thread-safe.
    nonisolated(unsafe) private static let cache: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.countLimit = 64
        return cache
    }()

    /// The bytes behind an accepted `data:` URL, nil for another media type, scheme, encoding or size.
    static func imageData(_ dataURL: String?) -> Data? {
        guard let dataURL, dataURL.count <= maxBytes * 2 else { return nil }
        let lower = dataURL.lowercased()
        guard let prefix = prefixes.first(where: { lower.hasPrefix($0) }) else { return nil }
        let payload = String(dataURL.dropFirst(prefix.count))
        guard let data = Data(base64Encoded: payload, options: .ignoreUnknownCharacters),
            !data.isEmpty, data.count <= maxBytes
        else { return nil }
        return data
    }

    /// The decoded icon, once per distinct URL.
    static func image(_ dataURL: String?) -> UIImage? {
        guard let dataURL, let data = imageData(dataURL) else { return nil }
        let key = dataURL as NSString
        if let hit = cache.object(forKey: key) { return hit }
        guard let image = UIImage(data: data) else { return nil }
        cache.setObject(image, forKey: key)
        return image
    }

    /// `host` of an address without `www.`; the address itself when it has none.
    static func host(of url: String) -> String {
        guard let host = URLComponents(string: url)?.host, !host.isEmpty else { return BrowserPaneLaunchpadView.shortAddress(url) }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    /// The first letter or digit of the host, upper-cased; "#" when it has none.
    static func letter(host: String) -> String {
        host.first(where: { $0.isLetter || $0.isNumber }).map { String($0).uppercased() } ?? "#"
    }

    /// A stable pick among `count` tints for a host: FNV-1a, because `hashValue` changes per launch.
    static func tintIndex(host: String, count: Int) -> Int {
        guard count > 0 else { return 0 }
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        for byte in host.lowercased().utf8 {
            hash = (hash ^ UInt64(byte)) &* 0x0000_0100_0000_01b3
        }
        return Int(hash % UInt64(count))
    }
}
