import AppKit
import MokunGUIKit
import SwiftUI

/// Rendered Markdown of the live buffer (Split / Preview modes).
struct EditorMarkdownPreview: View {
    let content: String

    var body: some View {
        ScrollView {
            MarkdownText(content, cachesParse: false)
                .textSelection(.enabled)
                .frame(maxWidth: 760, alignment: .leading)
                .padding(.horizontal, 24)
                .padding(.vertical, 20)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.faint))
    }
}

/// A file the Canvas can show (table, notebook, PDF, Office, audio, video), by the same renderer.
struct EditorFilePreview: View {
    let path: String
    let renderer: CanvasRenderer
    /// The file's modification date: a rewrite on disk changes it, which re-reads the file.
    let revision: Date?

    var body: some View {
        CanvasFileBody(
            artifact: InspectorArtifact(id: path, path: path, source: "", origin: .generated),
            renderer: renderer,
            contentRevision: Int((revision?.timeIntervalSince1970 ?? 0) * 1000)
        )
        .id(path)
    }
}

/// Image files (and the SVG preview mode): fitted to the pane and following its size until
/// the user zooms (pinch, mouse wheel, ⌘ + scroll, double-click toggles fit / 100 %);
/// checkerboard behind transparency, pixel size, file size and zoom in the corner.
struct EditorImagePreview: View {
    /// Absolute path for raster images; SVG previews render from `svgSource`.
    let path: String?
    var svgSource: String?
    let fileSize: Int?
    /// The file's modification date: a rewrite on disk changes it, which reloads the image.
    var revision: Date?

    @State private var image: NSImage?
    @State private var failed = false
    @State private var zoom = ZoomPanModel()

    private var loadKey: String { (path ?? "") + "\u{1}" + (svgSource.map { String($0.hashValue) } ?? "")
        + "\u{1}" + String(revision?.timeIntervalSince1970 ?? 0) }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            CheckerboardBackground()
            if let image {
                ImageZoomSurface(image: image, model: zoom)
                    .id(ObjectIdentifier(image))
                Text(caption(for: image))
                    .font(MokunTheme.chromeFont(MokunType.badge, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .monospacedDigit()
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(.regularMaterial, in: Capsule())
                    .padding(12)
                    .allowsHitTesting(false)
            } else if failed {
                MokunEmptyState(
                    systemImage: "photo.badge.exclamationmark",
                    title: "Cannot display image",
                    text: "The file could not be decoded as an image."
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: loadKey) { load() }
    }

    private func load() {
        failed = false
        if let svgSource {
            image = svgSource.data(using: .utf8).flatMap { NSImage(data: $0) }
        } else if let path {
            image = NSImage(contentsOf: URL(fileURLWithPath: path))
        } else {
            image = nil
        }
        failed = image == nil
    }

    private func caption(for image: NSImage) -> String {
        let pixels = image.representations.first.map { "\($0.pixelsWide) × \($0.pixelsHigh)" }
            ?? "\(Int(image.size.width)) × \(Int(image.size.height))"
        let size = fileSize.map { " · " + ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) } ?? ""
        return pixels + size + " · \(Int((zoom.scale * 100).rounded())) %"
    }
}

private struct ImageZoomSurface: NSViewRepresentable {
    let image: NSImage
    let model: ZoomPanModel

    func makeNSView(context: Context) -> ZoomPanScrollView {
        let natural = MermaidSize(width: Double(image.size.width), height: Double(image.size.height))
        let view = ZoomPanScrollView(content: ZoomPanImageView(image: image), natural: natural)
        model.attach(view)
        return view
    }

    func updateNSView(_ view: ZoomPanScrollView, context: Context) {}
}

/// The image inside a `ZoomPanScrollView`: scaled to its frame, animated GIFs play, and
/// the surface takes every mouse event.
private final class ZoomPanImageView: NSImageView {
    /// Images narrower than this draw with hard pixel edges when enlarged.
    /// @provenance design — icon and pixel-art sizes; photos stay smooth.
    private static let pixelArtWidth: CGFloat = 64

    convenience init(image: NSImage) {
        self.init(frame: .zero)
        self.image = image
        imageScaling = .scaleAxesIndependently
        animates = true
        isEditable = false
    }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func draw(_ dirtyRect: NSRect) {
        let pixelated = (image?.size.width ?? Self.pixelArtWidth) < Self.pixelArtWidth
        NSGraphicsContext.current?.imageInterpolation = pixelated ? .none : .high
        super.draw(dirtyRect)
    }
}

private struct CheckerboardBackground: View {
    var body: some View {
        Canvas { context, size in
            let cell: CGFloat = 10
            let light = Color.gray.opacity(MokunOpacity.hoverFill)
            let dark = Color.gray.opacity(MokunOpacity.tint)
            for row in 0..<Int(ceil(size.height / cell)) {
                for column in 0..<Int(ceil(size.width / cell)) {
                    let rect = CGRect(x: CGFloat(column) * cell, y: CGFloat(row) * cell, width: cell, height: cell)
                    context.fill(Path(rect), with: .color((row + column).isMultiple(of: 2) ? light : dark))
                }
            }
        }
    }
}

/// Binary / oversized files: say why, offer the external app.
struct EditorUnsupportedFileView: View {
    let tab: WorkspaceEditorTab

    var body: some View {
        VStack(spacing: 12) {
            MokunEmptyState(
                systemImage: tab.kind == .tooLarge ? "doc.badge.ellipsis" : "doc.zipper",
                title: .verbatim(tab.kind == .tooLarge ? String(localized: "File too large") : String(localized: "Binary file")),
                text: .verbatim(tab.loadError ?? String(localized: "This file cannot be shown here."))
            )
            if let path = tab.absolutePath {
                HStack(spacing: 8) {
                    Button("Open in Default App") {
                        NSWorkspace.shared.open(URL(fileURLWithPath: path))
                    }
                    Button("Reveal in Finder") {
                        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
                    }
                }
                .controlSize(.small)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
