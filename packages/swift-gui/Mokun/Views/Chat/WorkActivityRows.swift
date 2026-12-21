import SwiftUI

struct ActivityShimmeringText: View {
    let text: String
    let font: Font
    var active: Bool
    var baseColor: Color = MokunTheme.railInk
    /// When true, fill available width and truncate — for long collapse headers.
    /// Otherwise the text is as wide as its glyphs (so the shimmer band tracks them) but never wider than offered.
    var truncates: Bool = false
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var shouldAnimate: Bool { active && scenePhase == .active && !reduceMotion }

    var body: some View {
        Group {
            if shouldAnimate {
                shimmeringText
            } else {
                baseText(color: baseColor)
            }
        }
        .accessibilityLabel(text)
    }

    private func baseText(color: Color) -> some View {
        Text(text)
            .font(font)
            .foregroundStyle(color)
            .lineLimit(1)
            .truncationMode(.tail)
            .modifier(ActivityShimmerWidth(truncates: truncates))
    }

    /// Cursor-style: glyphs stay put; a lighter band sweeps across letterforms.
    /// Never mask the narrow band itself — that scales the word into the band and
    /// looks like a second colored copy sliding from the left.
    private var shimmeringText: some View {
        // Soft white wash over the base gray → reads as a lighter tint of the
        // same text (not darker ink, not blown-out paper white).
        baseText(color: baseColor)
            .overlay {
                ActivityShimmerBand(reversed: layoutDirection == .rightToLeft)
                    .mask {
                    Text(text)
                        .font(font)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .modifier(ActivityShimmerWidth(truncates: truncates))
                }
            }
            .allowsHitTesting(false)
    }
}

/// The lighter band both shimmering lines sweep over their letterforms.
struct ActivityShimmerBand: View {
    var reversed: Bool

    var body: some View {
        MokunShimmerSweep(
            stops: [
                .init(color: .clear, location: 0),
                .init(color: Color.white.opacity(MokunOpacity.tint), location: 0.38),
                .init(color: Color.white.opacity(MokunOpacity.faint), location: 0.5),
                .init(color: Color.white.opacity(MokunOpacity.tint), location: 0.62),
                .init(color: .clear, location: 1)
            ],
            cycleDuration: 1.7,
            reversed: reversed
        )
    }
}

private struct ActivityShimmerWidth: ViewModifier {
    let truncates: Bool

    func body(content: Content) -> some View {
        if truncates {
            content.frame(maxWidth: .infinity, alignment: .leading)
        } else {
            content.layoutPriority(1)
        }
    }
}

