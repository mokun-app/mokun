// MermaidBlock.swift
// A fenced ```mermaid block in an answer: the rendered diagram, sized by the shared
// MokunGUIKit policy (fit to the column, floor + horizontal pan, height cap with
// "Show all"), an always-visible toolbar row above the drawing (Diagram | Code, copy,
// export, viewer) and a code view that also stands in when the diagram cannot be drawn.
// The library is not loaded here — `MermaidRenderer` owns it.

import MokunGUIKit
import SwiftUI
import UIKit

struct MermaidBlock: View {
    let code: String
    var proseSize: CGFloat = 17

    @Environment(\.colorScheme) private var colorScheme
    @State private var outcome: MermaidRenderOutcome?
    @State private var showsCode = false
    @State private var isExpanded = false
    @State private var blockWidth: CGFloat = 0
    @State private var viewportHeight: CGFloat = 0
    @State private var scroll = MermaidScrollMetrics()
    @State private var position = ScrollPosition(edge: .leading)
    @State private var viewer: MermaidViewerRequest?

    private static let padding: CGFloat = 12
    private static let placeholderHeight: CGFloat = 64
    private static let footerHeight: CGFloat = 44
    private static let fadeWidth: CGFloat = 24
    private static let clipFadeHeight: CGFloat = 64

    private var theme: MermaidTheme { MermaidRenderer.theme(isDark: colorScheme == .dark) }

    /// Cached outcomes show on the first frame; a view that scrolled away and back never re-renders.
    private var shown: MermaidRenderOutcome? {
        MermaidRenderer.shared.cached(code, theme: theme) ?? outcome
    }

    var body: some View {
        let result = shown
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            toolbar(result)
            content(result)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(CompanionTheme.panelBackground)
        .clipShape(RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                .stroke(CompanionTheme.borderSoft.opacity(CompanionOpacity.nearSolid), lineWidth: 1)
        )
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { blockWidth = $0 }
        .background(MermaidViewportProbe { viewportHeight = $0 })
        .task(id: "\(theme.json)|\(code)") { outcome = await MermaidRenderer.shared.render(code, theme: theme) }
        .fullScreenCover(item: $viewer) { request in
            MermaidViewer(request: request) { viewer = nil }
        }
    }

    // MARK: - Content

    @ViewBuilder
    private func content(_ result: MermaidRenderOutcome?) -> some View {
        switch result {
        case nil:
            ProgressView().controlSize(.small)
                .frame(maxWidth: .infinity, minHeight: Self.placeholderHeight)
        case .diagram(let diagram):
            if showsCode {
                CodeBlock(language: "mermaid", code: code, proseSize: proseSize, embedded: true)
            } else {
                diagramView(diagram)
            }
        case .invalid:
            failure(note: nil)
        case .unavailable(let reason):
            failure(note: reason)
        }
    }

