import Foundation
import ImageIO
import UIKit

/// A decoded picture handed back to the main actor; nothing touches it after the hand-off.
struct DecodedWorkspaceImage: @unchecked Sendable {
    let image: UIImage
}

/// Turns a `readWorkspaceFile` reply into a picture away from the main actor: base64 decode, then an
/// ImageIO thumbnail so a multi-megapixel file is decoded once at screen size instead of at full size.
enum WorkspaceImageDecoder {
    /// Longest side of the decoded picture, in pixels.
    /// @provenance design
    static let maxPixelSize = 2048

    /// nil when the reply carries no readable picture.
    static func image(fromReply reply: Data) async -> DecodedWorkspaceImage? {
        struct Reply: Decodable {
            struct Result: Decodable { let success: Bool?; let contentBase64: String? }
            let result: Result?
        }
        guard let result = (try? JSONDecoder().decode(Reply.self, from: reply))?.result,
              result.success == true, let base64 = result.contentBase64,
              let data = Data(base64Encoded: base64) else { return nil }
        return thumbnail(data).map(DecodedWorkspaceImage.init)
    }

    /// The file's bytes of a `readWorkspaceFile` reply, for the offline picture cache.
    static func rawBytes(fromReply reply: Data) -> Data? {
        struct Reply: Decodable {
            struct Result: Decodable { let contentBase64: String? }
            let result: Result?
        }
        return (try? JSONDecoder().decode(Reply.self, from: reply))?.result?.contentBase64
            .flatMap { Data(base64Encoded: $0) }
    }

    static func thumbnail(_ data: Data, maxPixelSize: Int = maxPixelSize) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0) }
    }
}
