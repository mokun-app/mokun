// Chat/ComposerSendControls.swift
// The composer bar's trailing slot: Send, Stop (with its spinner) and the
// labelled Queue pill. What shows is decided by `ComposerSendState`.

import SwiftUI

struct ComposerSendControls: View {
    let state: ComposerSendState
    let isConnected: Bool
    let onSend: () -> Void
    let onStop: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 6) {
            if state.showsQueue { queuePill }
            switch state.primary {
            case .sendDisabled, .send: sendButton
            case .stop: stopButton
            case .stopping: stoppingIndicator
            }
        }
        .mokunSwap(on: state.primary)
    }

    private var canSend: Bool { state.primary == .send }

    private var sendButton: some View {
        Button(action: onSend) {
            Image(systemName: "arrow.up")
                .accessibilityHidden(true)
                .font(MokunType.glyph(MokunIconSize.toolbar, weight: .bold))
                .foregroundStyle(canSend ? MokunTheme.onAccent : MokunTheme.inkMuted.opacity(MokunOpacity.dimmed))
                .frame(width: MokunControlSize.regularIcon, height: MokunControlSize.regularIcon)
                .background {
                    if canSend {
                        MokunAccentFill(shape: Circle())
                    } else {
                        Circle()
                            .fill(MokunTheme.panelMuted)
                            .overlay(Circle().strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
                    }
                }
                .contentShape(Circle())
        }
        .buttonStyle(.mokunPressable)
        .disabled(!canSend)
        .accessibilityLabel(canSend ? String(localized: "Send message") : String(localized: "Send message, unavailable"))
        .help(isConnected ? String(localized: "Send") : String(localized: "Runtime is not connected"))
    }

    /// Lighter and smaller than Send: the run is the main event, not the control.
    private var stopButton: some View {
        Button(action: onStop) {
            stopFace {
                RoundedRectangle(cornerRadius: MokunRadius.glyph, style: .continuous)
                    .fill(MokunTheme.ink)
                    .frame(width: 7.5, height: 7.5)
            }
        }
        .buttonStyle(.mokunPressable)
        .accessibilityLabel("Stop generation")
        .help("Stop")
    }

    private var stoppingIndicator: some View {
        stopFace {
            if reduceMotion {
                Image(systemName: "hourglass")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .accessibilityHidden(true)
            } else {
                MokunSpinner(size: .mini)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Stopping generation")
        .help("Stopping…")
    }

    private func stopFace<Glyph: View>(@ViewBuilder glyph: () -> Glyph) -> some View {
        glyph()
            .frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)
            .background(Circle().fill(MokunTheme.chromeRaised))
            .overlay(Circle().strokeBorder(MokunTheme.border, lineWidth: 1))
            .contentShape(Circle())
    }

    private var queuePill: some View {
        Button(action: onSend) {
            HStack(spacing: 6) {
                Text("Queue")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                Text("⏎")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .foregroundStyle(MokunTheme.inkSecondary)
            .padding(.horizontal, 10)
            .frame(height: MokunControlSize.compactIcon)
            .background(Capsule(style: .continuous).fill(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid)))
            .overlay(Capsule(style: .continuous).strokeBorder(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .clipShape(Capsule(style: .continuous))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(.mokunPressable)
        .accessibilityLabel("Queue follow-up")
        .help("Queue follow-up — sends when this turn finishes")
    }
}