struct WorkActivityRow: View {
    let block: WorkActivityBlock
    var isLive: Bool = false
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var liveTurnPresentation: LiveTurnPresentation? = nil
    var livePulseStatus: ChatGenerationStatusKind? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.turnLiveStatusPlacement) private var liveStatusPlacement
    @State private var expanded = false
    @State private var toolStartDate: Date = .now

    private var hasExpandableDetails: Bool {
        !block.items.isEmpty
    }

    private var usesBottomLiveStatus: Bool {
        isLive && liveStatusPlacement == .bottom
    }

    private var mergedToolMessages: [StoreMessage] {
        block.items.flatMap { item -> [StoreMessage] in
            if case .tools(let messages) = item { return messages }
            return []
        }
    }

    private var hasInlineWidgets: Bool {
        mergedToolMessages.contains { $0.inlineWidget != nil }
    }

    private var liveToolName: String? {
        guard isLive else { return nil }
        let raw = block.activeToolName
        let normalized = raw?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        guard let normalized, !normalized.isEmpty else { return nil }
        return normalized
    }

    private var liveToolLabel: String? {
        guard let liveToolName else { return nil }
        return generationActiveToolLabel(liveToolName, mode: mode)
    }

    private var thinkingCount: Int {
        block.items.filter {
            if case .thinking = $0 { return true }
            return false
        }.count
    }

    private var toolGroupCount: Int {
        block.items.filter {
            if case .tools = $0 { return true }
            return false
        }.count
    }

    private var toolMessageCount: Int {
        block.items.reduce(0) { total, item in
            if case .tools(let messages) = item { return total + activityMessagesForDisplay(messages).count }
            return total
        }
    }

    private var liveSummary: String? {
        guard isLive, let liveTurnPresentation else { return nil }
        let summary = liveTurnPresentation.collapseSummary ?? ""
        return summary.isEmpty ? nil : summary
    }

    private var summaryDetail: String {
        if let liveSummary { return liveSummary }
        let messages = block.items.flatMap { item -> [StoreMessage] in
            switch item {
            case .thinking(let message): return [message]
            case .tools(let messages): return messages
            }
        }
        return workActivitySummary(from: messages)
    }

    private var headerDetail: String {
        if !summaryDetail.isEmpty { return summaryDetail }
        if liveToolLabel != nil, !usesBottomLiveStatus { return String(localized: "In progress") }
        return ""
    }

    /// Inside a live turn chrome, the "Working" header + summary already live
    /// above; repeating them here is what stacked "Working / Searched web" twice.
    private var showsActivityHeader: Bool {
        if usesBottomLiveStatus { return false }
        if isLive, liveTurnPresentation != nil { return false }
        return true
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if showsActivityHeader {
                Button {
                    guard hasExpandableDetails else { return }
                    withAnimation(MokunMotion.standard) {
                        expanded.toggle()
                    }
                } label: {
                    HStack(alignment: .center, spacing: 8) {
                        Group {
                            if isLive {
                                TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
                            } else {
                                Image(systemName: "wand.and.stars")
                                    .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .medium))
                                    .foregroundStyle(MokunTheme.railInk)
                                    .accessibilityHidden(true)
                            }
                        }
                        .frame(width: TurnActivityMetrics.columnWidth, height: TurnActivityMetrics.rowMinHeight)

                        VStack(alignment: .leading, spacing: 1) {
                            if let liveToolLabel {
                                HStack(spacing: 6) {
                                    ActivityShimmeringText(
                                        text: liveToolLabel,
                                        font: MokunType.chatChrome(fontSize, offset: -3, weight: .semibold),
                                        active: isLive && !expanded
                                    )
                                    .contentTransition(.opacity)

                                    TimelineView(.periodic(from: toolStartDate, by: 1)) { context in
                                        let elapsed = max(0, Int(context.date.timeIntervalSince(toolStartDate)))
                                        Group {
                                            if elapsed >= 3 {
                                                Text(elapsedLabel(seconds: elapsed))
                                                    .font(MokunType.chatMono(fontSize, offset: -3, weight: .semibold))
                                                    .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                                                    .fixedSize()
                                            }
                                        }
                                    }
                                }
                                .lineLimit(1)
                            } else {
                                Text(isLive ? String(localized: "Working") : String(localized: "Activity"))
                                    .font(MokunType.chatChrome(fontSize, offset: -3, weight: .semibold))
                                    .foregroundStyle(MokunTheme.railInk)
                            }
                            if !headerDetail.isEmpty {
                                Text(headerDetail)
                                    .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                                    .foregroundStyle(MokunTheme.railInk)
                                    .lineLimit(1)
                            }
                        }

                        Spacer()
                    }
                    .padding(.horizontal, ChatGutter.headerPaddingH)
                    .padding(.vertical, summaryDetail.isEmpty ? 5 : 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }

            if hasInlineWidgets {
                InlineWidgetGroupRow(messages: mergedToolMessages)
                    .transition(.opacity)
            }

            // Live tool/thinking rail lives in ConversationTurnChrome's
            // TurnSegmentedTimeline — never mount a second rail here (dual-rail look).

            if expanded && hasExpandableDetails && showsActivityHeader {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(block.items) { item in
                        switch item {
                        case .thinking(let message):
                            // Prefer structured turn rail when live steps already paint thinking.
                            if liveTurnPresentation?.steps.contains(where: { $0.kind == .thinking }) == true {
                                EmptyView()
                            } else {
                                WorkThinkingRow(message: message)
                            }
                        case .tools:
                            EmptyView()
                        }
                    }
                    if !mergedToolMessages.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(activityMessagesForDisplay(mergedToolMessages)) { msg in
                                ToolDetailRow(
                                    message: msg,
                                    isGenerating: isLive,
                                    activeToolName: liveToolName
                                )
                            }
                        }
                        .padding(.leading, ChatGutter.detailIndent)
                        .padding(.trailing, 10)
                        .padding(.vertical, 4)
                        .overlay(alignment: .leading) {
                            Rectangle()
                                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.faint))
                                .frame(width: 1)
                                .padding(.leading, 8)
                        }
                    }
                }
                .padding(.leading, ChatGutter.detailIndent)
                .padding(.trailing, 10)
                .padding(.vertical, 4)
                .overlay(alignment: .leading) {
                    Rectangle()
                        .fill(MokunTheme.borderSoft.opacity(MokunOpacity.faint))
                        .frame(width: 1)
                        .padding(.leading, 8)
                }
                .transition(RailReveal())
            }

            // Standalone live work (not inside turn chrome) still needs a
            // bottom-only status line — never above the step list.
            if isLive, !usesBottomLiveStatus, let pulseStatus = livePulseStatus {
                LiveActivityPulseRow(
                    status: pulseStatus,
                    mode: mode,
                    submitTopic: submitTopic,
                    fontSize: fontSize
                )
                .padding(.leading, ChatGutter.rowHorizontal + ChatGutter.headerPaddingH)
                .padding(.trailing, 10)
                .padding(.top, 4)
                .transition(.opacity)
            }
        }
        .padding(.vertical, 2)
        .padding(.leading, usesBottomLiveStatus ? 0 : ChatGutter.rowHorizontal)
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(MokunMotion.standard, value: isLive)
        .onChange(of: liveToolName) { _, _ in
            toolStartDate = .now
        }
    }
}

