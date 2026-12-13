// Chat/MermaidToolbar.swift
// The hover / focus toolbar of a Mermaid block and the export actions behind it.

import AppKit
import MokunGUIKit
import SwiftUI
import WebKit

struct MermaidToolbar: View {
    enum Control: Hashable {
        case diagram, code, copy, export, viewer
    }

    let code: String
    let theme: MermaidTheme
    /// Nil when the diagram could not be drawn: only copy remains.
    let diagram: MermaidDiagram?
    @Binding var showsCode: Bool
    var focus: FocusState<Control?>.Binding
    let openViewer: () -> Void

    @State private var copied = false

    var body: some View {
        HStack(spacing: 2) {
            if diagram != nil {
                MokunToolbarButton(
                    systemImage: "point.3.connected.trianglepath.dotted",
                    help: "Show diagram",
                    isActive: !showsCode
                ) { showsCode = false }
                .focused(focus, equals: .diagram)
                MokunToolbarButton(
                    systemImage: "chevron.left.forwardslash.chevron.right",
                    help: "Show source",
                    isActive: showsCode
                ) { showsCode = true }
                .focused(focus, equals: .code)
            }
            MokunToolbarButton(
                systemImage: copied ? "checkmark" : "doc.on.doc",
                help: "Copy diagram source",
                action: copySource
            )
            .focused(focus, equals: .copy)
            if let diagram {
                MokunToolbarMenu(systemImage: "square.and.arrow.up", help: "Export diagram") {
                    Button(String(localized: "Export as SVG")) { MermaidExport.saveSVG(diagram, theme: theme) }
                    Button(String(localized: "Export as PNG (2x)")) { MermaidExport.savePNG(diagram, theme: theme) }
                }
                .focused(focus, equals: .export)
                MokunToolbarButton(
                    systemImage: "arrow.up.left.and.arrow.down.right",
                    help: "Open in viewer",
                    action: openViewer
                )
                .focused(focus, equals: .viewer)
            }
        }
        .padding(2)
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid), in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .stroke(MokunTheme.borderSoft, lineWidth: 1)
        )
        .copyFeedback($copied)
    }

    private func copySource() {
        ChatRichCopy.copy(item: ChatRichCopy.Item(html: nil, plainText: code))
        copied = true
    }
}

// MARK: - Export

@MainActor
enum MermaidExport {
    static func saveSVG(_ diagram: MermaidDiagram, theme: MermaidTheme) {
        let file = MermaidSVG.standalone(diagram.svg, background: theme.background)
        Task {
            guard let url = await DesignTabStore.runSavePanel("diagram.svg") else { return }
            do {
                try file.write(to: url, atomically: true, encoding: .utf8)
            } catch {
                presentFailure(error.localizedDescription)
            }
        }
    }

    static func savePNG(_ diagram: MermaidDiagram, theme: MermaidTheme) {
        Task {
            guard let url = await DesignTabStore.runSavePanel("diagram.png") else { return }
            guard let data = await png(diagram, background: theme.background) else {
                presentFailure(String(localized: "The diagram could not be rendered to an image."))
                return
            }
            do {
                try data.write(to: url, options: .atomic)
            } catch {
                presentFailure(error.localizedDescription)
            }
        }
    }

    private static func presentFailure(_ reason: String) {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = String(localized: "Diagram export failed")
        alert.informativeText = reason
        alert.runModal()
    }

    /// The diagram at 2x on its own background, drawn by an offscreen web view at the natural size.
    static func png(_ diagram: MermaidDiagram, background: String, requestedScale: Double = 2) async -> Data? {
        let scale = MermaidLayout.exportPixelScale(natural: diagram.size, requested: requestedScale)
        let frame = CGRect(x: 0, y: 0, width: diagram.size.width, height: diagram.size.height)
        let loader = MermaidSVGLoader()
        let webView = loader.makeWebView(frame: frame)
        let waiter = MermaidLoadWaiter()
        webView.navigationDelegate = waiter
        loader.load(diagram.svg, background: background, into: webView)
        guard await waiter.finished() else { return nil }
        let configuration = WKSnapshotConfiguration()
        configuration.rect = frame
        // Points: the snapshot has `backing` pixels per point, so this yields `scale` pixels per CSS pixel.
        let backing = NSScreen.main?.backingScaleFactor ?? 2
        configuration.snapshotWidth = NSNumber(value: diagram.size.width * scale / backing)
        guard let image = try? await webView.takeSnapshot(configuration: configuration),
              let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        let rep = NSBitmapImageRep(cgImage: cgImage)
        rep.size = NSSize(width: Double(cgImage.width) / scale, height: Double(cgImage.height) / scale)
        return rep.representation(using: .png, properties: [:])
    }
}

/// One-shot "the page finished loading" for an offscreen web view.
@MainActor
final class MermaidLoadWaiter: NSObject, WKNavigationDelegate {
    private var continuation: CheckedContinuation<Bool, Never>?
    private var result: Bool?
    private var deadlineTask: Task<Void, Never>?

    /// @provenance cap — an SVG in a local page loads in milliseconds; this only ends a hung load.
    private static let loadDeadline: Duration = .seconds(15)

    func finished() async -> Bool {
        if let result { return result }
        deadlineTask = Task { [weak self] in
            try? await Task.sleep(for: Self.loadDeadline)
            self?.finish(false)
        }
        return await withCheckedContinuation { continuation = $0 }
    }

    private func finish(_ value: Bool) {
        guard result == nil else { return }
        result = value
        deadlineTask?.cancel()
        deadlineTask = nil
        continuation?.resume(returning: value)
        continuation = nil
    }

    /// This waiter replaces the web view's own navigation guard, so it applies the same policy.
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(ArtifactNavigationRouting.policy(for: navigationAction, allowedRoot: nil))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { finish(false) }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish(true) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { finish(false) }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        finish(false)
    }
}
