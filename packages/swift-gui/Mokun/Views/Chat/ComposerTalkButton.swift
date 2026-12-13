// Chat/ComposerTalkButton.swift
// The composer's "Speak" control: a neutral button (waveform and word) between dictation and send
// that starts talk mode. It stays visible when speech cannot start, disabled with the reason.

import SwiftUI

struct ComposerTalkButton: View {
    let availability: TalkModeController.Availability
    var showsLabel = true
    let action: () -> Void

    var body: some View {
        let shape = Capsule(style: .continuous)
        Button(action: action) {
            HStack(spacing: 6) {
                MokunSymbolImage(name: symbol, pointSize: MokunIconSize.toolbar, weight: .medium)
                if showsLabel {
                    Text("Speak")
                        .font(MokunType.chrome(MokunType.label, weight: .medium))
                }
            }
            .foregroundStyle(MokunTheme.ink)
            .padding(.horizontal, showsLabel ? 12 : 8)
            .frame(height: MokunControlSize.regularIcon)
            .background(shape.fill(MokunTheme.panelMuted))
            .contentShape(shape)
        }
        .buttonStyle(MokunPressableButtonStyle())
        .focusable(false)
        .disabled(!isAvailable)
        .opacity(isAvailable ? 1 : MokunOpacity.dimmed)
        .help(helpText)
        .accessibilityLabel("Speak")
        .accessibilityHint(helpText)
    }

    private var isAvailable: Bool {
        if case .unavailable = availability { return false }
        return true
    }

    private var symbol: String {
        isAvailable ? "waveform" : "lock"
    }

    private var helpText: String {
        if case .unavailable(let reason) = availability { return reason }
        return String(localized: "Talk with Mokun out loud")
    }
}
