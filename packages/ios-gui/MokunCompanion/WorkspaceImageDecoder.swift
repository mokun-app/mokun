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

    /// nil when the bytes are no readable picture.
    static func image(fromBytes data: Data) async -> DecodedWorkspaceImage? {
        thumbnail(data).map(DecodedWorkspaceImage.init)
    }

    /// The file's bytes of a `readWorkspaceFile` reply.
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
