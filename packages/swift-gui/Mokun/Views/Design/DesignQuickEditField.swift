import SwiftUI

/// The sentence of a quick edit. Return sends it. The Canvas's collect chip shows it with Apply and Cancel
/// (`.buttons`); the selection bar shows the field alone (`.inline`), in the accent look of what talks to
/// Mokun (`speaksToMokun`): Esc clears it and a spinner stands in while the runtime works. The owner decides what sending does and keeps the text until the
/// runtime took it.
struct DesignQuickEditField: View {
    enum Layout { case buttons, inline }

    @Binding var text: String
    /// The runtime is working on it: the field waits.
    let isSending: Bool
    var layout: Layout = .buttons
    /// The field and its two buttons share one step.
    var size: MokunButtonSize = .medium
    /// The field takes the focus when it appears; the selection bar leaves it to the page.
    var focusesOnAppear = true
    /// The accent stroke and tint and the sparkle: this field is a request to Mokun.
    var speaksToMokun = false
    var placeholder: LocalizedStringResource = "Say what to change…"
    let onSend: () -> Void
    let onCancel: () -> Void

    @FocusState private var focused: Bool

    @ViewBuilder
    private var field: some View {
        let input = TextField(String(localized: placeholder), text: $text).focused($focused)
        if speaksToMokun {
            HStack(spacing: 6) {
                MokunSymbolImage(name: "sparkle", pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(MokunTheme.accent)
                    .accessibilityHidden(true)
                input
                    .textFieldStyle(.plain)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .accentColor(MokunTheme.accent)
            }
            .padding(.horizontal, 10)
            .frame(height: size.height)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .fill(MokunTheme.accent.opacity(MokunOpacity.tint))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                            .stroke(MokunTheme.accentFill.opacity(MokunOpacity.tintStrong), lineWidth: 1)
                    )
            )
        } else {
            input.mokunTextFieldChrome(height: size.height)
        }
    }

    var body: some View {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        HStack(spacing: 6) {
            field
                .onSubmit { if !trimmed.isEmpty && !isSending { onSend() } }
                .onKeyPress(.escape) {
                    guard !text.isEmpty else { return .ignored }
                    onCancel()
                    return .handled
                }
                .disabled(isSending)
                .accessibilityLabel("Quick edit")
            if layout == .inline {
                if isSending { MokunSpinner(size: .mini) }
            } else {
                Button(isSending ? String(localized: "Applying…") : MokunAction.designApplyEdit.text(), action: onSend)
                    .buttonStyle(MokunPrimaryButtonStyle(size: size))
                    .disabled(trimmed.isEmpty || isSending)
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle(size: size))
                    .disabled(isSending)
            }
        }
        .mokunFocusOnAppear(focusesOnAppear) { focused = true }
    }
}
