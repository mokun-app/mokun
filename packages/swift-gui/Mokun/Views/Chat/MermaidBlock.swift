// Chat/MermaidBlock.swift
// A fenced ```mermaid block in an answer: the rendered diagram, sized by the shared
// MokunGUIKit policy (fit to the column, floor + horizontal pan, height cap with
// "Show all"), a hover toolbar (Diagram | Code, copy, export, viewer) and a code
// view that also stands in when the diagram cannot be drawn. The library is not
// loaded here — `MermaidRenderer` owns it.

import AppKit
import MokunGUIKit
import SwiftUI

struct MermaidBlock: View {
    let code: String

    @Environment(\.colorScheme) private var colorScheme
    @State private var rendered: (key: String, outcome: MermaidRenderOutcome)?
    @State private var showsCode = false
    @State private var isExpanded = false
    @State private var isHovering = false
    @State private var blockWidth: CGFloat = 0
    @State private var viewportHeight: CGFloat = 0
    @State private var scroll = MermaidScrollMetrics()
    @State private var position = ScrollPosition(edge: .leading)
    @State private var dragStartOffset: CGFloat?
    @State private var viewer: MermaidViewerRequest?
    @FocusState private var focusedControl: MermaidToolbar.Control?

    private static let padding: CGFloat = 12
    private static let placeholderHeight: CGFloat = 64
    private static let footerHeight: CGFloat = 28
    private static let fadeWidth: CGFloat = 24

    private var theme: MermaidTheme { MermaidRenderer.theme(for: PreviewTheme.current(colorScheme)) }

    private var renderKey: String { "\(theme.json)|\(code)" }

    /// Cached outcomes show on the first frame; a view that scrolled away and back never re-renders.
    /// A finished render only counts for the (theme, source) it was made for, so editing the
    /// source never shows the previous drawing while the new one renders.
    private var shown: MermaidRenderOutcome? {
        if let cached = MermaidRenderer.shared.cached(code, theme: theme) { return cached }
        guard let rendered, rendered.key == renderKey else { return nil }
        return rendered.outcome
    }

    var body: some View {
        let result = shown
        ZStack(alignment: .topTrailing) {
            content(result)
            toolbar(result)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MokunTheme.panelBackground)
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .onHover { isHovering = $0 }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { blockWidth = $0 }
        .background(MermaidViewportProbe { viewportHeight = $0 })
        .padding(.vertical, 6)
        .task(id: renderKey) {
            let key = renderKey
            let outcome = await MermaidRenderer.shared.render(code, theme: theme)
            guard !Task.isCancelled else { return }
            rendered = (key, outcome)
        }
        .mokunSheet(item: $viewer) { request in
            MermaidViewer(request: request) { viewer = nil }
        }
    }

    // MARK: - Content

    @ViewBuilder
    private func content(_ result: MermaidRenderOutcome?) -> some View {
        switch result {
        case nil:
            MokunSpinner()
                .frame(maxWidth: .infinity, minHeight: Self.placeholderHeight)
        case .diagram(let diagram):
            if showsCode {
                MermaidSourceView(code: code)
            } else {
                diagramView(diagram)
            }
        case .invalid, .unavailable:
            VStack(alignment: .leading, spacing: 0) {
                MermaidSourceView(code: code)
                Text("This diagram could not be drawn.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.horizontal, Self.padding)
                    .padding(.bottom, 8)
            }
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
            VStack(spacing: 0) {
                drawing(diagram, layout: layout)
                    .frame(height: height.height, alignment: .top)
                    .clipped()
                    .overlay(alignment: .bottom) { if height.isClipped { clipFade } }
                if height.canToggle, !height.isClipped { showLessRow }
            }
            .animation(MokunMotion.standard, value: isExpanded)
        }
    }

    @ViewBuilder
    private func drawing(_ diagram: MermaidDiagram, layout: MermaidInlineLayout) -> some View {
        let picture = MermaidSVGView(svg: diagram.svg, background: theme.background)
            .frame(width: layout.renderedSize.width, height: layout.renderedSize.height)
            .padding(Self.padding)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Diagram"))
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
                .pointerStyle(.grabIdle)
                .gesture(panGesture)
        } else {
            picture.frame(maxWidth: .infinity)
        }
    }

