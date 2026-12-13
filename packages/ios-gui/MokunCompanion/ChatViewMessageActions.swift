import SwiftUI

/// What the quiet icon row under an answer can do; the chat wires each closure.
struct MessageActions {
    let copy: () -> Void
    let speak: () -> Void
    let isSpeaking: Bool
    /// Only on the last answer while no turn runs.
    let regenerate: (() -> Void)?
}

/// Copy, read aloud and (last answer) regenerate as bare icons.
struct MessageActionRow: View {
    let actions: MessageActions

    var body: some View {
        HStack(spacing: CompanionSpace.s0) {
            icon("doc.on.doc", String(localized: "Copy"), actions.copy)
            icon(
                actions.isSpeaking ? "speaker.slash" : "speaker.wave.2",
                actions.isSpeaking ? String(localized: "Stop reading") : String(localized: "Read aloud"),
                actions.speak)
            if let regenerate = actions.regenerate {
                icon("arrow.clockwise", String(localized: "Regenerate response"), regenerate)
            }
        }
        .padding(.leading, -(MessageActionRow.slotWidth - CompanionIconSize.control) / 2)
    }

    /// Each icon's slot: narrower than the 44 pt target so the glyphs sit close, the full height kept. @provenance design
    static let slotWidth: CGFloat = 32

    private func icon(_ symbol: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Image(systemName: symbol)
                .companionFont(CompanionTheme.chrome(CompanionIconSize.control))
                .foregroundStyle(CompanionTheme.inkMuted)
                .frame(width: Self.slotWidth, height: OpaqueChromeMetrics.side)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}
