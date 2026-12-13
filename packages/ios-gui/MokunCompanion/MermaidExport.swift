// MermaidExport.swift
// Export of a drawn diagram through the share sheet: a standalone SVG file or a
// PNG at 2x. Files live in a throwaway temp folder that goes away with the sheet.

import MokunGUIKit
import SwiftUI
import UIKit
import WebKit

@MainActor
enum MermaidExport {
    enum Format {
        case svg, png
    }

    /// Writes the export into its own temp folder (so the shared file is plainly `diagram.svg`
    /// / `diagram.png`) and returns its URL, or nil when the file could not be made.
    static func file(_ format: Format, diagram: MermaidDiagram, theme: MermaidTheme) async -> URL? {
        let data: Data?
        switch format {
        case .svg: data = Data(MermaidSVG.standalone(diagram.svg, background: theme.background).utf8)
        case .png: data = await png(diagram, background: theme.background)
        }
        guard let data else { return nil }
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("mermaid-export-\(UUID().uuidString)", isDirectory: true)
        let url = folder.appendingPathComponent(format == .svg ? "diagram.svg" : "diagram.png")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: url, options: .atomic)
            return url
        } catch {
            NSLog("[mermaid] export failed: \(error.localizedDescription)")
            return nil
        }
    }

    /// The diagram at 2x on its own background, drawn by an offscreen web view at the natural size.
    static func png(_ diagram: MermaidDiagram, background: String, requestedScale: Double = 2) async -> Data? {
        guard let webView = MermaidSVGWebView.make(
            frame: CGRect(x: 0, y: 0, width: diagram.size.width, height: diagram.size.height)
        ) else { return nil }
        let scale = MermaidLayout.exportPixelScale(natural: diagram.size, requested: requestedScale)
        let waiter = MermaidLoadWaiter()
        webView.navigationDelegate = waiter
        webView.hostOffscreen()
        defer { webView.removeFromSuperview() }
        webView.load(diagram.svg, background: background)
        guard await waiter.finished() else { return nil }
        let configuration = WKSnapshotConfiguration()
        configuration.rect = webView.bounds
        // Points: the image carries `displayScale` pixels per point, so this yields `scale` pixels per CSS pixel.
        let displayScale = max(1, webView.traitCollection.displayScale)
        configuration.snapshotWidth = NSNumber(value: diagram.size.width * scale / displayScale)
        guard let image = try? await webView.takeSnapshot(configuration: configuration),
              let cgImage = image.cgImage else { return nil }
        return UIImage(cgImage: cgImage, scale: 1, orientation: .up).pngData()
    }
}

/// One-shot "the page finished loading" for an offscreen web view.
@MainActor
final class MermaidLoadWaiter: NSObject, WKNavigationDelegate {
    private var continuation: CheckedContinuation<Bool, Never>?
    private var result: Bool?
    private var timer: Task<Void, Never>?

    /// Resolves false when the page does not finish within the render deadline.
    func finished() async -> Bool {
        if let result { return result }
        timer = Task { @MainActor [weak self] in
            guard (try? await Task.sleep(for: MermaidRenderer.renderDeadline)) != nil else { return }
            self?.finish(false)
        }
        return await withCheckedContinuation { continuation = $0 }
    }

    private func finish(_ value: Bool) {
        timer?.cancel()
        if result != nil { return }
        result = value
        continuation?.resume(returning: value)
        continuation = nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish(true) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { finish(false) }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        finish(false)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { finish(false) }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(MermaidNavigation.policy(for: navigationAction))
    }
}

// MARK: - Share sheet

struct MermaidShareItem: Identifiable {
    let id = UUID()
    let url: URL
}

/// The export control: a menu (SVG | PNG 2x) that opens the share sheet for the made file.
struct MermaidExportMenu<Label: View>: View {
    let diagram: MermaidDiagram
    let theme: MermaidTheme
    @ViewBuilder let label: () -> Label

    @State private var item: MermaidShareItem?
    @State private var isPreparing = false

    var body: some View {
        Menu {
            Button(String(localized: "Export as SVG")) { share(.svg) }
            Button(String(localized: "Export as PNG (2x)")) { share(.png) }
        } label: {
            label()
        }
        .disabled(isPreparing)
        .accessibilityLabel(Text(String(localized: "Export diagram")))
        .sheet(item: $item) { shared in
            FileShareSheet(url: shared.url, deletesFolder: true) { item = nil }
                .presentationDetents([.medium, .large])
        }
    }

    private func share(_ format: MermaidExport.Format) {
        isPreparing = true
        Task {
            let url = await MermaidExport.file(format, diagram: diagram, theme: theme)
            isPreparing = false
            if let url { item = MermaidShareItem(url: url) }
        }
    }
}
