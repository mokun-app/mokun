import SwiftUI

/// Comment pins of the previewed page: Open and Done lists, one card per pin,
/// and one button handing every unsent note to Mokun (writing a comment
/// happens in the Selection tab). State lives in `DesignCommentsStore`; this
/// only lays it out. Mirrors Tauri `DesignCommentsPanel.tsx`.
struct DesignCommentsPanel: View {
    let comments: DesignCommentsStore
    let chatSessionId: String?
    /// The most a hosting card lets the list grow; nil fills the height the column offers.
    var maxListHeight: CGFloat?

    @State private var tab: DesignCommentsTab = .open

    var body: some View {
        let pins = comments.pins
        VStack(alignment: .leading, spacing: 10) {
            MokunSegmentedControl(
                segments: [
                    .init(value: DesignCommentsTab.open, title: "Open · \(pins.openPins.count)", help: "Comments still open"),
                    .init(value: DesignCommentsTab.done, title: "Done · \(pins.resolvedPins.count)", help: "Resolved comments")
                ],
                selection: tab,
                fillsWidth: true,
                accessibilityLabel: "Show comments"
            ) { tab = $0 }
            list(pins)
            if let error = comments.error { errorLine(error) }
            if tab == .open, comments.unsentCount > 0 { footer }
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: maxListHeight == nil ? .infinity : nil, alignment: .topLeading)
    }

    private func list(_ pins: DesignPins) -> some View {
        // The numbers the markers on the page show: pins whose element is still there.
        let numbers = pins.markerNumbers
        let shown = pins.pins(in: tab)
        return ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                if shown.isEmpty {
                    emptyState(hasPins: !pins.pins.isEmpty)
                }
                ForEach(shown) { pin in
                    DesignPinCard(pin: pin, number: numbers[pin.id], comments: comments, chatSessionId: chatSessionId)
                }
            }
        }
        .scrollIndicators(.hidden)
        .frame(maxHeight: maxListHeight)
    }

    @ViewBuilder
    private func emptyState(hasPins: Bool) -> some View {
        if tab == .done {
            mutedLine("Nothing done yet")
        } else if hasPins {
            mutedLine("No open comments")
        } else {
            DesignCommentTips()
        }
    }

    private func mutedLine(_ text: LocalizedStringResource) -> some View {
        MokunEmptyState(compact: text)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 4)
    }

    private func errorLine(_ error: String) -> some View {
        HStack(alignment: .top, spacing: 4) {
            Text(error)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            MokunToolbarButton(systemImage: "xmark", help: "Dismiss", size: MokunControlSize.miniIcon) {
                comments.clearError()
            }
        }
    }

    private var footer: some View {
        let unsent = comments.unsentCount
        return Button {
            Task { await comments.send(chatSessionId: chatSessionId) }
        } label: {
            Text(comments.isSending ? String(localized: "Sending…") : (unsent > 1 ? String(localized: "Hand \(unsent) notes to Mokun") : String(localized: "Hand 1 note to Mokun")))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
        .disabled(comments.isSending || comments.pins.send == nil)
        .padding(.top, 2)
    }
}

/// The first thing the Open tab says when a page has no comments yet.
private struct DesignCommentTips: View {
    private let steps: [LocalizedStringResource] = [
        "Click an element in the preview",
        "Write what should change, or just ask",
        "Mokun changes it and answers here"
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("How to work with Mokun")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("\(index + 1)")
                        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(MokunTheme.accent)
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                        .background(Circle().fill(MokunTheme.accent.opacity(MokunOpacity.tint)))
                    Text(step)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .designTipCard()
    }
}

extension View {
    /// A hint on the panel: padded, with a dashed outline.
    func designTipCard() -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
        return padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(shape.strokeBorder(MokunTheme.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
    }
}
