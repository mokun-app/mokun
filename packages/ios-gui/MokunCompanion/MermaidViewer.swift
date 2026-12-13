// MermaidViewer.swift
// The in-app diagram viewer: a full-screen cover over the chat with a fitted, zoomable,
// pannable drawing. Opens at `MermaidLayout.viewerFit`; pinch zooms, a double tap toggles
// fit and 100 %, the close button dismisses it.

import MokunGUIKit
import SwiftUI

struct MermaidViewerRequest: Identifiable {
    let id = UUID()
    let diagram: MermaidDiagram
    let theme: MermaidTheme
}

@MainActor
@Observable
final class MermaidViewerModel {
    private(set) var scale: Double = 1
    @ObservationIgnored weak var surface: MermaidZoomScrollView?

    func attach(_ surface: MermaidZoomScrollView) {
        self.surface = surface
        surface.onScale = { [weak self] in self?.scale = $0 }
    }
}

struct MermaidViewer: View {
    let request: MermaidViewerRequest
    let close: () -> Void
    @State private var model = MermaidViewerModel()

    var body: some View {
        VStack(spacing: CompanionSpace.s0) {
            header
            Rectangle().fill(CompanionTheme.borderSoft).frame(height: 1)
            MermaidZoomSurface(diagram: request.diagram, background: request.theme.background, model: model)
                .accessibilityLabel(Text(String(localized: "Diagram")))
            Rectangle().fill(CompanionTheme.borderSoft).frame(height: 1)
            zoomBar
        }
        .background(CompanionTheme.panelBackground.ignoresSafeArea())
        .tint(CompanionTheme.ink)
        .accessibilityAction(.escape, close)
    }

    private var header: some View {
        HStack(spacing: CompanionSpace.s4) {
            MermaidIconButton(systemImage: "xmark", label: String(localized: "Close"), action: close)
            Spacer(minLength: 0)
            Text(percent)
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .monospacedDigit()
            Spacer(minLength: 0)
            MermaidExportMenu(diagram: request.diagram, theme: request.theme) {
                MermaidIconButton(systemImage: "square.and.arrow.up", label: String(localized: "Export diagram")).face
            }
        }
        .padding(.horizontal, CompanionSpace.s8)
        .padding(.vertical, CompanionSpace.s4)
    }

    private var zoomBar: some View {
        HStack(spacing: CompanionSpace.s6) {
            MermaidIconButton(systemImage: "minus", label: String(localized: "Zoom out")) { model.surface?.step(-1) }
            MermaidIconButton(systemImage: "plus", label: String(localized: "Zoom in")) { model.surface?.step(1) }
            Spacer(minLength: 0)
            textButton(String(localized: "Fit"), hint: String(localized: "Fit the diagram to the screen")) { model.surface?.fit() }
            textButton(String(localized: "100 %"), hint: String(localized: "Show at actual size")) { model.surface?.actualSize() }
        }
        .padding(.horizontal, CompanionSpace.s8)
        .padding(.vertical, CompanionSpace.s4)
    }

    private func textButton(_ title: String, hint: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .padding(.horizontal, CompanionSpace.s12)
                .frame(minHeight: 32)
                .background(CompanionTheme.chromeRaised, in: Capsule(style: .continuous))
                .overlay(Capsule(style: .continuous).stroke(CompanionTheme.borderSoft, lineWidth: 1))
                .frame(minHeight: MermaidIconButton.hitTarget)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(title))
        .accessibilityHint(Text(hint))
    }

    private var percent: String { "\(Int((model.scale * 100).rounded())) %" }
}

private struct MermaidZoomSurface: UIViewRepresentable {
    let diagram: MermaidDiagram
    let background: String
    let model: MermaidViewerModel

    func makeUIView(context: Context) -> MermaidZoomScrollView {
        let view = MermaidZoomScrollView(diagram: diagram, background: background)
        model.attach(view)
        return view
    }

    func updateUIView(_ view: MermaidZoomScrollView, context: Context) {}
}
