// Chat/MermaidViewer.swift
// The in-app diagram viewer: a sheet over the chat with a fitted, zoomable, pannable
// drawing. Opens at `MermaidLayout.viewerFit`; Esc or the close button dismisses it.

import AppKit
import MokunGUIKit
import SwiftUI

struct MermaidViewerRequest: Identifiable {
    let id = UUID()
    let diagram: MermaidDiagram
    let theme: MermaidTheme
    let source: String
    /// Most of the window, so the diagram opens large without covering its edges.
    let size: CGSize

    /// Share of the window the viewer takes. @provenance design — the chat stays visible around it.
    private static let windowShare: CGFloat = 0.9
    private static let minimumSize = CGSize(width: 640, height: 480)

    @MainActor
    init(diagram: MermaidDiagram, theme: MermaidTheme, source: String) {
        self.diagram = diagram
        self.theme = theme
        self.source = source
        let window = NSApp.keyWindow?.contentLayoutRect.size ?? CGSize(width: 1_100, height: 800)
        size = CGSize(
            width: max(Self.minimumSize.width, window.width * Self.windowShare),
            height: max(Self.minimumSize.height, window.height * Self.windowShare)
        )
    }
}

struct MermaidViewer: View {
    let request: MermaidViewerRequest
    let close: () -> Void
    @State private var model = ZoomPanModel()

    var body: some View {
        VStack(spacing: 0) {
            header
            Rectangle().fill(MokunTheme.borderSoft).frame(height: 1)
            MermaidZoomSurface(diagram: request.diagram, background: request.theme.background, model: model)
        }
        .frame(width: request.size.width, height: request.size.height)
        .background(MokunTheme.panelBackground)
    }

    private var header: some View {
        HStack(spacing: 4) {
            MokunToolbarButton(systemImage: "minus", help: "Zoom out") {
                model.surface?.step(-1)
            }
            .keyboardShortcut("-", modifiers: [])
            Text(percent)
                .font(MokunType.chrome(MokunType.label, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .monospacedDigit()
                .frame(minWidth: 48)
            MokunToolbarButton(systemImage: "plus", help: "Zoom in") {
                model.surface?.step(1)
            }
            .keyboardShortcut("+", modifiers: [])
            MokunToolbarSeparator()
            MokunToolbarLabelButton(
                title: "Fit",
                systemImage: "arrow.up.left.and.down.right.magnifyingglass",
                help: "Fit the diagram to the window"
            ) { model.surface?.fit() }
            .keyboardShortcut("0", modifiers: [])
            MokunToolbarLabelButton(
                title: "100 %",
                systemImage: "1.magnifyingglass",
                help: "Show at actual size"
            ) { model.surface?.actualSize() }
            Spacer(minLength: 0)
            MokunToolbarMenu(systemImage: "square.and.arrow.up", help: "Export diagram") {
                Button(String(localized: "Export as SVG")) { MermaidExport.saveSVG(request.diagram, theme: request.theme) }
                Button(String(localized: "Export as PNG (2x)")) { MermaidExport.savePNG(request.diagram, theme: request.theme) }
            }
            MokunToolbarButton(systemImage: "xmark", help: "Close", action: close)
                .keyboardShortcut(.cancelAction)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    private var percent: String { "\(Int((model.scale * 100).rounded())) %" }
}

private struct MermaidZoomSurface: NSViewRepresentable {
    let diagram: MermaidDiagram
    let background: String
    let model: ZoomPanModel

    func makeCoordinator() -> MermaidSVGLoader { MermaidSVGLoader() }

    func makeNSView(context: Context) -> ZoomPanScrollView {
        let svgView = context.coordinator.makeWebView()
        context.coordinator.load(diagram.svg, background: background, into: svgView)
        let view = ZoomPanScrollView(content: svgView, natural: diagram.size)
        view.claimsFocusOnAppear = true
        model.attach(view)
        return view
    }

    func updateNSView(_ view: ZoomPanScrollView, context: Context) {}
}
