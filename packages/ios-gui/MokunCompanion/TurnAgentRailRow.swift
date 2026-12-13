import SwiftUI
import MokunGUIKit

/// The run record of an agent row: the latest one started by one of the row's tool calls, else the
/// latest of the row's agent. `messages` are the transcript's run-record messages in order.
func resolveCompanionAgentRun(
    toolCallIds: [String],
    agentId: String?,
    in messages: [ChatMessage]
) -> CompanionSubAgentRun? {
    let runs = messages.compactMap(\.subAgentRun)
    let calls = Set(toolCallIds.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })
    if !calls.isEmpty,
       let started = runs.last(where: { run in
           run.spawnToolCallId.map { calls.contains($0.trimmingCharacters(in: .whitespacesAndNewlines)) } ?? false
       }) {
        return started
    }
    guard let agentId, !agentId.isEmpty else { return nil }
    return runs.last { $0.agentId == agentId }
}

/// Cup image of a run: its drink, else the fallback espresso.
func companionAgentCupAsset(_ icon: String?) -> String {
    let key = icon?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
    return key.isEmpty ? "sub-agent-espresso" : "sub-agent-\(key)"
}

private struct CompanionRunMessagesKey: EnvironmentKey {
    static let defaultValue: [ChatMessage] = []
}

extension EnvironmentValues {
    /// Messages carrying a sub-agent run record, for the rail's agent rows.
    var companionRunMessages: [ChatMessage] {
        get { self[CompanionRunMessagesKey.self] }
        set { self[CompanionRunMessagesKey.self] = newValue }
    }
}

/// Rail row of a sub-agent run: cup, name, run title and state. A tap opens the run's detail, the one the
/// chat info sheet lists.
struct TurnAgentRailRow: View {
    private let railMetrics = RailMetrics()
    let item: RailDisplayRow<TurnStepSnapshot>
    @Environment(\.companionRunMessages) private var runMessages
    @Environment(\.requestRailBodies) private var requestBodies
    @State private var showsDetail = false

    var body: some View {
        let run = resolveCompanionAgentRun(
            toolCallIds: item.members.compactMap(\.toolCallId),
            agentId: item.row.agentId,
            in: runMessages
        )
        let running = run?.isRunning ?? (item.row.phase == .running || item.row.phase == .pending)
        let failed = run?.isFailed ?? (item.row.phase == .failed)
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            thoughts
            // The row opens the run's detail, not a body: it shows no disclosure chevron.
            if let run {
                Button {
                    Haptics.selection()
                    showsDetail = true
                } label: {
                    runLine(run, running: running, failed: failed).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint(String(localized: "Opens the sub-agent run"))
            } else {
                runLine(run, running: running, failed: failed)
            }
        }
        .sheet(isPresented: $showsDetail) {
            if let run {
                TurnAgentDetailSheet(key: SubAgentRunKey(run), runs: runMessages.compactMap(\.subAgentRun))
            }
        }
    }

    /// The agent row has no expand body of its own, so the thoughts that led up to it stay in view,
    /// whole: they ask for the rail's bodies as soon as they show.
    @ViewBuilder
    private var thoughts: some View {
        if !item.thoughts.isEmpty {
            TurnAlignedRow {
                Image(systemName: "brain")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            } content: {
                TurnCarriedThoughts(texts: item.thoughts, showsGlyph: false)
            }
            .onAppear { requestBodies?() }
        }
    }

    private func runLine(_ run: CompanionSubAgentRun?, running: Bool, failed: Bool) -> some View {
        HStack(spacing: CompanionSpace.s8) {
            cup(run?.icon)
            Text(run?.name ?? String(localized: "Sub-agent"))
                .companionFont(MokunType.railTitle)
                .foregroundStyle(failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                .lineLimit(1)
                .layoutPriority(1)
            if let title = RailRowFacts.resolve(
                title: run?.name ?? String(localized: "Sub-agent"), detail: run?.title, programs: [], outcome: nil,
                running: false, failed: false, merged: false
            ).detail {
                Text(title)
                    .companionFont(MokunType.railDetail)
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            Spacer(minLength: 6)
            if running {
                TurnRunningDot()
            } else if failed {
                Image(systemName: "xmark")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.danger)
                    .accessibilityLabel(String(localized: "Failed"))
            } else {
                TurnDoneCheck()
            }
        }
        .railRowMinHeight()
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func cup(_ icon: String?) -> some View {
        let asset = companionAgentCupAsset(icon)
        return Image(UIImage(named: asset) == nil ? "sub-agent-espresso" : asset)
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .frame(width: 18, height: 18)
            .accessibilityHidden(true)
    }
}

/// The run detail of the info sheet, presented from the transcript row.
private struct TurnAgentDetailSheet: View {
    let key: SubAgentRunKey
    let runs: [CompanionSubAgentRun]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            SubAgentDetailView(key: key, runs: runs)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { dismiss() }
                    }
                }
        }
    }
}
