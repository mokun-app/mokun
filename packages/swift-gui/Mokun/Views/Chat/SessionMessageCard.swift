// Chat/SessionMessageCard.swift
// A message another chat sent: a quiet card naming the sender, not a user bubble.

import MokunGUIKit
import SwiftUI

struct SessionMessageCard: View {
    let sender: SessionMessageSender
    /// The stored text, shown only when the runtime sent no separate body.
    let fallbackBody: String
    let timestamp: String

    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.proseFace) private var proseFace
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    private var bodyText: String {
        let body = sender.body?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return body.isEmpty ? fallbackBody : body
    }

    private var headline: String {
        guard let title = sender.title, !title.isEmpty else { return String(localized: "Message from another chat") }
        return String(localized: "Message from chat “\(title)”")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(action: openSender) {
                HStack(spacing: 8) {
                    MokunSymbolImage(name: "bubble.left.and.bubble.right", pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.accent)
                        .accessibilityHidden(true)
                    Text(headline)
                        .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            MarkdownText(bodyText, stripXml: false)
                .font(MokunTheme.bodyFont(fontSize, face: proseFace))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)

            Text(timestamp)
                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
        .padding(.horizontal, 20)
        .padding(.top, 14)
        .padding(.bottom, 16)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(headline)
        .accessibilityValue(bodyText)
    }

    private func openSender() {
        let id = sender.sessionId
        guard !id.isEmpty, id != apiService.displayedSessionId else { return }
        appState.selectedSessionId = id
        Task {
            let ok = (try? await apiService.switchSession(id: id)) ?? false
            if !ok {
                appState.showToast(String(localized: "Could not open the chat"), isError: true)
                appState.selectedSessionId = apiService.currentState?.sessionId
            }
        }
    }
}
