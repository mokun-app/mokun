// Chat/MessageRows.swift
// Streaming and typing rows. Static message rows live in focused row files.

import SwiftUI

struct StreamingRow: View {
    let text: String
    let reasoning: String?
    var generationStatus: ChatGenerationStatusKind = .waitingProvider
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var hideActiveTrailingTables = true
    var instantReveal = false
    var onVisibleAnswerTextChanged: () -> Void = {}
    var onRevealCompleted: () -> Void = {}
    @Environment(\.chatFontSize) private var fontSize
    @State private var presenter = BufferedStreamingPresenter()
    @State private var liveReasoningExpanded = false

    private var showsStatusFallback: Bool {
        !presenter.hasVisibleText && !presenter.hasVisibleReasoning && !presenter.isBufferingTable
    }

    private var bottomGenerationStatus: ChatGenerationStatusKind? {
        if case .activeTool = generationStatus, !showsStatusFallback {
            return generationStatus
        }
        if case .compacting = generationStatus, !showsStatusFallback {
            return generationStatus
        }
        if showsStatusFallback {
            return generationStatus
        }
        return nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if presenter.hasVisibleReasoning {
                ThinkingRowChrome(
                    preview: presenter.reasoningPreview,
                    expanded: $liveReasoningExpanded,
                    showActivityDots: bottomGenerationStatus == nil,
                    mode: mode,
                    submitTopic: submitTopic
                ) {
                    liveReasoningBody
                }
            }

            if presenter.hasVisibleText {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(presenter.frozenSegments) { segment in
                        MarkdownText(segment.text, stripXml: false)
                            .font(MokunTheme.proseFont(fontSize))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if !presenter.tailText.isEmpty {
                        MarkdownText(presenter.tailText, stripXml: false, cachesParse: false)
                            .font(MokunTheme.proseFont(fontSize))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if presenter.isBufferingTable {
                        PendingTableSkeletonView()
                    }
                }
            } else if presenter.isBufferingTable {
                PendingTableSkeletonView()
            }

            if let bottomGenerationStatus, bottomGenerationStatus != .hidden {
                ChatGenerationStatusLine(
                    status: bottomGenerationStatus,
                    mode: mode,
                    submitTopic: submitTopic,
                    fontSize: fontSize
                )
                .padding(.top, presenter.hasVisibleText || presenter.hasVisibleReasoning || presenter.isBufferingTable ? 2 : 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, ChatGutter.rowHorizontal)
        .padding(.top, 4)
        .padding(.bottom, 12)
        .onAppear {
            presenter.update(
                text: text,
                reasoning: reasoning,
                hideActiveTrailingTables: hideActiveTrailingTables,
                instantReveal: instantReveal
            )
        }
        .onChange(of: text) { _, newValue in
            presenter.update(
                text: newValue,
                reasoning: reasoning,
                hideActiveTrailingTables: hideActiveTrailingTables,
                instantReveal: instantReveal
            )
        }
        .onChange(of: reasoning) { _, newValue in
            presenter.update(
                text: text,
                reasoning: newValue,
                hideActiveTrailingTables: hideActiveTrailingTables,
                instantReveal: instantReveal
            )
        }
        .onChange(of: instantReveal) { _, newValue in
            presenter.update(
                text: text,
                reasoning: reasoning,
                hideActiveTrailingTables: hideActiveTrailingTables,
                instantReveal: newValue
            )
        }
        .onChange(of: presenter.revealedCharCount) { _, _ in
            onVisibleAnswerTextChanged()
        }
        .onChange(of: presenter.isRevealComplete) { _, isComplete in
            if isComplete {
                onRevealCompleted()
            }
        }
    }

}

extension StreamingRow {
    /// Frozen reasoning segments parse once; only the tail re-renders per frame.
    fileprivate var liveReasoningBody: some View {
        let size = MokunType.chatSize(fontSize, offset: -2, min: 12, max: 18)
        return VStack(alignment: .leading, spacing: 12) {
            if presenter.reasoningOmitsEarlier {
                Text("Earlier reasoning omitted from live view…")
                    .font(MokunType.chatUi(size))
                    .foregroundStyle(MokunTheme.railInk)
            }
            ForEach(presenter.reasoningSegments) { segment in
                MarkdownText(segment.text, stripXml: false)
            }
            if !presenter.reasoningTail.isEmpty {
                MarkdownText(presenter.reasoningTail, stripXml: false, cachesParse: false)
            }
        }
        .font(MokunType.chatUi(size))
        .lineSpacing(size * 0.68)
        .environment(\.markdownProseForeground, MokunTheme.railInk)
        .environment(\.markdownProseItalic, true)
        .markdownPreferUiFont(true)
        .foregroundStyle(MokunTheme.railInk)
        .fixedSize(horizontal: false, vertical: true)
        .liveThoughtViewport(lineHeight: size * 1.9)
        .textSelection(.enabled)
    }
}

private struct PendingTableSkeletonView: View {
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var shouldAnimate: Bool { scenePhase == .active && !reduceMotion }

    private var rowHeight: CGFloat {
        MokunType.chatSize(fontSize, offset: 20, min: 32, max: 44)
    }

    private let rowWidths: [[CGFloat]] = [
        [0.68, 0.42, 0.56, 0.34],
        [0.82, 0.61, 0.48, 0.72],
        [0.54, 0.76, 0.64, 0.45]
    ]

    /// One sweep crosses the whole grid; the same grid with only its placeholder
    /// capsules solid is the mask, so the band lights the capsules it passes over.
    var body: some View {
        grid(maskOnly: false)
            .overlay {
                if shouldAnimate {
                    MokunShimmerSweep(
                        stops: [
                            .init(color: .clear, location: 0),
                            .init(color: Color.white.opacity(MokunOpacity.tint), location: 0.38),
                            .init(color: Color.white.opacity(MokunOpacity.faint), location: 0.5),
                            .init(color: Color.white.opacity(MokunOpacity.tint), location: 0.62),
                            .init(color: .clear, location: 1)
                        ],
                        cycleDuration: 2.4,
                        bandFraction: 0.3
                    )
                    .mask { grid(maskOnly: true) }
                    .blendMode(.plusLighter)
                }
            }
            .background(MokunTheme.panelBackground.opacity(MokunOpacity.faint))
            .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
            )
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityLabel("Table is being prepared")
    }

    /// `maskOnly` keeps the layout but hides everything except the placeholder capsules.
    private func grid(maskOnly: Bool) -> some View {
        VStack(spacing: 0) {
            skeletonRow(widths: rowWidths[0], isHeader: true, maskOnly: maskOnly)
                .background { if !maskOnly { MokunTheme.panelMuted } }
            rule(maskOnly: maskOnly, opacity: 0.82)
            ForEach(1..<rowWidths.count, id: \.self) { index in
                skeletonRow(widths: rowWidths[index], isHeader: false, maskOnly: maskOnly)
                    .background {
                        if !maskOnly {
                            MokunTheme.panelBackground.opacity(index.isMultiple(of: 2) ? 0.5 : 0.82)
                        }
                    }
                if index < rowWidths.count - 1 {
                    rule(maskOnly: maskOnly, opacity: 0.72)
                }
            }
        }
    }

    @ViewBuilder
    private func rule(maskOnly: Bool, opacity: Double) -> some View {
        if maskOnly {
            Color.clear.frame(height: 1)
        } else {
            Divider().overlay(MokunTheme.border.opacity(opacity))
        }
    }

    private func skeletonRow(widths: [CGFloat], isHeader: Bool, maskOnly: Bool) -> some View {
        HStack(spacing: 0) {
            ForEach(Array(widths.enumerated()), id: \.offset) { column, width in
                FractionWidth(fraction: width) {
                    ShimmeringPlaceholderShape(isHeader: isHeader, maskOnly: maskOnly)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 14)
                .overlay(alignment: .trailing) {
                    if column < widths.count - 1, !maskOnly {
                        Rectangle()
                            .fill(MokunTheme.borderSoft.opacity(isHeader ? 0.82 : 0.58))
                            .frame(width: 1)
                    }
                }
            }
        }
        .frame(height: rowHeight)
    }
}

/// Sizes its one child to a fraction of the width it is offered, leading-aligned and
/// vertically centered — a layout-time rule, no GeometryReader.
private struct FractionWidth: Layout {
    let fraction: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let height = subviews.first?.sizeThatFits(.unspecified).height ?? 0
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? 0
        return CGSize(width: width, height: proposal.height ?? height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: CGPoint(x: bounds.minX, y: bounds.midY),
            anchor: .leading,
            proposal: ProposedViewSize(width: max(8, bounds.width * fraction), height: bounds.height)
        )
    }
}

