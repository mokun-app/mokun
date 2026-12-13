// Chat/GenerationTelemetryBar.swift
// Generation status UI for the chat timeline.

import SwiftUI

struct GenerationTelemetryBar: View {
    let state: AgentState
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        ChatGenerationStatusLine(
            status: resolveChatGenerationStatus(
                state: state,
                mode: mode,
                streamingText: state.streamingText,
                streamingReasoning: state.streamingReasoning,
                activeTool: state.activeTool,
                promptProgress: state.promptProgress
            ),
            mode: mode,
            submitTopic: submitTopic,
            fontSize: fontSize
        )
    }
}

struct ChatGenerationStatusLine: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var fontSize: Double = 14
    @State private var toolStartDate: Date = .now
    @State private var isContinuing = false

    var body: some View {
        Group {
            switch status {
            case .hidden:
                EmptyView()
            case .failed(let message, let errorKind):
                let presentation = failureNoticePresentation(text: message ?? "", errorKind: errorKind)
                terminalStatus(
                    icon: presentation.icon,
                    tint: MokunTheme.danger,
                    title: presentation.title,
                    detail: presentation.detail,
                    showsContinue: true
                )
            case .stopped(let message):
                terminalStatus(
                    icon: "stop.circle",
                    tint: MokunTheme.inkMuted,
                    title: String(localized: "Stopped"),
                    detail: message,
                    showsContinue: true
                )
            case .prefill(let percent, let fraction):
                HStack(spacing: 8) {
                    ProgressView(value: fraction)
                        .controlSize(.small)
                        .scaleEffect(0.7)
                        .tint(MokunTheme.accent)
                    Text("Prefill \(percent)%")
                        .font(MokunType.chatMono(fontSize, offset: -3, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    Spacer(minLength: 0)
                }
            case .waitingProvider:
                HStack(alignment: .center, spacing: TurnActivityMetrics.iconTextGap) {
                    TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
                        .frame(
                            width: TurnActivityMetrics.columnWidth,
                            height: TurnActivityMetrics.rowMinHeight,
                            alignment: .center
                        )
                    Text("Waiting for provider…")
                        .font(MokunType.chatUi(fontSize))
                        .foregroundStyle(MokunTheme.inkMuted)
                    Spacer(minLength: 0)
                }
                .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
            case .awaitingPermission:
                HStack(alignment: .center, spacing: TurnActivityMetrics.iconTextGap) {
                    Image(systemName: "lock.shield")
                        .accessibilityHidden(true)
                        .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                        .foregroundStyle(MokunTheme.warning)
                        .frame(
                            width: TurnActivityMetrics.columnWidth,
                            height: TurnActivityMetrics.rowMinHeight,
                            alignment: .center
                        )
                    Text("Waiting for your approval…")
                        .font(MokunType.chatUi(fontSize))
                        .foregroundStyle(MokunTheme.inkMuted)
                    Spacer(minLength: 0)
                }
                .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
            case .awaitingInput:
                HStack(alignment: .center, spacing: TurnActivityMetrics.iconTextGap) {
                    Image(systemName: "questionmark.bubble")
                        .accessibilityHidden(true)
                        .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                        .foregroundStyle(MokunTheme.accent)
                        .frame(
                            width: TurnActivityMetrics.columnWidth,
                            height: TurnActivityMetrics.rowMinHeight,
                            alignment: .center
                        )
                    Text("Waiting for your input…")
                        .font(MokunType.chatUi(fontSize))
                        .foregroundStyle(MokunTheme.inkMuted)
                    Spacer(minLength: 0)
                }
                .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
            case .whimsicalIdle:
                whimsicalIdleLine
            case .activeTool(_, let label):
                HStack(alignment: .center, spacing: TurnActivityMetrics.iconTextGap) {
                    TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
                        .frame(
                            width: TurnActivityMetrics.columnWidth,
                            height: TurnActivityMetrics.rowMinHeight,
                            alignment: .center
                        )
                    HStack(spacing: 6) {
                        ActivityShimmeringText(
                            text: label,
                            font: MokunType.chatUi(fontSize),
                            active: true,
                            baseColor: MokunTheme.inkMuted
                        )
                        .contentTransition(.opacity)

                        TimelineView(.periodic(from: toolStartDate, by: 1)) { ctx in
                            let elapsed = max(0, Int(ctx.date.timeIntervalSince(toolStartDate)))
                            Group {
                                if elapsed >= 3 {
                                    Text(elapsedLabel(seconds: elapsed))
                                        .font(MokunType.chatMono(fontSize, offset: -1, weight: .regular))
                                        .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.strong))
                                        .fixedSize()
                                }
                            }
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
                .onAppear { toolStartDate = .now }
            case .compacting:
                HStack(alignment: .center, spacing: TurnActivityMetrics.iconTextGap) {
                    TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
                        .frame(
                            width: TurnActivityMetrics.columnWidth,
                            height: TurnActivityMetrics.rowMinHeight,
                            alignment: .center
                        )
                    HStack(spacing: 6) {
                        ActivityShimmeringText(
                            text: String(localized: "Compacting context…"),
                            font: MokunType.chatUi(fontSize),
                            active: true,
                            baseColor: MokunTheme.inkMuted
                        )
                        .contentTransition(.opacity)

                        TimelineView(.periodic(from: toolStartDate, by: 1)) { ctx in
                            let elapsed = max(0, Int(ctx.date.timeIntervalSince(toolStartDate)))
                            Group {
                                if elapsed >= 2 {
                                    Text(elapsedLabel(seconds: elapsed))
                                        .font(MokunType.chatMono(fontSize, offset: -1, weight: .regular))
                                        .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.strong))
                                        .fixedSize()
                                }
                            }
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
                .accessibilityLabel("Compacting context, this can take a while")
                .onAppear { toolStartDate = .now }
            case .composing:
                // Legacy status — prefer whimsical microcopy; never show "Composing reply…" / tok/s.
                whimsicalIdleLine
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(MokunMotion.standard, value: status)
        .onChange(of: status) { _, new in
            switch new {
            case .activeTool, .compacting: toolStartDate = .now
            default: break
            }
        }
    }

    private var whimsicalIdleLine: some View {
        TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
            HStack(alignment: .center, spacing: TurnActivityMetrics.iconTextGap) {
                TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
                    .frame(
                        width: TurnActivityMetrics.columnWidth,
                        height: TurnActivityMetrics.rowMinHeight,
                        alignment: .center
                    )
                ActivityShimmeringText(
                    text: generationIdlePhrase(
                        at: context.date,
                        mode: mode,
                        submitTopic: submitTopic
                    ),
                    font: MokunType.chatUi(fontSize),
                    active: true,
                    baseColor: MokunTheme.inkMuted
                )
                Spacer(minLength: 0)
            }
            .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
        }
    }

    @ViewBuilder
    private func terminalStatus(
        icon: String,
        tint: Color,
        title: String,
        detail: String?,
        showsContinue: Bool = false
    ) -> some View {
        VStack(spacing: 8) {
            ZStack {
                Circle()
                    .fill(tint.opacity(MokunOpacity.tint))
                Image(systemName: icon)
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(tint.opacity(MokunOpacity.nearSolid))
                    .accessibilityHidden(true)
            }
            .frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)

            VStack(spacing: 4) {
                Text(title)
                    .font(MokunType.chatChrome(fontSize, offset: -2, min: MokunType.caption, max: MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .multilineTextAlignment(.center)
                if let detail, !detail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Text(detail)
                        .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                }
            }

            if showsContinue {
                ContinueGenerationButton(isContinuing: $isContinuing)
            }
        }
        .frame(maxWidth: 520)
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.strong))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                        .stroke(tint.opacity(MokunOpacity.tint), lineWidth: 1)
                )
        )
        .frame(maxWidth: .infinity, alignment: .center)
    }
}

struct LiveActivityPulseRow: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var fontSize: Double = 14

    var body: some View {
        ChatGenerationStatusLine(
            status: status,
            mode: mode,
            submitTopic: submitTopic,
            fontSize: fontSize
        )
    }
}

struct TypewriterPhrase: View {
    let text: String
    var revealDuration: TimeInterval = 1.15
    @State private var visible = 0
    @State private var task: Task<Void, Never>?

    var body: some View {
        Text(String(text.prefix(visible)))
            .onAppear { fire(text) }
            .onChange(of: text) { _, new in fire(new) }
            .onDisappear { task?.cancel() }
    }

    private func fire(_ str: String) {
        task?.cancel()
        visible = 0
        guard !str.isEmpty else { return }
        task = Task {
            let ms = max(18, Int((revealDuration * 1000) / Double(max(str.count, 1))))
            for i in 1...str.count {
                try? await Task.sleep(for: .milliseconds(ms))
                if Task.isCancelled { return }
                visible = i
            }
        }
    }
}
