import SwiftUI

/// Floating table of contents pinned to the transcript's trailing edge: a
/// strip of short dashes, one per entry. While reading, the current dash is
/// darker and the mark moves from dash to dash — nothing grows. Only under
/// the pointer does a lens make the dashes around the focus longer and
/// darker, falling off smoothly (`ConversationOutlinePolicy` `dashWidth`),
/// like the Dock's magnification, with a preview card beside the strip
/// showing the entry under it. Clicking a dash scrolls to its anchor
/// message. Entries come from the runtime's `conversationOutline`.
struct ConversationOutlineTOC: View {
    let entries: [ConversationOutlineEntry]
    let currentIndex: Int?
    let maxStripHeight: CGFloat
    /// The anchor an outline jump is paging in; its dash pulses until it lands.
    var loadingAnchorMessageId: String?
    let onSelect: (Int) -> Void

    /// Fractional slot under the pointer; nil while it is elsewhere.
    @State private var pointerFocus: Double?

    init(
        entries: [ConversationOutlineEntry],
        currentIndex: Int?,
        maxStripHeight: CGFloat,
        loadingAnchorMessageId: String? = nil,
        pointerFocus: Double? = nil,
        onSelect: @escaping (Int) -> Void
    ) {
        self.entries = entries
        self.currentIndex = currentIndex
        self.maxStripHeight = maxStripHeight
        self.loadingAnchorMessageId = loadingAnchorMessageId
        self.onSelect = onSelect
        _pointerFocus = State(initialValue: pointerFocus)
    }

    private static let stripInset: CGFloat = 8
    /// The strip's laid-out width: the longest dash plus its inset on both sides.
    private static let stripWidth: CGFloat = ConversationOutlinePolicy.peakDashWidth + 2 * stripInset
    private static let cardGap: CGFloat = 10
    private static let cardWidth: CGFloat = 300

    var body: some View {
        let strip = ConversationOutlinePolicy.strip(count: entries.count, maxHeight: maxStripHeight)
        let currentSlot = currentIndex.flatMap { index in
            strip.dashEntryIndexes.firstIndex(of: ConversationOutlinePolicy.dashEntryIndex(for: index, in: strip))
        }
        // Small even dashes, the current one darker; the lens rises only
        // under the pointer.
        let focus = pointerFocus
        let previewSlot = pointerFocus.map { Int($0.rounded()) }

        VStack(alignment: .trailing, spacing: strip.gap) {
            ForEach(Array(strip.dashEntryIndexes.enumerated()), id: \.element) { slot, index in
                dash(entries[index], slot: slot, focus: focus, currentSlot: currentSlot) {
                    onSelect(index)
                }
            }
        }
        .frame(width: ConversationOutlinePolicy.peakDashWidth, alignment: .trailing)
        .padding(Self.stripInset)
        .contentShape(Rectangle())
        // The mark eases to the next dash; the pointer drives the lens directly
        // with a short ease, so it tracks without lag but never jumps.
        .animation(MokunMotion.standard, value: currentSlot)
        .onContinuousHover(coordinateSpace: .local) { phase in
            switch phase {
            case .active(let location):
                let next = ConversationOutlinePolicy.focus(atY: location.y - Self.stripInset, in: strip)
                withAnimation(MokunMotion.quick) { pointerFocus = next }
            case .ended:
                withAnimation(MokunMotion.standard) { pointerFocus = nil }
            }
        }
        .gesture(SpatialTapGesture().onEnded { tap in
            guard let slot = ConversationOutlinePolicy.focus(atY: tap.location.y - Self.stripInset, in: strip)
            else { return }
            onSelect(strip.dashEntryIndexes[Int(slot.rounded())])
        })
        .overlay(alignment: .topTrailing) {
            if let previewSlot, strip.dashEntryIndexes.indices.contains(previewSlot) {
                let entry = entries[strip.dashEntryIndexes[previewSlot]]
                let dashCenter = Self.stripInset
                    + ConversationOutlinePolicy.dashOffset(slot: previewSlot, in: strip)
                    + ConversationOutlinePolicy.dashHeight / 2
                previewCard(entry)
                    // A zero-height frame centers the card on its top line, so the
                    // offset puts the card's center on the hovered dash; the card's
                    // trailing edge sits `cardGap` left of the strip.
                    .frame(height: 0)
                    .offset(x: -(Self.stripWidth + Self.cardGap), y: dashCenter)
                    .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .trailing)))
                    .allowsHitTesting(false)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Conversation outline")
    }

    // MARK: Dashes

    private func dash(
        _ entry: ConversationOutlineEntry,
        slot: Int,
        focus: Double?,
        currentSlot: Int?,
        select: @escaping () -> Void
    ) -> some View {
        let isCurrent = slot == currentSlot
        let emphasis = ConversationOutlinePolicy.dashTone(slot: slot, focus: focus, currentSlot: currentSlot)
        // Light at rest, ink at the focus: the lens reads by length and tone.
        return Capsule()
            .fill(MokunTheme.border)
            .overlay(Capsule().fill(MokunTheme.ink).opacity(emphasis))
            .overlay {
                if entry.anchorMessageId == loadingAnchorMessageId { OutlineDashPulse() }
            }
            .frame(
                width: ConversationOutlinePolicy.dashWidth(slot: slot, focus: focus, isChapter: entry.isChapter),
                height: ConversationOutlinePolicy.dashHeight
            )
            .accessibilityElement()
            .accessibilityLabel(entry.title)
            .accessibilityAddTraits(isCurrent ? [.isButton, .isSelected] : .isButton)
            .accessibilityAction { select() }
    }

    // MARK: Preview

    private func previewCard(_ entry: ConversationOutlineEntry) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return VStack(alignment: .leading, spacing: 4) {
            Text(entry.title)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
            if let summary = entry.summary, !summary.isEmpty {
                Text(summary)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(width: Self.cardWidth, alignment: .leading)
        .background(
            shape
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.overlay)
                .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        )
        // One card that glides from dash to dash and swaps its text, not a new
        // card per entry.
        .animation(MokunMotion.quick, value: entry.id)
    }
}

/// The dash of an entry whose anchor is being paged in: the accent heartbeat
/// the app uses for "working on this right now".
private struct OutlineDashPulse: View {
    @State private var dim = false

    var body: some View {
        Capsule()
            .fill(MokunTheme.accent)
            .opacity(dim ? 0.35 : 1)
            .animation(MokunMotion.pulse, value: dim)
            .task { dim = MokunMotion.isEnabled }
    }
}
