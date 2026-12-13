// Chat/SubAgentViews.swift
// Sub-agent timeline element per run: a card while the agent works (cup, name,
// goal, one live line), a rail-height row once it finished. A click opens the
// run in the inspector's Agents tab, or the dialog (`SubAgentDetailView.swift`)
// when no inspector is on screen.

import SwiftUI

// MARK: - Sub-Agent Row

struct SubAgentAccordionRow: View {
    let run: SubAgentRun
    /// Live roster entry (type, `currentAction`) — the fallback for sessions
    /// written before the runtime kept a run record.
    var roster: SubAgentInfo? = nil
    /// Drawn inside a rail row, whose timeline already insets it.
    var embeddedInRail = false
    @Environment(MokunAppState.self) private var appState
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isHovered = false

    private var display: SubAgentRunDisplay { subAgentRunDisplay(run, roster: roster) }
    private var secondaryFontSize: CGFloat { max(11, fontSize - 1) }

    var body: some View {
        let display = display
        Button {
            appState.openSubAgent(
                startMessageId: run.startMessage.id,
                hasRunRecord: run.startMessage.subAgentRun != nil
            )
        } label: {
            Group {
                if display.status == .running {
                    runningCard(display)
                } else {
                    finishedRow(display)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .onHover { hovering in
            withAnimation(MokunMotion.quick) { isHovered = hovering }
        }
        .help("Show \(display.name)'s steps")
        .padding(.horizontal, embeddedInRail ? 0 : ChatGutter.rowHorizontal)
        .padding(.vertical, 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilitySummary(display))
        .accessibilityHint("Opens the sub-agent's details")
        .accessibilityAddTraits(.isButton)
    }

    // MARK: Running card

    private func runningCard(_ display: SubAgentRunDisplay) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
        return HStack(alignment: .top, spacing: 12) {
            SubAgentIcon(key: display.icon, size: 30)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(display.name)
                        .font(MokunType.chatUi(fontSize, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink.opacity(MokunOpacity.nearSolid))
                        .lineLimit(1)
                        .layoutPriority(1)
                    if let title = display.titleBesideName {
                        Text(title)
                            .font(MokunType.chatUi(secondaryFontSize))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                    Spacer(minLength: 6)
                    facts(display)
                }
                liveLine(display)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(shape.fill(MokunTheme.panelMuted.opacity(isHovered ? 0.62 : 0.34)))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(isHovered ? 0.9 : 0.6), lineWidth: 1))
    }

    private func liveLine(_ display: SubAgentRunDisplay) -> some View {
        HStack(spacing: 8) {
            SubAgentStatusGlyph(status: .running, size: 12)
            let activity = display.activity ?? SubAgentRunStatus.running.label
            if reduceMotion {
                Text(activity)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
            } else {
                ActivityShimmeringText(
                    text: activity,
                    font: MokunType.chatUi(secondaryFontSize),
                    active: true,
                    baseColor: MokunTheme.inkSecondary,
                    truncates: true
                )
            }
        }
        .font(MokunType.chatUi(secondaryFontSize))
    }

    // MARK: Finished row

    private func finishedRow(_ display: SubAgentRunDisplay) -> some View {
        let stopped = display.status == .interrupted
        return HStack(spacing: 8) {
            SubAgentIcon(key: display.icon, size: 18)
                .opacity(stopped ? MokunOpacity.dimmed : 1)
            Text(display.name)
                .font(MokunType.chatUi(fontSize, weight: .medium))
                .foregroundStyle(stopped ? MokunTheme.inkMuted
                    : embeddedInRail ? MokunTheme.inkSecondary : MokunTheme.ink.opacity(MokunOpacity.nearSolid))
                .lineLimit(1)
                .layoutPriority(1)
            HStack(spacing: 4) {
                if let title = display.titleBesideName {
                    Text(title)
                        .foregroundStyle(embeddedInRail ? MokunTheme.railInk : MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                if let outcome = display.status.outcomeLabel {
                    Text("·").foregroundStyle(MokunTheme.inkMuted)
                    Text(outcome)
                        .foregroundStyle(display.status == .failed
                            ? MokunTheme.danger.opacity(MokunOpacity.nearSolid)
                            : MokunTheme.inkMuted)
                        .fixedSize()
                }
            }
            .font(MokunType.chatUi(secondaryFontSize))
            Spacer(minLength: 6)
            facts(display)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(isHovered ? MokunOpacity.faint : 0))
        )
    }

    // MARK: Shared

    /// "N steps · 1m 17s" — ticking while the run is live.
    @ViewBuilder
    private func facts(_ display: SubAgentRunDisplay) -> some View {
        if display.status == .running {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                factsText(display, nowMs: context.date.timeIntervalSince1970 * 1000)
            }
        } else {
            factsText(display, nowMs: display.endedAtMs ?? display.startedAtMs)
        }
    }

    private func factsText(_ display: SubAgentRunDisplay, nowMs: TimeInterval) -> some View {
        Text([
            subAgentStepCountLabel(display.stepCount),
            subAgentElapsedLabel(fromMs: display.startedAtMs, toMs: nowMs)
        ].joined(separator: " · "))
            .font(MokunType.chatUi(secondaryFontSize))
            .foregroundStyle(MokunTheme.inkMuted)
            .monospacedDigit()
            .lineLimit(1)
            .fixedSize()
    }

    private func accessibilitySummary(_ display: SubAgentRunDisplay) -> String {
        var parts = [display.titleBesideName, display.name].compactMap { $0 }
        if let agentType = display.agentType, let typeLabel = subAgentTypeLabel(agentType) {
            parts.append(String(localized: "\(typeLabel) sub-agent"))
        }
        parts.append(display.status.label)
        if let activity = display.activity { parts.append(activity) }
        parts.append(subAgentStepCountLabel(display.stepCount))
        return parts.joined(separator: ", ")
    }
}

// MARK: - Status glyph

/// Running: a soft "sonar" pulse — a breathing core with two rings that
/// expand and fade, staggered by half a period. Finished runs settle into a
/// tinted badge (check / cross / pause). Reduce Motion freezes the pulse.
struct SubAgentStatusGlyph: View {
    let status: SubAgentRunStatus
    var size: CGFloat = 18
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase

    private let period: TimeInterval = 1.8

    var body: some View {
        Group {
            switch status {
            case .running: pulse
            case .completed: badge("checkmark", tint: MokunTheme.success)
            case .failed: badge("xmark", tint: MokunTheme.danger)
            case .interrupted: badge("pause.fill", tint: MokunTheme.warning)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private var pulse: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion || scenePhase != .active)) { context in
            let t = context.date.timeIntervalSinceReferenceDate / period
            let breath = (sin(t * 2 * .pi) + 1) / 2
            ZStack {
                ForEach(0..<2, id: \.self) { ring in
                    let phase = reduceMotion ? 0.55 : (t + Double(ring) * 0.5).truncatingRemainder(dividingBy: 1)
                    Circle()
                        .stroke(MokunTheme.accentFill.opacity(0.6 * (1 - phase)), lineWidth: 1.2)
                        .frame(width: size * (0.34 + 0.66 * phase), height: size * (0.34 + 0.66 * phase))
                }
                Circle()
                    .fill(
                        RadialGradient(
                            colors: [MokunTheme.accent, MokunTheme.accent.opacity(MokunOpacity.strong)],
                            center: .center,
                            startRadius: 0,
                            endRadius: size * 0.2
                        )
                    )
                    .frame(width: size * 0.36, height: size * 0.36)
                    .scaleEffect(reduceMotion ? 1 : 0.9 + 0.16 * breath)
                    .shadow(color: MokunTheme.accent.opacity(0.35 * breath), radius: 3)
            }
        }
    }

    private func badge(_ symbol: String, tint: Color) -> some View {
        ZStack {
            Circle().fill(tint.opacity(MokunOpacity.tint))
            Image(systemName: symbol)
                .font(MokunType.glyph(size * 0.46, weight: .bold))
                .foregroundStyle(tint.opacity(MokunOpacity.nearSolid))
                .accessibilityHidden(true)
        }
        .frame(width: size, height: size)
    }
}

// MARK: - Helpers

func subAgentRailLabel(for message: StoreMessage) -> String {
    parseSubAgentRailStep(message.text).label
}

func parseSubAgentRailStep(_ text: String) -> (label: String, toolName: String?) {
    let body: String
    if let (_, content) = parseSubAgentContent(text) {
        body = content
    } else {
        body = stripXmlToolMarkup(text)
    }
    let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
    if let parsed = parseSubAgentToolProgress(trimmed) {
        let verb = humanizeMcpToolName(parsed.toolName)
        if let detail = parsed.detail, !detail.isEmpty, detail != ".", detail != "./" {
            let short = (detail as NSString).lastPathComponent
            let shown = short.isEmpty ? detail : short
            return ("\(verb) \(shown)", parsed.toolName)
        }
        return (verb, parsed.toolName)
    }
    return (trimmed, nil)
}

/// Parses `workspace_create(path/to/file)` progress labels from the runtime bridge.
func parseSubAgentToolProgress(_ text: String) -> (toolName: String, detail: String?)? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let open = trimmed.firstIndex(of: "("), let close = trimmed.lastIndex(of: ")") else {
        if trimmed.range(of: #"^[a-z][a-z0-9]+(_[a-z0-9]+)+$"#, options: .regularExpression) != nil {
            return (trimmed, nil)
        }
        return nil
    }
    let name = String(trimmed[..<open])
    guard name.range(of: #"^[a-z][a-z0-9]+(_[a-z0-9]+)+$"#, options: .regularExpression) != nil else {
        return nil
    }
    let innerStart = trimmed.index(after: open)
    guard innerStart < close else { return (name, nil) }
    let detail = String(trimmed[innerStart..<close]).trimmingCharacters(in: .whitespacesAndNewlines)
    return (name, detail.isEmpty ? nil : detail)
}
