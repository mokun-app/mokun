// Chat/SpeechConsentSheet.swift
// The one-time consent before the first read-aloud or talk session: the voice is synthetic and
// its models come with terms of use. The runtime owns the terms' text and version.

import SwiftUI

struct SpeechConsentSheet: View {
    let request: SpeechConsentRequest
    let onAccept: () -> Void
    let onCancel: () -> Void

    @State private var showsTerms = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("The voice is synthetic. Its speech models come with terms of use that apply when you use it.")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)

            if showsTerms {
                ScrollView {
                    Text(request.terms.text)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                }
                .frame(height: 220)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).fill(MokunTheme.panelMuted)
                )
            } else {
                Button("Read terms") { showsTerms = true }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }

            HStack(spacing: 8) {
                Spacer(minLength: 0)
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Button("Understood", action: onAccept)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
            }
            .mokunActionRow()
        }
        .padding(24)
        .frame(width: 440)
        .background(MokunTheme.panelBackground)
    }
}