    private var panGesture: some Gesture {
        DragGesture(minimumDistance: 3)
            .onChanged { drag in
                let start = dragStartOffset ?? scroll.offset
                dragStartOffset = start
                let limit = max(0, scroll.content - scroll.viewport)
                position.scrollTo(x: min(max(start - drag.translation.width, 0), limit))
            }
            .onEnded { _ in dragStartOffset = nil }
    }

    private var edgeMask: some View {
        let fade = MermaidLayout.edgeFade(
            offset: Double(scroll.offset),
            viewportWidth: Double(scroll.viewport),
            contentWidth: Double(scroll.content)
        )
        return HStack(spacing: 0) {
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
                colors: [MokunTheme.panelBackground.opacity(0), MokunTheme.panelBackground],
                startPoint: .top,
                endPoint: .bottom
            )
            .frame(height: 64)
            .allowsHitTesting(false)
            MermaidToggleChip(title: String(localized: "Show all"), systemImage: "chevron.down") { setExpanded(true) }
                .padding(.bottom, 8)
        }
    }

    private var showLessRow: some View {
        MermaidToggleChip(title: String(localized: "Show less"), systemImage: "chevron.up") { setExpanded(false) }
            .frame(maxWidth: .infinity)
            .frame(height: Self.footerHeight)
    }

    private func setExpanded(_ value: Bool) {
        withAnimation(MokunMotion.standard) { isExpanded = value }
    }

    // MARK: - Toolbar

    @ViewBuilder
    private func toolbar(_ result: MermaidRenderOutcome?) -> some View {
        if let result {
            let visible = isHovering || focusedControl != nil
            let diagram: MermaidDiagram? = if case .diagram(let value) = result { value } else { nil }
            MermaidToolbar(
                code: code,
                theme: theme,
                diagram: diagram,
                showsCode: $showsCode,
                focus: $focusedControl,
                openViewer: {
                    guard let diagram else { return }
                    viewer = MermaidViewerRequest(diagram: diagram, theme: theme, source: code)
                }
            )
            .padding(8)
            .opacity(visible ? 1 : 0)
            .animation(MokunMotion.quick, value: visible)
            .allowsHitTesting(visible)
        }
    }
}

/// Horizontal scroll geometry of a panning block.
struct MermaidScrollMetrics: Equatable {
    var offset: CGFloat = 0
    var content: CGFloat = 0
    var viewport: CGFloat = 0
}

/// "Show all" / "Show less".
private struct MermaidToggleChip: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: systemImage)
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .accessibilityHidden(true)
                Text(title)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
            }
            .foregroundStyle(MokunTheme.inkSecondary)
            .padding(.horizontal, 10)
            .frame(height: MokunControlSize.miniIcon)
            .background(MokunTheme.chromeRaised, in: Capsule(style: .continuous))
            .overlay(Capsule(style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(.plain)
    }
}

/// The block's source in the app's own code block, without its frame or copy chip.
struct MermaidSourceView: View {
    let code: String

    var body: some View {
        CodeBlock(language: "mermaid", code: code, embedded: true)
    }
}

// MARK: - Viewport

/// Reports the visible height of the chat column the block sits in, live: the enclosing
/// scroll view's clip, or the window's content when there is none.
struct MermaidViewportProbe: NSViewRepresentable {
    let onChange: (CGFloat) -> Void

    func makeNSView(context: Context) -> ProbeView {
        ProbeView(onChange: onChange)
    }

    func updateNSView(_ view: ProbeView, context: Context) {
        view.onChange = onChange
    }

    final class ProbeView: NSView {
        var onChange: (CGFloat) -> Void
        // Removed in the nonisolated deinit.
        nonisolated(unsafe) private var token: NSObjectProtocol?

        init(onChange: @escaping (CGFloat) -> Void) {
            self.onChange = onChange
            super.init(frame: .zero)
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) {
            fatalError("init(coder:) is not supported")
        }

        deinit {
            if let token { NotificationCenter.default.removeObserver(token) }
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let token { NotificationCenter.default.removeObserver(token) }
            token = nil
            guard window != nil else { return }
            let target = enclosingScrollView?.contentView ?? window?.contentView
            guard let target else { return }
            target.postsFrameChangedNotifications = true
            token = NotificationCenter.default.addObserver(
                forName: NSView.frameDidChangeNotification,
                object: target,
                queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.report(target) }
            }
            report(target)
        }

        private func report(_ target: NSView) {
            let height = target.bounds.height
            guard height > 0 else { return }
            onChange(height)
        }
    }
}