    /// The source plus one muted line saying why there is no picture.
    private func failure(note: String?) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            CodeBlock(language: "mermaid", code: code, proseSize: proseSize, embedded: true)
            Text(note ?? String(localized: "This diagram could not be drawn."))
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
                .padding(.horizontal, Self.padding)
                .padding(.bottom, CompanionSpace.s8)
        }
    }

    @ViewBuilder
    private func diagramView(_ diagram: MermaidDiagram) -> some View {
        let inner = Double(max(0, blockWidth - 2 * Self.padding))
        let layout = MermaidLayout.inline(natural: diagram.size, availableWidth: inner)
        let drawingHeight = layout.renderedSize.height + 2 * Double(Self.padding)
        let height = MermaidLayout.height(
            contentHeight: drawingHeight,
            viewportHeight: Double(viewportHeight),
            isExpanded: isExpanded
        )
        if blockWidth <= 0 {
            Color.clear.frame(height: Self.placeholderHeight)
        } else {
            VStack(spacing: CompanionSpace.s0) {
                drawing(diagram, layout: layout)
                    .frame(height: height.height, alignment: .top)
                    .clipped()
                    .overlay(alignment: .bottom) { if height.isClipped { clipFade } }
                if height.canToggle, !height.isClipped { showLessRow }
            }
            .animation(.snappy, value: isExpanded)
        }
    }

    @ViewBuilder
    private func drawing(_ diagram: MermaidDiagram, layout: MermaidInlineLayout) -> some View {
        let picture = MermaidSVGView(svg: diagram.svg, background: theme.background)
            .frame(width: layout.renderedSize.width, height: layout.renderedSize.height)
            .padding(Self.padding)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(String(localized: "Diagram")))
            .accessibilityValue(Text(code))
        if layout.overflowsHorizontally {
            ScrollView(.horizontal, showsIndicators: false) { picture }
                .scrollPosition($position)
                .onScrollGeometryChange(for: MermaidScrollMetrics.self) {
                    MermaidScrollMetrics(
                        offset: $0.contentOffset.x,
                        content: $0.contentSize.width,
                        viewport: $0.containerSize.width
                    )
                } action: { scroll = $1 }
                .mask { edgeMask }
        } else {
            picture.frame(maxWidth: .infinity)
        }
    }

    private var edgeMask: some View {
        let fade = MermaidLayout.edgeFade(
            offset: Double(scroll.offset),
            viewportWidth: Double(scroll.viewport),
            contentWidth: Double(scroll.content)
        )
        return HStack(spacing: CompanionSpace.s0) {
            LinearGradient(colors: [fade.leading ? .clear : .black, .black], startPoint: .leading, endPoint: .trailing)
                .frame(width: Self.fadeWidth)
            Color.black
            LinearGradient(colors: [.black, fade.trailing ? .clear : .black], startPoint: .leading, endPoint: .trailing)
                .frame(width: Self.fadeWidth)
        }
    }

    private var clipFade: some View {
        ZStack(alignment: .bottom) {
            LinearGradient(
                colors: [CompanionTheme.panelBackground.opacity(0), CompanionTheme.panelBackground],
                startPoint: .top,
                endPoint: .bottom
            )
            .frame(height: Self.clipFadeHeight)
            .allowsHitTesting(false)
            MermaidToggleChip(title: String(localized: "Show all"), systemImage: "chevron.down") { setExpanded(true) }
                .padding(.bottom, CompanionSpace.s8)
        }
    }

    private var showLessRow: some View {
        MermaidToggleChip(title: String(localized: "Show less"), systemImage: "chevron.up") { setExpanded(false) }
            .frame(maxWidth: .infinity)
            .frame(height: Self.footerHeight)
    }

    private func setExpanded(_ value: Bool) {
        withAnimation(.snappy) { isExpanded = value }
    }

    // MARK: - Toolbar

    @ViewBuilder
    private func toolbar(_ result: MermaidRenderOutcome?) -> some View {
        if let result {
            let diagram: MermaidDiagram? = if case .diagram(let value) = result { value } else { nil }
            MermaidToolbar(
                code: code,
                theme: theme,
                diagram: diagram,
                showsCode: $showsCode,
                openViewer: {
                    guard let diagram else { return }
                    viewer = MermaidViewerRequest(diagram: diagram, theme: theme)
                }
            )
        }
    }
}

/// Horizontal scroll geometry of a panning block.
struct MermaidScrollMetrics: Equatable {
    var offset: CGFloat = 0
    var content: CGFloat = 0
    var viewport: CGFloat = 0
}

// MARK: - Viewport

/// Reports the visible height of the chat column the block sits in, live: the enclosing
/// scroll view, or the window when there is none.
struct MermaidViewportProbe: UIViewRepresentable {
    let onChange: (CGFloat) -> Void

    func makeUIView(context: Context) -> ProbeView {
        ProbeView(onChange: onChange)
    }

    func updateUIView(_ view: ProbeView, context: Context) {
        view.onChange = onChange
    }

    final class ProbeView: UIView {
        var onChange: (CGFloat) -> Void
        private var observation: NSKeyValueObservation?
        private var lastHeight: CGFloat = 0

        init(onChange: @escaping (CGFloat) -> Void) {
            self.onChange = onChange
            super.init(frame: .zero)
            isUserInteractionEnabled = false
            isAccessibilityElement = false
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) {
            fatalError("init(coder:) is not supported")
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            observation = nil
            guard let window else { return }
            let target: UIView = enclosingScrollView() ?? window
            report(target)
            // `bounds` changes with every scroll offset; only a changed height is reported.
            observation = target.observe(\.bounds, options: [.new]) { [weak self] view, _ in
                MainActor.assumeIsolated { self?.report(view) }
            }
        }

        private func enclosingScrollView() -> UIScrollView? {
            var view = superview
            while let current = view {
                if let scroll = current as? UIScrollView { return scroll }
                view = current.superview
            }
            return nil
        }

        private func report(_ target: UIView) {
            let height = target.bounds.height
            guard height > 0, height != lastHeight else { return }
            lastHeight = height
            onChange(height)
        }
    }
}
