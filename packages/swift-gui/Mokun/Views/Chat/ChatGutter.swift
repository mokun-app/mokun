// Chat/ChatGutter.swift
// Shared horizontal rhythm for chat chrome rows (thinking, tools, work, status).

import SwiftUI

enum ChatGutter {
    static let rowHorizontal: CGFloat = 20
    static let iconColumn: CGFloat = 12
    static let headerPaddingH: CGFloat = 6
    static let detailIndent: CGFloat = 18
    static let expandedContentLeading: CGFloat = 20
}

/// Shared metrics for the wipe-ellipsis + microcopy pulse (rail and orphan status).
enum TurnActivityMetrics {
    static let iconSize: CGFloat = 14
    static let columnWidth: CGFloat = 22
    static let iconTextGap: CGFloat = 10
    static let rowSpacing: CGFloat = 11
    static let groupSpacing: CGFloat = 14
    static let rowMinHeight: CGFloat = 22
    /// Left of every row's glyph: the disclosure chevron sits here, and a row that does not open keeps
    /// the same empty width, so glyphs line up.
    static let gutterWidth: CGFloat = 12
    /// The step an open group's rows sit right of its header: they start where the header's glyph column starts.
    static let railIndent: CGFloat = gutterWidth + columnWidth
    /// The group's hairline runs under the header glyph's centre.
    static let hairlineInset: CGFloat = gutterWidth + columnWidth / 2
    /// The dot that starts a beat, centred on the hairline.
    static let beatDot: CGFloat = 5
    /// Between the beats of an open group: a step more than between rows, so each beat reads as one.
    static let beatSpacing: CGFloat = 16
}

/// Thoughts longer than this start collapsed: laying out a 100k-char selectable
/// `Text` on every mount (and remount on scroll-back) is the dominant cost.
let thinkingAutoExpandMaxCharacters = 6_000

func thinkingStartsExpanded(_ reasoning: String, deferred: Bool) -> Bool {
    // Deferred bodies are the ones the runtime judged heavy.
    !deferred && reasoning.utf8.count <= thinkingAutoExpandMaxCharacters
}

/// Collapsed thought line: always the HEAD of the thought, so a live row
/// reads as one stable line instead of a scrolling ticker.
func thinkingPreviewText(_ text: String, limit: Int = 92) -> String {
    if looksLikeStructuredToolEnvelope(text) { return "" }
    let stripped = displayableReasoningText(thinkingPreviewWindow(text, limit: limit))
        .replacingOccurrences(of: "\n", with: " ")
        .replacingOccurrences(of: #"```[\s\S]*?```"#, with: " ", options: .regularExpression)
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    guard !stripped.isEmpty else { return "" }
    if stripped.count <= limit { return stripped }
    return String(stripped.prefix(limit)).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
}

/// The preview only shows the first `limit` characters, so sanitize a bounded
/// head window instead of the whole (possibly 100k-char) thought. The window
/// is aligned to the full text's ``` pairing, so fenced blocks drop out
/// exactly as they would in a full pass.
func thinkingPreviewWindow(_ text: String, limit: Int) -> String {
    let budget = max(limit * 16, 1_500)
    guard text.utf8.count > budget * 4 else { return text }
    var window = text.prefix(budget)
    if !fenceMarkerCount(in: window).isMultiple(of: 2),
       let open = window.range(of: "```", options: .backwards) {
        // A fence opened here closes past the window: a full pass removes it.
        window = window[..<open.lowerBound]
    }
    return String(window)
}

/// Count of ``` markers, byte-scanned (no regex, no allocation).
func fenceMarkerCount(in text: Substring) -> Int {
    var count = 0
    var run = 0
    for byte in text.utf8 {
        if byte == UInt8(ascii: "`") {
            run += 1
            if run == 3 {
                count += 1
                run = 0
            }
        } else {
            run = 0
        }
    }
    return count
}

struct ThinkingRowChrome<ExpandedContent: View>: View {
    let preview: String
    @Binding var expanded: Bool
    var showActivityDots = false
    var showChevron = true
    var showHoverChrome = false
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var titleOverride: String? = nil
    @ViewBuilder var expandedContent: () -> ExpandedContent

    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isHovering = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button {
                withAnimation(MokunMotion.standard) {
                    expanded.toggle()
                }
            } label: {
                HStack(alignment: .center, spacing: 8) {
                    Image(systemName: "brain")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -3), weight: .medium))
                        .foregroundStyle(MokunTheme.railInk)
                        .frame(width: ChatGutter.iconColumn, height: ChatGutter.iconColumn)
                        .accessibilityHidden(true)

                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 6) {
                            if showActivityDots {
                                TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
                                    ActivityShimmeringText(
                                        text: titleOverride ?? generationIdlePhrase(
                                            at: context.date,
                                            mode: mode,
                                            submitTopic: submitTopic
                                        ),
                                        font: MokunType.chatUi(fontSize, weight: .semibold),
                                        active: !reduceMotion,
                                        baseColor: MokunTheme.railInk
                                    )
                                }
                            } else {
                                Text(titleOverride ?? String(localized: "Thought"))
                                    .font(MokunType.chatUi(fontSize, weight: .semibold))
                                    .foregroundStyle(MokunTheme.railInk)
                                    .lineLimit(1)
                            }
                        }

                        if !preview.isEmpty {
                            Text(preview)
                                .font(MokunType.chatUi(fontSize))
                                .foregroundStyle(MokunTheme.railInk)
                                .lineLimit(1)
                        }
                    }

                    Spacer(minLength: 0)

                    if showChevron {
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                            .foregroundStyle(MokunTheme.railInk)
                            .rotationEffect(.degrees(expanded ? 90 : 0))
                            .accessibilityHidden(true)
                    }
                }
                .padding(.horizontal, ChatGutter.headerPaddingH)
                .padding(.vertical, preview.isEmpty ? 5 : 4)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .background {
                if showHoverChrome {
                    RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                        .fill((isHovering || expanded) ? MokunTheme.panelBackground.opacity(MokunOpacity.tintStrong) : Color.clear)
                        .overlay(
                            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                                .stroke((isHovering || expanded) ? MokunTheme.borderSoft.opacity(MokunOpacity.faint) : Color.clear, lineWidth: 0.8)
                        )
                }
            }
            .onHover { hovering in
                guard showHoverChrome else { return }
                isHovering = hovering
            }

            if expanded {
                expandedContent()
                    .padding(.leading, ChatGutter.expandedContentLeading)
                    .padding(.trailing, 10)
                    .padding(.vertical, 2)
                    .overlay(alignment: .leading) {
                        Rectangle()
                            .fill(MokunTheme.borderSoft.opacity(MokunOpacity.faint))
                            .frame(width: 1)
                            .padding(.leading, 8)
                    }
                    .transition(RailReveal())
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