private struct WorkThinkingRow: View {
    let message: StoreMessage
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
    @State private var expandedChoice: Bool?
    @State private var hydratedReasoning: String? = nil
    @State private var reasoningTask: Task<Void, Never>?

    private var reasoning: String {
        displayableReasoningText(hydratedReasoning ?? message.reasoning)
    }

    private var expanded: Binding<Bool> {
        Binding(
            get: {
                expandedChoice ?? thinkingStartsExpanded(
                    message.reasoning ?? "",
                    deferred: message.reasoningDeferred == true
                )
            },
            set: { expandedChoice = $0 }
        )
    }

    var body: some View {
        let reasoning = reasoning
        ThinkingRowChrome(
            preview: thinkingPreviewText(reasoning, limit: 96),
            expanded: expanded,
            showChevron: true
        ) {
            MarkdownText(reasoning, stripXml: false)
                .font(MokunType.chatUi(MokunType.chatSize(fontSize, offset: -2, min: 12, max: 18)))
                .environment(\.markdownProseForeground, MokunTheme.railInk)
                .environment(\.markdownProseItalic, true)
                .markdownPreferUiFont(true)
                .foregroundStyle(MokunTheme.railInk)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
                .transition(RailReveal())
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear { ensureHeavyReasoning() }
        .onDisappear {
            reasoningTask?.cancel()
            reasoningTask = nil
        }
        .onChange(of: expandedChoice) { _, isExpanded in
            guard isExpanded == true else { return }
            ensureHeavyReasoning()
        }
    }

    private func ensureHeavyReasoning() {
        guard message.reasoningDeferred == true,
              hydratedReasoning == nil,
              reasoningTask == nil,
              let sessionId = apiService.displayedSessionId,
              !sessionId.isEmpty else { return }
        let messageId = message.id
        reasoningTask = Task { @MainActor in
            defer { reasoningTask = nil }
            guard let full = try? await apiService.fetchMessageDetails(sessionId: sessionId, messageId: messageId),
                  !Task.isCancelled else { return }
            hydratedReasoning = full.reasoning
        }
    }
}
