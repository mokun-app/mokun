// Chat/ChatChromeViews.swift
// Small chrome views shared by the chat surface.

import SwiftUI

struct DisconnectedView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager

    var body: some View {
        // The one empty / error state at page scale, with its Retry action.
        MokunEmptyState(
            title: "Runtime not connected",
            message: .verbatim(disconnectedDetail),
            systemImage: "bolt.horizontal.circle",
            scale: .page
        ) {
            Button("Retry") {
                Task { @MainActor in
                    _ = try? await apiService.getState()
                }
            }
            .buttonStyle(MokunPrimaryButtonStyle())
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Runtime not connected. \(disconnectedDetail)")
    }

    private var disconnectedDetail: String {
        switch runtimeManager.state {
        case .crashed:
            return runtimeManager.errorMessage ?? String(localized: "The embedded runtime stopped unexpectedly. Retry or relaunch from the welcome screen.")
        case .launching, .relaunching:
            return String(localized: "Starting the embedded runtime…")
        default:
            return String(localized: "Mokun could not reach its embedded runtime. Retry, or quit and reopen the app.")
        }
    }
}

/// The lost-connection strip above the transcript. It appears once the link
/// has been down for a first reconnect delay, so a handover that lands within
/// it never flashes.
struct ConnectionLossNotice: View {
    let isLost: Bool
    let onRetry: () -> Void

    @State private var graceElapsed = false

    var body: some View {
        VStack(spacing: 0) {
            Color.clear
                .frame(height: 0)
                .task(id: isLost) {
                    graceElapsed = false
                    guard isLost else { return }
                    try? await Task.sleep(for: .seconds(MokunAPIService.reconnectBaseDelay))
                    graceElapsed = !Task.isCancelled
                }
            if isLost && graceElapsed {
                VStack(spacing: 0) {
                    ConnectionNoticeView(onRetry: onRetry)
                        .frame(maxWidth: MokunTheme.contentColumnWidth)
                }
                .windowAxisCentered()
                .padding(.horizontal, 24)
                .padding(.top, 8)
            }
        }
    }
}

struct ConnectionNoticeView: View {
    let onRetry: () -> Void

    var body: some View {
        MokunNoticeCard(
            tone: .info,
            isWorking: true,
            content: { MokunNoticeText(String(localized: "Reconnecting to runtime…")).lineLimit(2) },
            trailing: {
                Button("Retry", action: onRetry)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        )
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Reconnecting to runtime")
    }
}

struct MokunToastBanner: View {
    let message: MokunToastMessage
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: message.isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                .foregroundStyle(message.isError ? MokunTheme.danger : MokunTheme.success)
                .accessibilityLabel(message.isError ? MokunStatusKind.failed.label : MokunStatusKind.done.label)
            Text(message.text)
                .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(3)
            if let title = message.actionTitle, let action = message.action {
                Button(title) {
                    action()
                    onDismiss()
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Dismiss")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.popover, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.overlay)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.popover, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
        .frame(maxWidth: 380)
        .fixedSize(horizontal: false, vertical: true)
        .padding(20)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(message.text)
    }

    /// A floating card rises in and fades out; hosts overlay it at `.bottomTrailing` and animate with `MokunMotion.fade`.
    static var transition: AnyTransition {
        .opacity.combined(with: .offset(y: MokunMotion.isEnabled ? 8 : 0))
    }
}
