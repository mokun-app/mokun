import SwiftUI

/// One pin of the comments sidebar: its marker badge, the element it sits on,
/// a status chip, the text, and the pin's own actions. State lives in
/// `DesignCommentsStore`; the card reads one pin and calls back.
struct DesignPinCard: View {
    let pin: DesignPin
    /// The number the pin's marker shows on the page; nil when it has none (resolved, or its element is gone).
    let number: Int?
    let comments: DesignCommentsStore
    let chatSessionId: String?

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                DesignPinBadge(number: number, resolved: pin.resolved)
                if let moment = pin.moment {
                    Text(moment.caption)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(MokunTheme.accent)
                        .lineLimit(1)
                }
                Text(caption)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .help(pin.detached ? String(localized: "Its element is no longer on the page") : pin.anchor.label)
                let status = DesignPinStatus(
                    pin, working: comments.workingPinIds.contains(pin.id), queued: comments.queuedPinIds.contains(pin.id))
                MokunChip(tone: status.chipTone, size: .compact) {
                    if status == .working { MokunSpinner(size: .mini) }
                    Text(status.label).lineLimit(1)
                }
            }
            Text(pin.text)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
            actions
        }
        .padding(12)
        .background(shape.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .accessibilityElement(children: .contain)
    }

    private var caption: String {
        pin.detached && !pin.resolved
            ? String(localized: "\(pin.anchor.label) · element gone")
            : pin.anchor.label
    }

    private var actions: some View {
        HStack(spacing: 4) {
            if !pin.resolved && pin.sentAt == nil {
                Button("Ask Mokun to change") { send() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                    .disabled(comments.isSending)
                    .help("Send this comment to Mokun")
            }
            Spacer(minLength: 0)
            if pin.resolved {
                MokunToolbarButton(systemImage: "arrow.uturn.backward", help: "Reopen comment", size: MokunControlSize.miniIcon) {
                    comments.reopen(pin.id)
                }
            } else {
                if pin.sentAt != nil {
                    MokunToolbarButton(systemImage: MokunAction.designSendAgain.symbol, help: MokunAction.designSendAgain.label, size: MokunControlSize.miniIcon) {
                        send()
                    }
                    .disabled(comments.isSending)
                }
                MokunToolbarButton(systemImage: "checkmark", help: "Resolve comment", size: MokunControlSize.miniIcon) {
                    comments.resolve(pin.id)
                }
            }
            MokunToolbarButton(systemImage: "trash", help: "Delete comment", size: MokunControlSize.miniIcon) {
                comments.remove(pin.id)
            }
        }
    }

    private func send() {
        Task { await comments.send(chatSessionId: chatSessionId, pinIds: [pin.id]) }
    }
}

/// The marker's twin in the list: a teardrop (a circle with one sharp corner,
/// bottom-left) with the marker's number, a check once resolved, or a slashed
/// pin when the element left the page.
struct DesignPinBadge: View {
    let number: Int?
    let resolved: Bool

    private static let size: CGFloat = 22

    var body: some View {
        let tint = resolved ? MokunTheme.success : MokunTheme.accent
        let shape = UnevenRoundedRectangle(
            topLeadingRadius: Self.size / 2, bottomLeadingRadius: 0,
            bottomTrailingRadius: Self.size / 2, topTrailingRadius: Self.size / 2, style: .continuous
        )
        Group {
            if resolved {
                MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.chevron, weight: .bold)
                    .accessibilityLabel("Resolved")
            } else if let number {
                Text("\(number)")
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                    .monospacedDigit()
                    .accessibilityLabel("Pin \(number)")
            } else {
                MokunSymbolImage(name: "mappin.slash", pointSize: MokunIconSize.chevron, weight: .medium)
                    .accessibilityLabel("Not on the page any more")
            }
        }
        .foregroundStyle(tint)
        .frame(width: Self.size, height: Self.size)
        .background(shape.fill(tint.opacity(MokunOpacity.tint)))
        .overlay(shape.stroke(tint.opacity(MokunOpacity.faint), lineWidth: 1))
    }
}

extension DesignPinStatus {
    /// Note · Sent · Resolved, as the pin's own fields say it.
    var chipTone: MokunChipTone {
        switch self {
        case .note, .queued: .neutral
        case .sent, .working: .accent
        case .resolved: .success
        }
    }
}
