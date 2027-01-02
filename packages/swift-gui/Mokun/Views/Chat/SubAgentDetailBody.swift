// Chat/SubAgentDetailBody.swift
// One sub-agent's detail: who it is, its task, its report and every step it
// took. The dialog (`SubAgentDetailView`) and the inspector's Agents tab host
// this one view. It resolves the run live from the transcript, so a running
// agent keeps streaming into it.

import MokunGUIKit
import SwiftUI

struct SubAgentDetailMetrics {
    var leading: CGFloat
    /// Header only — the dialog keeps its close button clear.
    var headerTrailing: CGFloat
    var trailing: CGFloat
    var top: CGFloat

    static var dialog: SubAgentDetailMetrics {
        SubAgentDetailMetrics(leading: ShellModalMetrics.contentInset, headerTrailing: 64, trailing: ShellModalMetrics.contentInset, top: 24)
    }

    static let inspector = SubAgentDetailMetrics(leading: 14, headerTrailing: 14, trailing: 14, top: 12)
}

struct SubAgentDetailBody: View {
    let startMessageId: String
    let metrics: SubAgentDetailMetrics
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let messages = apiService.currentState?.messages ?? []
        if let run = resolveSubAgentRun(startMessageId: startMessageId, in: messages) {
            SubAgentDetailContent(
                run: run,
                roster: apiService.liveTurn.activeSubAgents
                    .first(where: { $0.name.caseInsensitiveCompare(run.name) == .orderedSame }),
                report: subAgentReport(for: run),
                metrics: metrics
            )
        } else {
            VStack(spacing: 8) {
                Image(systemName: "person.crop.circle.badge.questionmark")
                    .font(MokunType.glyph(MokunIconSize.hero, weight: .light))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
                Text("This sub-agent is no longer in the loaded conversation.")
                    .font(MokunTheme.chromeFont(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

private struct SubAgentDetailContent: View {
    let run: SubAgentRun
    let roster: SubAgentInfo?
    let report: String?
    let metrics: SubAgentDetailMetrics
    @State private var taskExpanded = false
    @State private var reportExpanded = false
    /// nil follows the run: open while it works, closed once it finished.
    @State private var stepsOpen: Bool?

    private static let bottomAnchor = "sub-agent-steps-bottom"

    var body: some View {
        let display = subAgentRunDisplay(run, roster: roster)
        let showsSteps = stepsOpen ?? (display.status == .running)
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    header(display)
                    if !display.brief.isEmpty {
                        SubAgentDetailSection(title: String(localized: "Task")) {
                            SubAgentExpandableText(text: display.brief, collapsedLines: 4, isExpanded: $taskExpanded)
                        }
                    }
                    if let report {
                        SubAgentDetailSection(title: String(localized: "Report")) {
                            SubAgentReportText(text: report, isExpanded: $reportExpanded)
                        }
                    }
                    stepsSection(display, isOpen: showsSteps)
                    Color.clear.frame(height: 1).id(Self.bottomAnchor)
                }
                .padding(.leading, metrics.leading)
                .padding(.trailing, metrics.trailing)
                .padding(.top, metrics.top)
                .padding(.bottom, 20)
            }
            .onChange(of: display.stepCount) { _, _ in
                guard display.status == .running, showsSteps else { return }
                withAnimation(MokunMotion.standard) {
                    proxy.scrollTo(Self.bottomAnchor, anchor: .bottom)
                }
            }
        }
    }

    // MARK: Header

    private func header(_ display: SubAgentRunDisplay) -> some View {
        HStack(alignment: .center, spacing: 12) {
            SubAgentIcon(key: display.icon, size: 48)
            VStack(alignment: .leading, spacing: 4) {
                Text(display.name)
                    .font(MokunTheme.chromeFont(MokunType.heading, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                facts(display)
            }
            Spacer(minLength: 0)
            if display.status == .running {
                StopButton(
                    label: String(localized: "Stop this sub-agent"),
                    failure: String(localized: "The sub-agent could not be stopped")
                ) { try await $0.stopSubAgent(run.record.agentId) }
            }
        }
        .padding(.trailing, max(0, metrics.headerTrailing - metrics.trailing))
    }

    /// "Explore · Done · 38 steps · 10m 4s · 412k tokens"; the status carries its tint.
    @ViewBuilder
    private func facts(_ display: SubAgentRunDisplay) -> some View {
        if display.status == .running {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                factsText(display, nowMs: context.date.timeIntervalSince1970 * 1000)
            }
        } else {
            factsText(display, nowMs: display.endedAtMs ?? display.startedAtMs ?? 0)
        }
    }

    private func factsText(_ display: SubAgentRunDisplay, nowMs: TimeInterval) -> some View {
        var status = AttributedString(display.status.summaryLabel)
        status.foregroundColor = statusTint(display.status)
        var parts: [AttributedString] = []
        if let label = display.typeLabel { parts.append(AttributedString(label)) }
        parts.append(status)
        parts.append(AttributedString(subAgentStepCountLabel(display.stepCount)))
        if let start = display.startedAtMs {
            parts.append(AttributedString(subAgentElapsedLabel(fromMs: start, toMs: nowMs)))
        }
        if let usage = subAgentUsageLabel(display.usage) { parts.append(AttributedString(usage)) }
        var line = AttributedString()
        for (index, part) in parts.enumerated() {
            if index > 0 { line.append(AttributedString(" · ")) }
            line.append(part)
        }
        return Text(line)
            .font(MokunTheme.chromeFont(MokunType.body))
            .foregroundStyle(MokunTheme.inkMuted)
            .monospacedDigit()
            .lineLimit(2)
    }

    private func statusTint(_ status: SubAgentRunStatus) -> Color {
        switch status {
        case .failed: return MokunTheme.danger.opacity(MokunOpacity.nearSolid)
        case .interrupted: return MokunTheme.warning
        case .completed: return MokunTheme.success.opacity(MokunOpacity.nearSolid)
        case .running: return MokunTheme.accent
        }
    }

    // MARK: Steps

    private func stepsSection(_ display: SubAgentRunDisplay, isOpen: Bool) -> some View {
        SubAgentDetailSection(
            title: String(localized: "Steps"),
            count: display.stepCount,
            isOpen: Binding(get: { isOpen }, set: { stepsOpen = $0 })
        ) {
            VStack(alignment: .leading, spacing: 0) {
                if display.omittedSteps > 0 {
                    Text("\(display.omittedSteps) earlier steps not shown")
                        .font(MokunTheme.chromeFont(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.bottom, 8)
                }
                if display.steps.isEmpty && display.pendingActivity == nil {
                    MokunEmptyState(compact: "No tool steps recorded.")
                }
                ForEach(Array(display.steps.enumerated()), id: \.element.id) { index, step in
                    SubAgentDetailStepRow(
                        label: step.title,
                        subtitle: step.subtitle,
                        symbol: step.symbol,
                        offsetMs: step.startedAtMs.flatMap { started in display.startedAtMs.map { started - $0 } },
                        isPending: step.phase == .running,
                        isFailed: step.phase == .failed,
                        isLast: index == display.steps.count - 1 && display.pendingActivity == nil
                    )
                }
                if let pending = display.pendingActivity {
                    SubAgentDetailStepRow(
                        label: pending,
                        subtitle: nil,
                        symbol: nil,
                        offsetMs: nil,
                        isPending: true,
                        isFailed: false,
                        isLast: true
                    )
                }
            }
        }
    }
}

// MARK: - Section chrome

/// A titled block of the detail. With `isOpen` the title is a disclosure.
private struct SubAgentDetailSection<Content: View>: View {
    let title: String
    var count: Int? = nil
    var isOpen: Binding<Bool>? = nil
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let isOpen {
                Button {
                    withAnimation(MokunMotion.standard) { isOpen.wrappedValue.toggle() }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                            .rotationEffect(.degrees(isOpen.wrappedValue ? 90 : 0))
                            .accessibilityHidden(true)
                        titleLabel
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(.isButton)
                if isOpen.wrappedValue { content() }
            } else {
                titleLabel
                content()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var titleLabel: some View {
        HStack(spacing: 6) {
            Text(title)
            if let count {
                Text("\(count)").monospacedDigit()
            }
        }
        .font(MokunTheme.chromeFont(MokunType.body, weight: .medium))
        .foregroundStyle(MokunTheme.inkMuted)
    }
}

/// Long text collapsed to a few lines with a Show more / Show less toggle.
private struct SubAgentExpandableText: View {
    let text: String
    let collapsedLines: Int
    @Binding var isExpanded: Bool

    private var isLong: Bool {
        text.count > collapsedLines * 60 || text.filter(\.isNewline).count >= collapsedLines
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(text)
                .font(MokunTheme.chromeFont(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(isExpanded ? nil : collapsedLines)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            if isLong {
                Button(isExpanded ? String(localized: "Show less") : String(localized: "Show more")) {
                    withAnimation(MokunMotion.standard) { isExpanded.toggle() }
                }
                .buttonStyle(.plain)
                .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
            }
        }
    }
}

/// One step on a vertical rail: tool glyph in a node, label, and the offset
/// from the agent's start (`+12s`). The pending row pulses instead.
private struct SubAgentDetailStepRow: View {
    let label: String
    let subtitle: String?
    /// SF Symbol of the step's tool; nil for the agent's own prose.
    let symbol: String?
    let offsetMs: TimeInterval?
    let isPending: Bool
    let isFailed: Bool
    let isLast: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private let node: CGFloat = 22

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Group {
                if isPending {
                    SubAgentStatusGlyph(status: .running, size: 16)
                } else {
                    MokunSymbolImage(name: symbol ?? "ellipsis", pointSize: MokunIconSize.tiny)
                        .foregroundStyle(
                            isFailed ? MokunTheme.danger.opacity(MokunOpacity.nearSolid) : MokunTheme.inkMuted
                        )
                }
            }
            .frame(width: node, height: node)
            .background(Circle().fill(MokunTheme.panelMuted.opacity(isPending ? 0 : 0.6)))

            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if isPending && !reduceMotion {
                    ActivityShimmeringText(
                        text: label,
                        font: MokunTheme.chromeFont(MokunType.body),
                        active: true,
                        baseColor: MokunTheme.inkSecondary,
                        truncates: true
                    )
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(label)
                            .font(MokunTheme.chromeFont(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                        if let subtitle, !subtitle.isEmpty, !label.contains(subtitle) {
                            Text(subtitle)
                                .font(MokunTheme.chromeFont(MokunType.body))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
                }
                Spacer(minLength: 8)
                if let offsetMs {
                    Text("+" + subAgentElapsedLabel(fromMs: 0, toMs: offsetMs))
                        .font(MokunTheme.chromeFont(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .monospacedDigit()
                }
            }
            .frame(minHeight: node)
            .padding(.bottom, isLast ? 0 : 8)
        }
        // The rail runs behind the row so it spans the row's full height.
        .background(alignment: .topLeading) {
            if !isLast {
                Rectangle()
                    .fill(MokunTheme.borderSoft.opacity(MokunOpacity.strong))
                    .frame(width: 1)
                    .padding(.top, node)
                    .padding(.leading, node / 2 - 0.5)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
