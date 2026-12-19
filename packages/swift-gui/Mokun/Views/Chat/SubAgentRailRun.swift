// Chat/SubAgentRailRun.swift
// A sub-agent run is drawn by the rail chip of the tool call that started it (never twice):
// this file holds the lookup from that chip to its run record and the record it opens to.

import SwiftUI
import MokunGUIKit

/// True when a run record names the tool call that started it, so its rail chip draws it and the
/// standalone block stays out. Records of older sessions carry no call id and keep the block.
func subAgentRunIsRailAnchored(_ message: StoreMessage) -> Bool {
    guard let id = message.subAgentRun?.spawnToolCallId?.trimmingCharacters(in: .whitespacesAndNewlines) else {
        return false
    }
    return !id.isEmpty
}

/// The run an agent chip paints: the latest record started by one of the chip's tool calls, else the
/// latest record of the chip's agent. `runs` are the transcript's run-record messages in order.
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

/// The run record an agent chip opens to: the run's card (running) or compact row (finished), opening the inspector.
struct TurnAgentRunRecord: View {
    let item: RailDisplayChip<TurnStepSnapshot>
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.chatFontSize) private var fontSize

    /// The record that names the chip: the latest one its tool calls started.
    static func record(of item: RailDisplayChip<TurnStepSnapshot>, in runs: [StoreMessage]) -> StoreMessage? {
        resolveRailAgentRun(toolCallIds: item.members.compactMap(\.toolCallId), agentId: item.chip.agentId, in: runs)
    }

    var body: some View {
        if let start = Self.record(of: item, in: toolMessageIndex.runs), let record = start.subAgentRun {
            SubAgentAccordionRow(
                run: SubAgentRun(name: record.name, startMessage: start, content: [], endMessage: nil),
                embeddedInRail: true
            )
        } else {
            placeholder
        }
    }

    /// The run record lands a moment after its spawn step; the body holds its place meanwhile.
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
            if item.chip.phase == .running || item.chip.phase == .pending {
                SubAgentStatusGlyph(status: .running, size: 12)
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
    }
}
