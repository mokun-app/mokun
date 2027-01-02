// Chat/MarkdownImages.swift
// Markdown image block rendering extracted from MarkdownRenderer.swift.

import MokunGUIKit
import ImageIO
import SwiftUI

/// Bounded decoded-image cache keyed by file path + mtime. The same answer image
/// is rendered by up to three view identities across a turn's lifecycle (streaming
/// row → settling reveal → committed bubble, plus the chrome id swap at turn end);
/// without a cache each remount re-reads and re-decodes the PNG on the main thread,
/// which is the residual flicker. One cache retires the whole class of reload flashes.
enum LocalImageCache {
    // NSCache is thread-safe; `nonisolated(unsafe)` covers only the global binding
    // under Swift 6 complete concurrency (cold loads intentionally leave MainActor).
    nonisolated(unsafe) private static let cache: NSCache<NSString, NSImage> = {
        let c = NSCache<NSString, NSImage>()
        c.countLimit = 64
        return c
    }()

    /// mtime in the key so a path reused with new bytes still refreshes. The stat is
    /// remembered per path for `keyRefreshInterval`: view bodies peek the cache on every
    /// update and must not hit the disk each time.
    private static func key(for url: URL, forceStat: Bool = true) -> NSString? {
        let now = Date()
        keyMemoLock.lock()
        defer { keyMemoLock.unlock() }
        if !forceStat, let memo = keyMemo[url.path], now.timeIntervalSince(memo.checkedAt) < keyRefreshInterval {
            return memo.key
        }
        if !forceStat, keyMemo[url.path] == nil { return nil }
        let mtime = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?
            .contentModificationDate?.timeIntervalSince1970 ?? 0
        let key = "\(url.path)#\(mtime)" as NSString
        keyMemo[url.path] = (key, now)
        return key
    }

    /// @provenance design — short enough that a rewritten image shows within a moment, long
    /// enough that a burst of body evaluations costs one stat.
    private static let keyRefreshInterval: TimeInterval = 2
    private static let keyMemoLock = NSLock()
    nonisolated(unsafe) private static var keyMemo: [String: (key: NSString, checkedAt: Date)] = [:]

    /// Peek only — no cold decode. Lets a remount paint instantly on a hit.
    static func cached(for url: URL) -> NSImage? {
        guard let key = key(for: url, forceStat: false) else { return nil }
        return cache.object(forKey: key)
    }

    /// Synchronous load + cache. Run off the main thread for a cold load.
    static func image(for url: URL) -> NSImage? {
        guard let k = key(for: url) else { return nil }
        if let hit = cache.object(forKey: k) { return hit }
        guard let image = NSImage(contentsOf: url) else { return nil }
        cache.setObject(image, forKey: k)
        return image
    }

    private static func thumbnailKey(for url: URL, maxPixel: Int, forceStat: Bool = true) -> NSString? {
        key(for: url, forceStat: forceStat).map { "\($0)#thumb\(maxPixel)" as NSString }
    }

    /// Peek only — no cold disk read.
    static func cachedThumbnail(for url: URL, maxPixel: Int) -> NSImage? {
        guard let key = thumbnailKey(for: url, maxPixel: maxPixel, forceStat: false) else { return nil }
        return cache.object(forKey: key)
    }

    /// Downsampled decode (never upscaled) so a large PNG costs a thumbnail, not
    /// its full bitmap. Run off the main thread.
    static func thumbnail(for url: URL, maxPixel: Int) -> NSImage? {
        guard let k = thumbnailKey(for: url, maxPixel: maxPixel) else { return nil }
        if let hit = cache.object(forKey: k) { return hit }
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions) else { return nil }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let longest = max(
            properties?[kCGImagePropertyPixelWidth] as? Int ?? 0,
            properties?[kCGImagePropertyPixelHeight] as? Int ?? 0
        )
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longest > 0 ? min(maxPixel, longest) : maxPixel
        ] as CFDictionary
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return nil }
        let image = NSImage(cgImage: cgImage, size: NSSize(width: cgImage.width, height: cgImage.height))
        cache.setObject(image, forKey: k)
        return image
    }
}

struct MarkdownImageBlock: View {
    let alt: String
    let url: String
    @Environment(MokunAppState.self) private var appState: MokunAppState?
    /// Display width of the fitted image; prompt + border shrink-wrap to this.
    @State private var fittedWidth: CGFloat?
    /// Decoded image delivered by the off-main cold-load task.
    @State private var loadedLocalImage: NSImage?
    /// The person pressed "Load image" for this remote address.
    @State private var remoteLoadRequested = false

    private static let maxImageSide: CGFloat = 420
    private static let placeholderSide: CGFloat = 240

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            imageContent

