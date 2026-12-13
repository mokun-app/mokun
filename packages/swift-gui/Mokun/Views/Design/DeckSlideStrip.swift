import AppKit
import SwiftUI

/// The vertical list of a deck page's slides beside the preview: each picture with its number to the left, the slide the
/// page shows ringed, a click goes there, Command- or Shift-clicks gather a selection, a drag onto another slide
/// (or Move up / Move down) reorders; dragging a selected slide moves the whole selection as one block. Nothing shows for a page
/// that is not a deck. The slides are read again when the page was written.
struct DeckSlideStripColumn: View {
    @Environment(DesignTabStore.self) private var store

    static let width: CGFloat = 176

    var body: some View {
        let slides = store.deckStripSlides
        HStack(spacing: 0) {
            if !slides.isEmpty {
                DeckSlideStrip(
                    slides: slides,
                    shownIndex: store.preview.deckPosition?.index,
                    selection: store.deckStrip.selection,
                    canReorder: store.deckReorderLock == nil,
                    pictures: DeckSlidePictures(
                        image: { store.slideThumbnail($0) }, appear: { store.wantSlideThumbnail($0) },
                        disappear: { store.releaseSlideThumbnail($0) }
                    ),
                    onClick: { store.clickSlide($0, command: $1, shift: $2) },
                    onMove: { store.reorderSlide($0) }
                )
                .frame(width: Self.width)
                Rectangle()
                    .fill(MokunTheme.borderSoft.opacity(MokunOpacity.strong))
                    .frame(width: 1)
            }
        }
        .task(id: store.deckStripKey) { store.refreshDeckStrip() }
    }
}

/// Where a row gets its picture: read when drawn, asked for when the row appears, given up when it leaves.
struct DeckSlidePictures {
    let image: (DeckSlideNotes) -> NSImage?
    let appear: (DeckSlideNotes) -> Void
    let disappear: (DeckSlideNotes) -> Void
}

struct DeckSlideStrip: View {
    let slides: [DeckSlideNotes]
    let shownIndex: Int?
    let selection: Set<Int>
    let canReorder: Bool
    let pictures: DeckSlidePictures
    let onClick: (DeckSlideNotes, _ command: Bool, _ shift: Bool) -> Void
    let onMove: (DeckSlideOrder.Move?) -> Void

    /// A slide row (its selector) held over another row (its index).
    @State private var drag = PointerDragModel<String, Int>()

    /// The move a slide carried onto the row at `index` makes; nil when that row cannot move or nothing changes.
    private func dropMove(carrying selector: String, ontoRowAt index: Int) -> DeckSlideOrder.Move? {
        guard canReorder, let slide = slides.first(where: { $0.index == index }), !slide.selector.isEmpty else { return nil }
        return DeckSlideOrder.dropMove(carrying: selector, selection: selection, onto: slide, in: slides)
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 6) {
                ForEach(slides) { slide in
                    DeckSlideRow(
                        slide: slide, count: slides.count, isShown: slide.index == shownIndex,
                        isSelected: selection.contains(slide.index), pictures: pictures,
                        canReorder: canReorder && !slide.selector.isEmpty,
                        up: DeckSlideOrder.step(slide, by: -1, in: slides),
                        down: DeckSlideOrder.step(slide, by: 1, in: slides),
                        onClick: { onClick(slide, $0, $1) }, onMove: onMove,
                        insertion: drag.target == slide.index
                            ? drag.held.flatMap { dropMove(carrying: $0, ontoRowAt: slide.index)?.position } : nil
                    )
                    .pointerDragSource(
                        slide.selector, model: drag, isEnabled: canReorder && !slide.selector.isEmpty,
                        accepts: { dropMove(carrying: slide.selector, ontoRowAt: $0) != nil },
                        onDrop: { onMove(dropMove(carrying: slide.selector, ontoRowAt: $0)) }
                    )
                    .pointerDragTarget(slide.index, model: drag)
                }
            }
            .padding(8)
        }
        .background(MokunTheme.windowBackground)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Slides"))
    }
}

