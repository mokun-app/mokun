// Chat/SubAgentCups.swift
// The running sub-agents' cups, standing left of the desk pet (newest nearest
// it). Hover names the agent and what it does; a click opens it in the
// inspector. A finished agent's cup keeps a ✓ (or !) for a moment, then leaves.

import SwiftUI

struct SubAgentCups: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    /// Agents that just finished: their cups stay with an outcome badge until the linger ends.
    @State private var lingering: [SubAgentInfo] = []

    private static let maxVisible = 3
    private static let cupSize: CGFloat = 36

    var body: some View {
        let running = apiService.liveTurn.activeSubAgents.filter(\.isRunning)
        let cups = lingering.filter { gone in !running.contains { $0.id == gone.id } } + running
        Group {
            if !cups.isEmpty {
                cupRow(cups, runningIds: Set(running.map(\.id)))
            }
        }
        .onChange(of: running) { old, new in
            let ended = old.filter { before in !new.contains { $0.id == before.id } }
            for agent in ended where !lingering.contains(where: { $0.id == agent.id }) {
                lingering.append(agent)
                scheduleDeparture(of: agent.id)
            }
            lingering.removeAll { agent in new.contains { $0.id == agent.id } }
        }
        .onChange(of: apiService.displayedSessionId) { _, _ in lingering = [] }
        .animation(MokunMotion.pop, value: cups.map(\.id))
    }

    private func cupRow(_ cups: [SubAgentInfo], runningIds: Set<String>) -> some View {
        let visible = Array(cups.suffix(Self.maxVisible))
        let hidden = cups.count - visible.count
        let messages = apiService.currentState?.messages ?? []
        return HStack(alignment: .bottom, spacing: 4) {
            if hidden > 0 {
                Text("+\(hidden)")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .monospacedDigit()
                    .padding(.bottom, 4)
            }
            ForEach(visible, id: \.id) { agent in
                cup(agent, isRunning: runningIds.contains(agent.id), messages: messages)
                    .transition(.opacity.combined(with: .scale(scale: 0.6, anchor: .bottom)))
            }
        }
        .padding(.trailing, 4)
    }

    private func cup(_ agent: SubAgentInfo, isRunning: Bool, messages: [StoreMessage]) -> some View {
        let startId = subAgentStartMessageId(of: agent, in: messages)
        let record = startId.flatMap { id in messages.first { $0.id == id }?.subAgentRun }
        let steps = record.map { $0.steps.count + ($0.omittedSteps ?? 0) } ?? 0
        let activity = isRunning ? subAgentLiveActionLabel(agent.currentAction) ?? record?.activity : nil
        let outcome = record.map { SubAgentRunStatus(recordStatus: $0.status) }
        let summary = subAgentCupSummary(name: agent.name, activity: activity, stepCount: steps)
        return Button {
            guard let startId else { return }
            appState.openSubAgent(startMessageId: startId, hasRunRecord: record != nil)
        } label: {
            SubAgentIcon(key: record?.icon ?? agent.icon, size: Self.cupSize)
                .overlay(alignment: .topTrailing) {
                    if !isRunning {
                        outcomeBadge(failed: outcome == .failed || outcome == .interrupted)
                            .offset(x: 4, y: -4)
                    }
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(summary)
        .accessibilityLabel(summary)
    }

    private func outcomeBadge(failed: Bool) -> some View {
        let tint = failed ? MokunTheme.danger : MokunTheme.success
        return ZStack {
            Circle().fill(MokunTheme.panelBackground)
            Circle().fill(tint.opacity(MokunOpacity.tintStrong))
            Image(systemName: failed ? "exclamationmark" : "checkmark")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
        }
        .frame(width: MokunIconSize.toolbar, height: MokunIconSize.toolbar)
    }

    /// The cup leaves after the toast's dwell; Reduce Motion drops it without the fade.
    private func scheduleDeparture(of id: String) {
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(MokunMotion.toastSeconds))
            withAnimation(MokunMotion.fade) {
                lingering.removeAll { $0.id == id }
            }
        }
    }
}
