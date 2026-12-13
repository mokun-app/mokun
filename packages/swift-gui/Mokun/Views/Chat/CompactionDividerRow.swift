import MokunGUIKit
import SwiftUI

/// "Context compacted" divider of the transcript: a label between two fading
/// hairlines; a completed one opens to a compact digest card of what the model
/// continued from (an older runtime's raw summary as plain text).
struct CompactionDividerRow: View {
    let title: String
    let checkpoint: CompactionCheckpointPresentation
    @Environment(\.chatFontSize) private var fontSize
    @State private var isExpanded = false
    @State private var isHovered = false

    private var display: CompactionDividerDisplay { compactionDividerDisplay(for: checkpoint) }
    private var tint: Color { display.isFailed ? MokunTheme.danger.opacity(MokunOpacity.nearSolid) : MokunTheme.railInk }

    var body: some View {
        let display = display
        VStack(spacing: 8) {
            Button {
                guard display.isExpandable else { return }
                withAnimation(MokunMotion.standard) { isExpanded.toggle() }
            } label: {
                HStack(spacing: 10) {
                    line(leading: true)
                    HStack(spacing: 6) {
                        if display.isRunning {
                            MokunSpinner(size: .mini)
                        } else {
                            MokunSymbolImage(name: display.icon, pointSize: MokunIconSize.chevron, weight: .medium)
                        }
                        Text(title)
                            .font(MokunType.chatChrome(fontSize, offset: -3, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                        if display.isExpandable {
                            Image(systemName: "chevron.right")
                                .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                                .opacity(MokunOpacity.dimmed)
                                .rotationEffect(.degrees(isExpanded ? 90 : 0))
                                .accessibilityHidden(true)
                        }
                    }
                    .foregroundStyle(isHovered && display.isExpandable ? tint : tint.opacity(MokunOpacity.nearSolid))
                    line(leading: false)
                }
                .padding(.vertical, 4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .onHover { isHovered = $0 }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(display.isExpandable ? .isButton : [])

            if isExpanded, display.isExpandable {
                card(display)
                    .padding(.horizontal, 24)
                    .transition(.opacity)
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 4)
    }

    /// A hairline that fades out toward the outer edge.
    private func line(leading: Bool) -> some View {
        LinearGradient(
            colors: [Color.clear, MokunTheme.railInk.opacity(MokunOpacity.tintStrong)],
            startPoint: leading ? .leading : .trailing,
            endPoint: leading ? .trailing : .leading
        )
        .frame(height: 1)
        .accessibilityHidden(true)
    }

    private func card(_ display: CompactionDividerDisplay) -> some View {
        Group {
            if display.sections.isEmpty, let summary = display.summary {
                Text(summary)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 10) {
                    ForEach(Array(display.sections.enumerated()), id: \.offset) { index, section in
                        GridRow {
                            Text(section.heading)
                                .font(MokunType.chrome(MokunType.sectionLabel, weight: .medium))
                                .foregroundStyle(MokunTheme.railInk)
                                .lineLimit(2)
                                .frame(width: section.heading.isEmpty ? 0 : 76, alignment: .leading)
                            items(section, isFirst: index == 0)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                        .stroke(MokunTheme.borderSoft, lineWidth: 1)
                )
        )
    }

    @ViewBuilder
    private func items(_ section: CompactionDigestSection, isFirst: Bool) -> some View {
        if section.code {
            FlowLayout(spacing: 4) {
                ForEach(Array(section.items.enumerated()), id: \.offset) { _, item in
                    Text(item)
                        .font(MokunType.mono(MokunType.badge))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(
                            RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                                .fill(MokunTheme.inlineCodeFill)
                        )
                        .help(item)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(section.items.enumerated()), id: \.offset) { _, item in
                    Text(item)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(isFirst ? MokunTheme.ink : MokunTheme.inkSecondary)
                        .lineLimit(2)
                        .textSelection(.enabled)
                        .help(item)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }
}
