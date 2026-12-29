import SwiftUI

/// What the element bar and the collection bar share: the floating card around their contents, the divider
/// between their groups, and the sentence field that changes what is picked.
extension View {
    /// The bar's surface: panel background, soft border, shadow.
    func designSelectionBarChrome() -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return padding(.horizontal, 6)
            .padding(.vertical, 4)
            .background(MokunTheme.panelBackground, in: shape)
            .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
            .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: 4)
    }
}

struct DesignSelectionBarDivider: View {
    var body: some View {
        Rectangle()
            .fill(MokunTheme.borderSoft)
            .frame(width: 1, height: MokunControlSize.miniIcon)
            .accessibilityHidden(true)
    }
}

/// "Mokun: what should change?": one sentence that changes `pick` now. Return sends it, Esc clears it; the
/// text stays until the runtime took it, and `onSent` ends the selection.
struct DesignSelectionBarSentence: View {
    let store: any DesignSelectBarModel
    let pick: DesignPreviewPick?
    let onSent: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var sentence = ""

    private static let width: CGFloat = 220
    private static let narrowest: CGFloat = 110

    var body: some View {
        DesignQuickEditField(
            text: $sentence, isSending: false, layout: .inline, size: .compact,
            focusesOnAppear: false, speaksToMokun: true, placeholder: "Mokun: what should change?",
            onSend: send, onCancel: { sentence = "" }
        )
        .frame(minWidth: Self.narrowest, idealWidth: Self.width, maxWidth: Self.width)
        // What a cancelled or refused request left in the field comes back with the bar.
        .onAppear {
            if let kept = store.quickEdit.takeKeptSentence(for: pick?.selector) { sentence = kept }
        }
        .disabled(store.quickEditLock != nil)
        .help(store.quickEditLock ?? String(localized: "Change it with one sentence"))
    }

    private func send() {
        guard let pick else { return }
        let draft = sentence
        Task {
            // The sentence stays in the field until the runtime took it.
            guard await store.sendQuickEdit(draft, pick: pick, shownChat: apiService.displayedSessionId) else { return }
            if sentence == draft { sentence = "" }
            // The user may have picked something else while the request ran.
            if store.select.isShowing(pick) { onSent() }
        }
    }
}
