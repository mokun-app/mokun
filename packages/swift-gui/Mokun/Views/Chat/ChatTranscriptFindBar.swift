import SwiftUI

struct ChatTranscriptFindBar: View {
    @Bindable var timeline: ChatTimelineViewModel
    var onQueryChange: () -> Void
    var onNext: () -> Void
    var onPrevious: () -> Void
    var onDismiss: () -> Void
    @FocusState private var fieldFocused: Bool

    /// A floating rounded card over the transcript's top edge (toast-banner
    /// look), not a flush strip — ChatView overlays it on the scroll region.
    var body: some View {
        let card = RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
        HStack(spacing: 6) {
            MokunSymbolImage(name: "magnifyingglass", pointSize: MokunIconSize.inline, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.leading, 2)
            TextField("Find in thread", text: $timeline.findQuery)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.label))
                .foregroundStyle(MokunTheme.ink)
                .focused($fieldFocused)
                .onSubmit { onNext() }
                .onChange(of: timeline.findQuery) { _, _ in
                    onQueryChange()
                }
                .onAppear { fieldFocused = true }
            Text(matchLabel)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .monospacedDigit()
                .frame(minWidth: 52, alignment: .trailing)
            MokunToolbarSeparator()
            MokunToolbarButton(systemImage: "chevron.up", help: "Previous match", size: buttonSize, action: onPrevious)
                .disabled(timeline.findMatchIds.isEmpty)
            MokunToolbarButton(systemImage: "chevron.down", help: "Next match", size: buttonSize, action: onNext)
                .disabled(timeline.findMatchIds.isEmpty)
            MokunToolbarButton(systemImage: "xmark", help: "Close find", size: buttonSize, action: onDismiss)
                .keyboardShortcut(.escape, modifiers: [])
        }
        .padding(.leading, 10)
        .padding(.trailing, 6)
        .padding(.vertical, 6)
        .frame(maxWidth: 420)
        .background(
            card
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.overlay)
                .overlay(card.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        )
    }

    private let buttonSize = MokunControlSize.miniIcon

    private var matchLabel: String {
        let query = timeline.findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return "" }
        guard !timeline.findMatchIds.isEmpty else { return String(localized: "No matches") }
        return String(localized: "\(timeline.findIndex + 1) of \(timeline.findMatchIds.count)")
    }
}
