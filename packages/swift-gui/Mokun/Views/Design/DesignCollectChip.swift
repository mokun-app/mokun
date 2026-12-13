import SwiftUI

/// The chip over the bottom of a chat Canvas page while a Shift-/Cmd-/Ctrl-click is
/// collecting a selection: how many elements, "Ask in chat" for all of them as
/// one reference, "Quick edit" to change them with one sentence, and Cancel (Esc
/// does the same). The Design tab's selection bar takes the collection itself (`DesignCollectionBar`).
struct DesignCollectChip: View {
    /// What "Quick edit" does here (`DesignQuickEditStore`); nil offers none.
    struct QuickEdit {
        /// Why it waits (the disabled button's help); nil when it can be sent.
        var lock: String?
        var isSending: Bool
        /// Sends the sentence; true once the runtime took it.
        let send: (String) async -> Bool
    }

    let count: Int
    var quickEdit: QuickEdit? = nil
    let onAsk: () -> Void
    let onCancel: () -> Void

    @State private var isWriting = false
    @State private var sentence = ""

    var body: some View {
        HStack(spacing: 8) {
            Text("\(count) elements")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .monospacedDigit()
                .lineLimit(1)
                .padding(.leading, 4)
            if isWriting, let quickEdit {
                DesignQuickEditField(
                    text: $sentence, isSending: quickEdit.isSending, size: .mini,
                    onSend: { send(quickEdit) }, onCancel: { isWriting = false }
                )
                .frame(minWidth: 260)
            } else {
                Button("Ask in chat", action: onAsk)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                if let quickEdit {
                    Button("Quick edit") { isWriting = true }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                        .disabled(quickEdit.lock != nil)
                        .help(quickEdit.lock ?? String(localized: "Change them with one sentence"))
                }
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(
            Capsule()
                .fill(MokunTheme.panelBackground.opacity(0.96))
                .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 8, y: 3)
        )
        .overlay(Capsule().stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .padding(.horizontal, 16)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Selected elements")
    }

    private func send(_ quickEdit: QuickEdit) {
        let draft = sentence
        Task {
            // The sentence stays in the field until the runtime took it.
            guard await quickEdit.send(draft) else { return }
            if sentence == draft { sentence = "" }
            isWriting = false
        }
    }
}
