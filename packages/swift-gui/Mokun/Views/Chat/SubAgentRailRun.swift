// Chat/SubAgentRailRun.swift
// A sub-agent run is drawn by the rail row of the tool call that started it (never twice):
// this file holds the lookup from that row to its run record and the row itself.

import SwiftUI
import MokunGUIKit

/// True when a run record names the tool call that started it, so its rail row draws it and the
/// standalone block stays out. Records of older sessions carry no call id and keep the block.
func subAgentRunIsRailAnchored(_ message: StoreMessage) -> Bool {
    guard let id = message.subAgentRun?.spawnToolCallId?.trimmingCharacters(in: .whitespacesAndNewlines) else {
        return false
    }
    return !id.isEmpty
}

/// The run an agent row paints: the latest record started by one of the row's tool calls, else the
/// latest record of the row's agent. `runs` are the transcript's run-record messages in order.
func resolveRailAgentRun(
    toolCallIds: [String],
    agentId: String?,
    in runs: [StoreMessage]
) -> StoreMessage? {
    let calls = Set(toolCallIds.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })
    if !calls.isEmpty,
       let started = runs.last(where: { run in
           run.subAgentRun?.spawnToolCallId.map { calls.contains($0.trimmingCharacters(in: .whitespacesAndNewlines)) } ?? false
       }) {
        return started
    }
    guard let agentId, !agentId.isEmpty else { return nil }
    return runs.last { $0.subAgentRun?.agentId == agentId }
}

/// Rail row of an agent: the run's card (running) or compact row (finished), opening the inspector.
struct TurnAgentRailRow: View {
    let item: RailDisplayRow<TurnStepSnapshot>
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if !item.thoughts.isEmpty { thoughts }
            // The row opens the inspector, not a body: it keeps the disclosure gutter empty.
            run.padding(.leading, TurnActivityMetrics.gutterWidth)
        }
    }

    /// The agent row has no expand body, so the thoughts that led up to it stay in view.
    private var thoughts: some View {
        TurnAlignedRow {
            Image(systemName: "brain")
                .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                .foregroundStyle(MokunTheme.railInk)
                .frame(width: TurnActivityMetrics.iconSize, height: TurnActivityMetrics.iconSize)
                .accessibilityHidden(true)
        } content: {
            TurnCarriedThoughts(texts: item.thoughts, showsGlyph: false)
        }
    }

    @ViewBuilder
    private var run: some View {
        let start = resolveRailAgentRun(
            toolCallIds: item.members.compactMap(\.toolCallId),
            agentId: item.row.agentId,
            in: toolMessageIndex.runs
        )
        if let start, let record = start.subAgentRun {
            SubAgentAccordionRow(
                run: SubAgentRun(name: record.name, startMessage: start, content: [], endMessage: nil),
                embeddedInRail: true
            )
        } else {
            placeholder
        }
    }

    /// The run record lands a moment after its spawn step; the row holds its place meanwhile.
    private var placeholder: some View {
        HStack(spacing: 8) {
            SubAgentIcon(key: nil, size: 18)
            Text("Sub-agent")
                .font(MokunType.chatUi(fontSize, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
            if let detail = item.step.subtitle?.nilIfEmpty {
                Text(detail)
                    .font(MokunType.chatUi(max(11, fontSize - 1)))
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            Spacer(minLength: 6)
            if item.row.phase == .running || item.row.phase == .pending {
                SubAgentStatusGlyph(status: .running, size: 12)
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
    }
}