            if let fittedWidth,
               !alt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                MarkdownProseView(
                    alt,
                    lineSpacingScale: 0.08,
                    font: MokunTheme.chromeFont(MokunType.caption, weight: .medium),
                    foreground: MokunTheme.inkMuted
                )
                .frame(width: fittedWidth, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(8)
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.dimmed))
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        // Shrink-wrap to the image; do not expand to the chat column.
        .fixedSize(horizontal: true, vertical: false)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var imageContent: some View {
        if RemoteImagePolicy.isRemote(url), let imageURL = URL(string: url) {
            // Model-written addresses never load without a click.
            if remoteLoadRequested {
                remoteImage(imageURL)
            } else {
                remoteImagePlaceholder
            }
        } else if let fileURL = localImageURL {
            localImage(fileURL)
        } else {
            imageFallback
        }
    }

    /// The fetch happens only here, after the person asked for it.
    private func remoteImage(_ imageURL: URL) -> some View {
        AsyncImage(url: imageURL) { phase in
            switch phase {
            case .empty:
                MokunSpinner()
                    .frame(width: Self.placeholderSide, height: Self.placeholderSide * 0.66)
                    .onAppear { publishFittedWidth(Self.placeholderSide) }
            case .success(let image):
                fittedRemoteImage(image)
            case .failure:
                remoteImageUnavailable
            @unknown default:
                remoteImageUnavailable
            }
        }
    }

    private var remoteImagePlaceholder: some View {
        VStack(alignment: .leading, spacing: 8) {
            imageFallback
            let host = RemoteImagePolicy.hostLabel(url)
            Group {
                if host.isEmpty {
                    Text("Remote image")
                } else {
                    Text("Remote image from \(host)")
                }
            }
                .font(MokunTheme.chromeFont(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.middle)
            Button("Load image") { remoteLoadRequested = true }
                .controlSize(.small)
        }
        .frame(width: Self.placeholderSide, alignment: .leading)
    }

    @ViewBuilder
    private func localImage(_ fileURL: URL) -> some View {
        // Cold decode runs OFF the main thread via .task — a synchronous
        // NSImage(contentsOf:) in the body hitched the main thread once per
        // un-cached row (long transcripts re-decoded on every cache miss).
        if let cached = LocalImageCache.cached(for: fileURL) {
            fittedLocalImage(cached, fileURL: fileURL)
        } else {
            Color.clear
                .frame(width: Self.placeholderSide, height: Self.placeholderSide * 0.66)
                .task(id: url) {
                    let image = await Task.detached(priority: .userInitiated) {
                        LocalImageCache.image(for: fileURL)
                    }.value
                    guard let image else { return }
                    loadedLocalImage = image
                    publishFittedWidth(Self.fitSize(image.size, maxSide: Self.maxImageSide).width)
                }
        }
    }

    private func fittedRemoteImage(_ image: Image) -> some View {
        image
            .resizable()
            .scaledToFit()
            .frame(maxWidth: Self.maxImageSide, maxHeight: Self.maxImageSide)
            .background(
                GeometryReader { geo in
                    Color.clear
                        .preference(key: MarkdownImageFittedWidthKey.self, value: geo.size.width)
                }
            )
            .onPreferenceChange(MarkdownImageFittedWidthKey.self) { width in
                publishFittedWidth(width)
            }
    }

    /// A click shows the picture large, as it does for the picture of a step.
    private func fittedLocalImage(_ nsImage: NSImage, fileURL: URL) -> some View {
        let size = Self.fitSize(nsImage.size, maxSide: Self.maxImageSide)
        return Button {
            appState?.presentImage(path: fileURL.path)
        } label: {
            Image(nsImage: nsImage)
                .resizable()
                .scaledToFit()
                .frame(width: size.width, height: size.height)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityLabel(alt.isEmpty ? fileURL.lastPathComponent : alt)
        .onAppear { publishFittedWidth(size.width) }
    }

    private func publishFittedWidth(_ width: CGFloat) {
        guard width > 1 else { return }
        if fittedWidth != width { fittedWidth = width }
    }

    private var localImageURL: URL? {
        if url.hasPrefix("file://") { return URL(string: url) }
        if url.hasPrefix("/") { return URL(fileURLWithPath: url) }
        return nil
    }

    private var imageFallback: some View {
        HStack(spacing: 8) {
            Image(systemName: "photo")
                .font(MokunType.glyph(MokunIconSize.toolbar, weight: .medium))
                .accessibilityHidden(true)
            Text(alt.isEmpty ? url : alt)
                .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .medium))
                .lineLimit(2)
                .truncationMode(.middle)
        }
        .foregroundStyle(MokunTheme.inkMuted)
        .frame(width: Self.placeholderSide, alignment: .leading)
        .frame(minHeight: 90)
        .onAppear { publishFittedWidth(Self.placeholderSide) }
    }

    private var remoteImageUnavailable: some View {
        VStack(alignment: .leading, spacing: 8) {
            imageFallback
            Text("Image unavailable — check your network connection.")
                .font(MokunTheme.chromeFont(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .multilineTextAlignment(.leading)
        }
        .accessibilityLabel("Remote image unavailable")
    }

    private static func fitSize(_ raw: NSSize, maxSide: CGFloat) -> CGSize {
        let width = max(raw.width, 1)
        let height = max(raw.height, 1)
        let scale = min(maxSide / width, maxSide / height, 1)
        return CGSize(width: (width * scale).rounded(.down), height: (height * scale).rounded(.down))
    }
}

private struct MarkdownImageFittedWidthKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}
