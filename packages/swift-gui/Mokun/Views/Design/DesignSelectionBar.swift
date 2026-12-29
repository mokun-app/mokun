import SwiftUI

/// The selection bar over the page's frame: it follows the picked element (the page agent reports its box
/// while the page scrolls or resizes), above it, below it when there is no room, always inside the frame.
/// A collected selection gets its own bar at the box the agent reports for it, else along the page's bottom.
/// The Design tab and the chat Canvas show the same bar.
struct DesignSelectionBarLayer: View {
    let store: any DesignSelectBarModel
    let host: DesignPreviewHost
    let display: DesignPreviewDisplay

    @State private var barSize: CGSize = .zero

    var body: some View {
        ZStack(alignment: .topLeading) {
            DesignElementJobTags(store: store, host: host, display: display)
            barLayer
        }
    }

    @ViewBuilder
    private var barLayer: some View {
        let content = DesignSelectionBarContent.of(
            picked: store.select.picked, collectedCount: store.select.collectedCount, isTyping: store.edits.isTyping,
            unreachable: store.select.isPickedUnreachable)
        // An element a sentence is changing carries its tag instead of the bar.
        if let content, !isTagged(content) {
            let rect = host.selectionRect ?? (content.isCollection ? nil : store.select.pick?.rect)
            let placement = DesignSelectionBarPlacement.origin(
                of: rect, bar: barSize, bounds: display.frameSize, scale: display.scale)
            // The frame's whole width is on offer wherever the bar stands: its sentence field gives way in a narrow one.
            Color.clear
                .frame(width: display.frameSize.width, height: display.frameSize.height)
                .allowsHitTesting(false)
                .overlay(alignment: .topLeading) {
                    bar(content)
                        .fixedSize(horizontal: false, vertical: true)
                        .onGeometryChange(for: CGSize.self) { $0.size } action: { barSize = $0 }
                        // Until it is measured the bar has no place to be.
                        .opacity(barSize == .zero ? 0 : 1)
                        // Guides, not `offset`: the tooltips of the bar's icons stay where the icons are drawn.
                        .alignmentGuide(.leading) { _ in -placement.x }
                        .alignmentGuide(.top) { _ in -placement.y }
                }
        }
    }

    private func isTagged(_ content: DesignSelectionBarContent) -> Bool {
        let selector = content.isCollection ? store.select.collected?.selector : store.select.picked?.anchor.selector
        return selector.map { store.quickEdit.jobs.job(covering: $0) != nil } ?? false
    }

    @ViewBuilder
    private func bar(_ content: DesignSelectionBarContent) -> some View {
        switch content {
        case .element(let grips, let hint):
            if let picked = store.select.picked {
                DesignSelectionBar(
                    store: store, label: DesignElementName.plain(picked.anchor.label), grips: grips, hint: hint
                )
                .id(picked.anchor.selector)
            }
        case .collection(let count):
            DesignCollectionBar(store: store, count: count)
        }
    }
}

/// The compact bar of one picked element: the grips of its kind, one sentence to change it, Comment. Changes
/// apply as the user goes (`DesignEditStore`); nothing here confirms or cancels.
struct DesignSelectionBar: View {
    let store: any DesignSelectBarModel
    let label: String
    let grips: [DesignEditControl]
    let hint: DesignSelectionBarContent.Hint?

    /// The comment's text, held here so it survives closing the popover.
    @State private var text = ""

    var body: some View {
        VStack(spacing: 4) {
            HStack(spacing: 6) {
                if let picked = store.select.picked {
                    let kind = DesignElementKind(picked)
                    ForEach(grips, id: \.self) { grip in
                        DesignSelectionBarGrip(control: grip, kind: kind, store: store.edits)
                    }
                    if !grips.isEmpty { DesignSelectionBarDivider() }
                }
                DesignSelectionBarSentence(store: store, pick: store.select.pick, onSent: { store.select.close() })
                DesignSelectionBarDivider()
                commentButton
            }
            .designSelectionBarChrome()
            if let hint { hintLine(hint) }
        }
        .onExitCommand { store.select.close() }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Selected: \(label)")
    }

    private func hintLine(_ hint: DesignSelectionBarContent.Hint) -> some View {
        Text(hint == .editText ? "Double-click to edit the text" : DesignElementReachText.line)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            .lineLimit(1)
            // It lies over the page's own words.
            .padding(.horizontal, 8)
            .padding(.vertical, 2)
            .background(MokunTheme.panelBackground, in: Capsule())
            .overlay(Capsule().stroke(MokunTheme.borderSoft, lineWidth: 1))
    }

    // MARK: Comment

    private var commentButton: some View {
        ViewThatFits(in: .horizontal) {
            MokunToolbarLabelButton(
                title: MokunAction.designModeComment.label, systemImage: MokunAction.designModeComment.symbol,
                isActive: store.select.isCommenting, action: toggleComment)
            MokunToolbarButton(
                systemImage: MokunAction.designModeComment.symbol, help: MokunAction.designModeComment.label,
                isActive: store.select.isCommenting, action: toggleComment)
        }
        // Its word goes only once the sentence field is at its narrowest.
        .layoutPriority(1)
        .popover(
            isPresented: Binding(
                get: { store.select.isCommenting },
                set: { if !$0 { store.select.endComment() } }
            ),
            arrowEdge: .bottom
        ) {
            DesignCommentForm(
                comments: store.comments,
                text: $text,
                save: { await store.comments.add(text: $0) },
                onSaved: { store.select.close() }
            )
            .padding(12)
            .frame(width: 320)
        }
    }

    private func toggleComment() {
        if store.select.isCommenting { store.select.endComment() } else { store.select.beginComment() }
    }
}

/// The one line about an element the runtime cannot write to, on the bar and in the panel.
enum DesignElementReachText {
    static var line: LocalizedStringKey { "A script builds this element, so only Mokun can change it." }
}
