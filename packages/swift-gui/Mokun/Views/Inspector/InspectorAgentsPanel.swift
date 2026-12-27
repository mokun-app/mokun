// Inspector/InspectorAgentsPanel.swift
// The inspector's Agents tab (code mode): the session's sub-agents grouped
// Running / Done, and one agent's detail (`SubAgentDetailBody`, the view the
// dialog shows too) behind an "All sub-agents" back control. The selected run lives
// on `MokunAppState.inspectedSubAgentStartId`, which the timeline rows and the
// pet's cups set through `openSubAgent`.

import SwiftUI

struct InspectorAgentsPanel: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        let messages = apiService.currentState?.messages ?? []
        Group {
            if let selected = appState.inspectedSubAgentStartId,
               messages.contains(where: { $0.id == selected }) {
                VStack(spacing: 0) {
                    backBar
                    MokunDivider(strength: .hairline)
                    SubAgentDetailBody(startMessageId: selected, metrics: .inspector)
                }
            } else {
                list(subAgentListing(in: messages))
            }
        }
        .onChange(of: apiService.displayedSessionId) { _, _ in
            appState.inspectedSubAgentStartId = nil
        }
    }

    private var backBar: some View {
        HStack {
            Button {
                appState.inspectedSubAgentStartId = nil
            } label: {
                HStack(spacing: 4) {
                    MokunSymbolImage(name: "chevron.left", pointSize: MokunIconSize.tiny, weight: .semibold)
                    Text("All sub-agents")
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                }
                .foregroundStyle(MokunTheme.inkSecondary)
                .padding(.vertical, 4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
    }

    // MARK: List

    @ViewBuilder
    private func list(_ listing: SubAgentListing) -> some View {
        if listing.isEmpty {
            MokunEmptyState(compact: "No sub-agents in this chat yet.")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if !listing.running.isEmpty {
                        group(Text("Running · \(listing.running.count)"), entries: listing.running)
                    }
                    if !listing.done.isEmpty {
                        group(Text("Done · \(listing.done.count)"), entries: listing.done)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func group(_ title: Text, entries: [SubAgentListEntry]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            title.mokunSectionLabel()
            VStack(alignment: .leading, spacing: 4) {
                ForEach(entries) { entry in
                    InspectorAgentRow(entry: entry) { appState.inspectedSubAgentStartId = entry.id }
                }
            }
        }
    }
}

// MARK: - Rows

private struct InspectorAgentRow: View {
    let entry: SubAgentListEntry
    let action: () -> Void
    @State private var isHovered = false

    private var display: SubAgentRunDisplay { entry.display }
    private var isRunning: Bool { display.status == .running }

    var body: some View {
        Button(action: action) {
            Group {
                if isRunning { runningContent } else { doneContent }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(MokunTheme.panelMuted.opacity(isHovered ? MokunOpacity.dimmed : MokunOpacity.subtleFill))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering in
            withAnimation(MokunMotion.quick) { isHovered = hovering }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([display.name, display.title, display.status.summaryLabel].joined(separator: ", "))
        .accessibilityAddTraits(.isButton)
    }

    private var runningContent: some View {
        HStack(alignment: .top, spacing: 10) {
            SubAgentIcon(key: display.icon, size: 36)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(display.name)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    typeChip
                }
                Text(display.title)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(2)
                HStack(spacing: 6) {
                    SubAgentStatusGlyph(status: .running, size: 12)
                    Text(display.activity ?? SubAgentRunStatus.running.label)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(facts(nowMs: context.date.timeIntervalSince1970 * 1000))
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .monospacedDigit()
                        .lineLimit(1)
                }
            }
        }
    }

    @ViewBuilder
    private var typeChip: some View {
        if let type = display.agentType, let label = subAgentTypeLabel(type) {
            MokunChip(size: .compact, systemImage: subAgentTypeIconName(type)) { Text(label).lineLimit(1) }
        }
    }

    private var doneContent: some View {
        HStack(alignment: .top, spacing: 10) {
            SubAgentIcon(key: display.icon, size: 28)
                .opacity(display.status == .interrupted ? MokunOpacity.dimmed : 1)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(display.name)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(display.status == .interrupted ? MokunTheme.inkMuted : MokunTheme.ink)
                        .lineLimit(1)
                        .layoutPriority(1)
                    Text(display.title)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                Text(outcomeLine)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(display.status == .failed
                        ? MokunTheme.danger.opacity(MokunOpacity.nearSolid)
                        : MokunTheme.inkMuted)
                    .monospacedDigit()
                    .lineLimit(1)
            }
        }
    }

    /// "Done · 38 steps · 10m 4s" — the outcome word first, then what the run cost.
    private var outcomeLine: String {
        [display.status.summaryLabel, facts(nowMs: display.endedAtMs ?? display.startedAtMs ?? 0)].joined(separator: " · ")
    }

    /// "12 steps · 1m 17s · 412k tokens"
    private func facts(nowMs: TimeInterval) -> String {
        [
            subAgentStepCountLabel(display.stepCount),
            display.startedAtMs.map { subAgentElapsedLabel(fromMs: $0, toMs: nowMs) },
            subAgentUsageLabel(display.usage)
        ]
        .compactMap { $0 }
        .joined(separator: " · ")
    }
}
