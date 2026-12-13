import MokunGUIKit
import ImageIO
import SwiftUI
import UIKit

/// One markdown image. A file of the chat comes from the Mac through the chat's file context; a remote
/// address loads only after a tap (`RemoteImagePolicy`, the Mac's rule); anything else shows its description.
struct MarkdownImageBlock: View {
    let alt: String
    let url: String
    let proseSize: CGFloat
    @Environment(\.chatFileContext) private var context
    @Environment(\.displayScale) private var displayScale
    @State private var image: UIImage?
    @State private var failed = false
    @State private var remoteRequested = false

    private var ref: String? { context.flatMap { ChatFileLink.ref(forAddress: url, base: $0.base) } }

    var body: some View {
        Group {
            if RemoteImagePolicy.isRemote(url), let remote = URL(string: url) {
                if remoteRequested { remoteImage(remote) } else { remotePlaceholder }
            } else if let image {
                fitted(Image(uiImage: image), width: image.size.width)
            } else if failed || ref == nil {
                fallback
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: proseSize * 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: ref) { await load() }
    }

    private func load() async {
        guard let ref, let context else { return }
        if let hit = MarkdownImageCache.cached(ref: ref, context: context) {
            image = hit
            return
        }
        failed = false
        guard let decoded = await MarkdownImageCache.load(ref: ref, context: context, scale: displayScale) else {
            if !Task.isCancelled { failed = true }
            return
        }
        image = decoded
    }

    private func fitted(_ picture: Image, width: CGFloat) -> some View {
        picture
            .resizable()
            .scaledToFit()
            .frame(maxWidth: width)
            .clipShape(RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous))
            .accessibilityLabel(alt.isEmpty ? Text("Image") : Text(alt))
    }

    private func remoteImage(_ address: URL) -> some View {
        AsyncImage(url: address) { phase in
            switch phase {
            case .success(let picture):
                fitted(picture, width: .infinity)
            case .failure:
                VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                    fallback
                    note(Text("Image unavailable — check your network connection."))
                }
            default:
                ProgressView()
            }
        }
    }

    private var remotePlaceholder: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            fallback
            let host = RemoteImagePolicy.hostLabel(url)
            note(host.isEmpty ? Text("Remote image") : Text("Remote image from \(host)"))
            Button("Load image") { remoteRequested = true }
                .buttonStyle(.bordered)
                .controlSize(.small)
        }
    }

    private var fallback: some View {
        HStack(spacing: CompanionSpace.s8) {
            Image(systemName: "photo")
                .accessibilityHidden(true)
            Text(alt.isEmpty ? url : alt)
                .lineLimit(2)
                .truncationMode(.middle)
        }
        .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
        .foregroundStyle(CompanionTheme.inkSecondary)
    }

    private func note(_ text: Text) -> some View {
        text
            .companionFont(CompanionTheme.chrome(CompanionType.caption))
            .foregroundStyle(CompanionTheme.inkMuted)
    }
}

/// Decoded pictures by chat file (markdown images, sent attachments): a transcript remounts its rows
/// while scrolling, and each remount must not fetch and decode the picture again.
@MainActor
enum MarkdownImageCache {
    /// @provenance design — a screenful of answers with a few pictures each, at screen-sized bitmaps.
    private static var cache = BoundedLRUCache<String, UIImage>(capacity: 32)
    /// @provenance design — the longest side a phone screen shows sharply at 3×, so a large chart
    /// costs a screen-sized bitmap, not its full resolution.
    nonisolated private static let maxPixel = 2_048

    static func key(sessionId: String, ref: String) -> String { sessionId + "\u{0}" + ref }

    static func image(for key: String) -> UIImage? { cache.value(for: key) }

    static func insert(_ image: UIImage, for key: String) { cache.insert(image, for: key) }

    /// The picture of a chat file this cache already holds.
    static func cached(ref: String, context: ChatFileContext) -> UIImage? {
        image(for: key(sessionId: context.sessionId, ref: ref))
    }

    /// The picture of a chat file: cached, else fetched from the Mac, decoded off the main thread and
    /// kept. Nil when the file cannot be fetched or is no image.
    static func load(ref: String, context: ChatFileContext, scale: CGFloat) async -> UIImage? {
        let key = key(sessionId: context.sessionId, ref: ref)
        if let hit = image(for: key) { return hit }
        guard let data = await context.fetch(ref),
              let decoded = await Task.detached(priority: .userInitiated, operation: { decode(data, scale: scale) }).value
        else { return nil }
        insert(decoded, for: key)
        return decoded
    }

    /// A downsampled decode (never upscaled); nil for bytes that are no image. Runs off the main thread.
    nonisolated static func decode(_ data: Data, scale: CGFloat) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
        else { return nil }
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixel
        ] as CFDictionary
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return nil }
        return UIImage(cgImage: cgImage, scale: scale, orientation: .up)
    }
}
