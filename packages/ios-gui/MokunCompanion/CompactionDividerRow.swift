import MokunGUIKit
import SwiftUI

/// "Context compacted" divider of the transcript (Mac `CompactionDividerRow`
/// twin): a label between two fading hairlines; a completed one opens to a
/// compact digest card. The title is the runtime's own text, already in the UI
/// language.
struct CompactionDividerRow: View {
    let title: String
    let checkpoint: CompactionCheckpointPresentation

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isExpanded = false

    private var display: CompactionDividerDisplay { compactionDividerDisplay(for: checkpoint) }
    private var tint: Color { display.isFailed ? CompanionTheme.danger.opacity(CompanionOpacity.nearSolid) : CompanionTheme.railInk }

    var body: some View {
        let display = display
        VStack(spacing: CompanionSpace.s8) {
            if display.isExpandable {
                Button {
                    Haptics.selection()
                    withAnimation(reduceMotion ? .easeOut(duration: 0.1) : .easeInOut(duration: 0.16)) {
                        isExpanded.toggle()
                    }
                } label: {
                    divider(display)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(.isButton)
            } else {
                divider(display)
            }

            if isExpanded, display.isExpandable {
                card(display)
                    .padding(.horizontal, CompanionSpace.s24)
                    .transition(.opacity)
            }
        }
        .padding(.vertical, CompanionSpace.s4)
    }

    private func divider(_ display: CompactionDividerDisplay) -> some View {
        HStack(spacing: CompanionSpace.s10) {
            line(leading: true)
            HStack(spacing: CompanionSpace.s6) {
                if display.isRunning {
                    CompanionWorkingDot().accessibilityHidden(true)
                } else {
                    Image(systemName: display.icon)
                        .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .medium))
                }
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                if display.isExpandable {
                    Image(systemName: "chevron.right")
                        .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                        .opacity(CompanionOpacity.dimmed)
                        .rotationEffect(.degrees(isExpanded ? 90 : 0))
                }
            }
            .foregroundStyle(tint)
            .layoutPriority(1)
            line(leading: false)
        }
        .padding(.vertical, CompanionSpace.s4)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func line(leading: Bool) -> some View {
        LinearGradient(
            colors: [Color.clear, CompanionTheme.railInk.opacity(CompanionOpacity.tintStrong)],
            startPoint: leading ? .leading : .trailing,
            endPoint: leading ? .trailing : .leading
        )
        .frame(height: 1)
        .frame(minWidth: CompanionSpace.s12)
        .accessibilityHidden(true)
    }

    private func card(_ display: CompactionDividerDisplay) -> some View {
        Group {
            if display.sections.isEmpty, let summary = display.summary {
                Text(summary)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                Grid(alignment: .topLeading, horizontalSpacing: CompanionSpace.s12, verticalSpacing: CompanionSpace.s10) {
                    ForEach(Array(display.sections.enumerated()), id: \.offset) { index, section in
                        GridRow {
                            Text(section.heading)
                                .companionFont(CompanionTheme.chrome(CompanionType.badge, weight: .medium))
                                .foregroundStyle(CompanionTheme.railInk)
                                .frame(width: section.heading.isEmpty ? 0 : 76, alignment: .leading)
                            items(section, isFirst: index == 0)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, CompanionSpace.s16)
        .padding(.vertical, CompanionSpace.s12)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
    }

    @ViewBuilder
    private func items(_ section: CompactionDigestSection, isFirst: Bool) -> some View {
        if section.code {
            CompactionChipFlow(spacing: CompanionSpace.s4) {
                ForEach(Array(section.items.enumerated()), id: \.offset) { _, item in
                    Text(item)
                        .companionFont(CompanionTheme.mono(CompanionType.badge))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .padding(.horizontal, CompanionSpace.s6)
                        .padding(.vertical, CompanionSpace.s2)
                        .background(
                            RoundedRectangle(cornerRadius: CompanionRadius.segment, style: .continuous)
                                .fill(CompanionTheme.inlineCodeFill)
                        )
                }
            }
        } else {
            VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                ForEach(Array(section.items.enumerated()), id: \.offset) { _, item in
                    Text(item)
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(isFirst ? CompanionTheme.ink : CompanionTheme.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }
}

/// Wrapping row of chips (the Mac `FlowLayout`).
private struct CompactionChipFlow: Layout {
    var spacing: CGFloat

    private func place(_ subviews: Subviews, width: CGFloat) -> (points: [CGPoint], size: CGSize) {
        var points: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, widest: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
            widest = max(widest, x - spacing)
        }
        return (points, CGSize(width: widest, height: y + rowHeight))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let laidOut = place(subviews, width: proposal.width ?? .infinity)
        return CGSize(width: proposal.width ?? laidOut.size.width, height: laidOut.size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let laidOut = place(subviews, width: bounds.width)
        for (subview, point) in zip(subviews, laidOut.points) {
            subview.place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), anchor: .topLeading, proposal: .unspecified)
        }
    }
}
