import AppKit
import SwiftUI

/// A page's icon as the runtime sends it (a `data:` URL of a small raster image), decoded once per
/// string, and the stand-in tile a page without one gets.
@MainActor
enum BrowserFavicon {
    private static let cache = NSCache<NSString, NSImage>()

    /// The image of a `data:image/…;base64,…` URL; nil for anything else or bytes that are no image.
    static func image(_ dataURL: String?) -> NSImage? {
        guard let dataURL, dataURL.hasPrefix("data:image/") else { return nil }
        let key = dataURL as NSString
        if let cached = cache.object(forKey: key) { return cached }
        guard let data = payload(of: dataURL), let image = NSImage(data: data), image.isValid else { return nil }
        cache.setObject(image, forKey: key)
        return image
    }

    nonisolated static func payload(of dataURL: String) -> Data? {
        guard let comma = dataURL.firstIndex(of: ",") else { return nil }
        let header = dataURL[..<comma]
        let body = String(dataURL[dataURL.index(after: comma)...])
        if header.hasSuffix(";base64") { return Data(base64Encoded: body, options: .ignoreUnknownCharacters) }
        return body.removingPercentEncoding?.data(using: .utf8)
    }

    /// The tints a letter tile picks from.
    enum Tint: CaseIterable {
        case blue, teal, purple, pink, green, orange, indigo

        var color: Color {
            switch self {
            case .blue: MokunTheme.tintBlue
            case .teal: MokunTheme.tintTeal
            case .purple: MokunTheme.tintPurple
            case .pink: MokunTheme.tintPink
            case .green: MokunTheme.tintGreen
            case .orange: MokunTheme.tintOrange
            case .indigo: MokunTheme.tintIndigo
            }
        }
    }

    /// The same host always gets the same tint (FNV-1a, so it holds across launches).
    nonisolated static func tint(forHost host: String) -> Tint {
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        for byte in host.lowercased().utf8 {
            hash = (hash ^ UInt64(byte)) &* 0x100_0000_01b3
        }
        let all = Tint.allCases
        return all[Int(hash % UInt64(all.count))]
    }

    /// The host an address names, for tinting and for the tile's letter.
    nonisolated static func host(of url: String) -> String {
        URLComponents(string: url)?.host ?? url
    }
}
