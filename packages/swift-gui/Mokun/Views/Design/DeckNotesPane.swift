import SwiftUI

/// The speaker notes of the slide a deck page shows, under the canvas like PowerPoint's notes pane:
/// a plain multi-line editor, a hairline above it and a handle that sizes it. Nothing shows for a
/// page that is not a deck, or while the notes are hidden (View › Hide Notes, the bar's Notes).
/// The text is written by `DeckNotesStore`; this view only lays it out.
struct DeckNotesDock: View {
    /// Height of the canvas column the pane shares with the page.
    let columnHeight: CGFloat
    /// The Design preview is in front (it stays mounted under the Canvas).
    let isShown: Bool

    @Environment(DesignTabStore.self) private var store
    @Environment(DesignViewerFocus.self) private var viewers
    @AppStorage(MokunDefaultsKey.designNotesVisible) private var isVisible = MokunDefaultsKey.Default.designNotesVisible

    private var isOffered: Bool { isShown && !store.deckStripSlides.isEmpty }

    var body: some View {
        VStack(spacing: 0) {
            if isOffered && isVisible {
                DeckNotesPane(columnHeight: columnHeight)
            }
        }
        .onChange(of: store.deckNotesSubject, initial: true) { _, subject in store.notes.follow(subject) }
        .onChange(of: isVisible) { _, visible in
            if !visible { store.notes.flush() }
        }
        .onChange(of: isOffered, initial: true) { _, offered in viewers.deckNotesOffered = offered }
        .onDisappear {
            viewers.deckNotesOffered = false
            store.notes.cancelPendingWork()
        }
    }
}

private struct DeckNotesPane: View {
    let columnHeight: CGFloat

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @AppStorage(MokunDefaultsKey.designNotesHeight) private var storedHeight = MokunDefaultsKey.Default.designNotesHeight
    @State private var dragHeight: CGFloat?

    private var height: CGFloat {
        DeckNotesMetrics.clamped(dragHeight.map(Double.init) ?? storedHeight, available: columnHeight)
    }

    var body: some View {
        VStack(spacing: 0) {
            resizeHandle
            DeckNotesEditor(
                text: Binding(get: { store.notes.draft }, set: { store.notes.edit($0) }),
                lock: store.deckNotesLock(running: apiService.currentState?.generating == true)
            )
        }
        .frame(height: height)
        .background(MokunTheme.windowBackground)
        .overlay(alignment: .top) { MokunDivider(strength: .section) }
    }

    private var resizeHandle: some View {
        ZStack {
            Color.clear.frame(maxWidth: .infinity).frame(height: 10)
            Capsule(style: .continuous)
                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.strong))
                .frame(width: 32, height: 3)
        }
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 1, coordinateSpace: .global)
                .onChanged { value in
                    dragHeight = DeckNotesMetrics.clamped(storedHeight - value.translation.height, available: columnHeight)
                }
                .onEnded { _ in
                    if let dragHeight { storedHeight = Double(dragHeight) }
                    dragHeight = nil
                }
        )
        .onHover { inside in MokunSplitCursor.setHovering(inside, cursor: .resizeUpDown) }
        .accessibilityLabel("Resize notes")
        .accessibilityValue("\(Int(height)) points")
        .accessibilityAdjustableAction { direction in
            let step = 40.0
            let next = direction == .increment ? Double(height) + step : Double(height) - step
            storedHeight = Double(DeckNotesMetrics.clamped(next, available: columnHeight))
        }
    }
}

private struct DeckNotesEditor: View {
    @Binding var text: String
    /// Why the notes cannot be edited now; nil when they can.
    let lock: String?

    var body: some View {
        TextEditor(text: $text)
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.ink)
            .scrollContentBackground(.hidden)
            .tint(MokunTheme.accent)
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
            .overlay(alignment: .topLeading) {
                if text.isEmpty {
                    Text("Click to add speaker notes")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.horizontal, 16)
                        .allowsHitTesting(false)
                }
            }
            .disabled(lock != nil)
            .help(lock ?? "")
            .accessibilityLabel("Speaker notes")
    }
}
