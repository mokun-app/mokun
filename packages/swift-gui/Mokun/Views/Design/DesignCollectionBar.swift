import SwiftUI

/// The bar over a Shift-/Cmd-/Ctrl-click's collection: how many elements, the one sentence that changes all
/// of them, and an x that drops the selection (Esc does the same).
struct DesignCollectionBar: View {
    let store: any DesignSelectBarModel
    let count: Int

    var body: some View {
        HStack(spacing: 6) {
            Text("\(count) elements")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .monospacedDigit()
                .lineLimit(1)
                .padding(.leading, 4)
            DesignSelectionBarSentence(store: store, pick: store.select.collected, onSent: { store.select.cancelCollecting() })
            MokunToolbarButton(systemImage: "xmark", help: "Cancel", size: MokunControlSize.miniIcon) {
                store.select.cancelCollecting()
            }
        }
        .designSelectionBarChrome()
        .onExitCommand { store.select.cancelCollecting() }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Selected elements")
    }
}