/// A placeholder capsule; `maskOnly` paints it solid so the grid doubles as the sweep mask.
private struct ShimmeringPlaceholderShape: View {
    let isHeader: Bool
    let maskOnly: Bool
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        Capsule()
            .fill(maskOnly ? Color.black : MokunTheme.inkMuted.opacity(isHeader ? 0.18 : 0.13))
            .frame(height: MokunType.chatSize(fontSize, offset: isHeader ? 2 : 1, min: 4, max: 10))
            .allowsHitTesting(false)
    }
}

/// Three dots for in-flight activity; the group breathes (`mokunAlive`) and rests while the window is inactive.
struct TurnActivityEllipsis: View {
    var size: CGFloat = 14
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        dots
            .mokunAlive(active: scenePhase == .active)
            .accessibilityLabel("In progress")
    }

    private var dots: some View {
        let diameter = max(2.0, size * 0.18)
        return HStack(spacing: diameter) {
            ForEach(0..<3, id: \.self) { _ in
                Circle()
                    .fill(MokunTheme.inkMuted)
                    .frame(width: diameter, height: diameter)
            }
        }
        .frame(width: size, height: size)
    }
}

struct TypingDotsView: View {
    var body: some View {
        // Legacy alias — rail + status lines use TurnActivityEllipsis directly.
        TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
    }
}