private struct DeckSlideRow: View {
    let slide: DeckSlideNotes
    let count: Int
    let isShown: Bool
    let isSelected: Bool
    let pictures: DeckSlidePictures
    let canReorder: Bool
    let up: DeckSlideOrder.Move?
    let down: DeckSlideOrder.Move?
    let onClick: (_ command: Bool, _ shift: Bool) -> Void
    let onMove: (DeckSlideOrder.Move?) -> Void
    /// Where the held slide would land next to this row; nil while none is over it.
    let insertion: DeckSlideOrder.Move.Position?

    private static let numberWidth: CGFloat = 20

    @State private var isHovered = false

    var body: some View {
        let ring = RoundedRectangle(cornerRadius: MokunRadius.thumbnail, style: .continuous)
        let title = slide.title.isEmpty ? String(localized: "Untitled slide") : slide.title
        Button {
            let flags = NSApp.currentEvent?.modifierFlags ?? []
            onClick(flags.contains(.command), flags.contains(.shift))
        } label: {
            HStack(alignment: .top, spacing: 6) {
                Text("\(slide.index + 1)")
                    .font(MokunType.chrome(MokunType.caption, weight: isShown ? .semibold : .medium))
                    .monospacedDigit()
                    .foregroundStyle(isShown ? MokunTheme.accent : MokunTheme.inkSecondary)
                    .frame(width: Self.numberWidth, alignment: .trailing)
                    .accessibilityHidden(true)
                DeckSlidePicture(image: pictures.image(slide))
                    .padding(2)
                    .overlay(
                        ring.stroke(
                            isShown ? MokunTheme.accentFill : (isSelected ? MokunTheme.accentFill.opacity(MokunOpacity.strong) : (isHovered ? MokunTheme.border : Color.clear)),
                            lineWidth: isShown || isSelected ? 2 : 1
                        )
                    )
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .onAppear { pictures.appear(slide) }
        .onChange(of: slide) { old, changed in
            pictures.disappear(old)
            pictures.appear(changed)
        }
        .onDisappear { pictures.disappear(slide) }
        .animation(MokunMotion.quick, value: isHovered)
        .overlay(alignment: insertion == .before ? .top : .bottom) {
            if insertion != nil {
                Capsule().fill(MokunTheme.accentFill).frame(height: 2).offset(y: insertion == .before ? -4 : 4)
            }
        }
        .contextMenu {
            if canReorder {
                Button("Move up") { onMove(up) }.disabled(up == nil)
                Button("Move down") { onMove(down) }.disabled(down == nil)
            }
        }
        .help(title)
        .accessibilityLabel(title)
        .accessibilityValue(String(localized: "Slide \(slide.index + 1) of \(count)"))
        .accessibilityAddTraits(isShown ? .isSelected : [])
        .modifier(DeckSlideMoveActions(canReorder: canReorder, up: up, down: down, onMove: onMove))
    }
}

/// A slide's picture at 16:9; a neutral field while it loads or when there is none.
struct DeckSlidePicture: View {
    let image: NSImage?

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.thumbnail, style: .continuous)
        shape
            .fill(MokunTheme.panelMuted)
            .aspectRatio(16.0 / 9.0, contentMode: .fit)
            .overlay {
                if let image {
                    Image(nsImage: image).resizable().scaledToFill()
                }
            }
            .clipShape(shape)
            .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
            .accessibilityHidden(true)
    }
}

private struct DeckSlideMoveActions: ViewModifier {
    let canReorder: Bool
    let up: DeckSlideOrder.Move?
    let down: DeckSlideOrder.Move?
    let onMove: (DeckSlideOrder.Move?) -> Void

    func body(content: Content) -> some View {
        content.accessibilityActions {
            if canReorder {
                Button("Move up") { onMove(up) }
                Button("Move down") { onMove(down) }
            }
        }
    }
}
