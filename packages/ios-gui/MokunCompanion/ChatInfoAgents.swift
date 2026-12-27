import MokunGUIKit
import SwiftUI

/// The chat's sub-agent runs with their cups and states, running ones first; a row opens the run's page.
struct ChatInfoAgents: View {
    let runs: [SubAgentRunPresentation]

    var body: some View {
        if runs.isEmpty {
            CompanionEmptyState(
                title: Text("No sub-agents in this chat yet"),
                systemImage: ChatInfoSlot.agents.icon
            )
        } else {
            List(Array(runs.enumerated()), id: \.offset) { _, run in
                NavigationLink(value: SubAgentRunKey(run)) {
                    ChatInfoAgentRow(run: run)
                }
                .listRowBackground(CompanionTheme.panelBackground)
            }
            .scrollContentBackground(.hidden)
            .navigationDestination(for: SubAgentRunKey.self) { key in
                SubAgentDetailView(key: key, runs: runs)
            }
        }
    }
}

/// The agent's cup in its drink, the espresso when the asset is missing.
struct SubAgentCup: View {
    let icon: String?
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 22

    init(icon: String?, side: CGFloat = 22) {
        self.icon = icon
        _side = ScaledMetric(wrappedValue: side, relativeTo: .body)
    }

    var body: some View {
        let asset = companionAgentCupAsset(icon)
        Image(UIImage(named: asset) == nil ? "sub-agent-espresso" : asset)
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .frame(width: side, height: side)
            .accessibilityHidden(true)
    }
}

private struct ChatInfoAgentRow: View {
    let run: SubAgentRunPresentation

    var body: some View {
        HStack(spacing: CompanionSpace.s10) {
            SubAgentCup(icon: run.icon)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(run.name)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .medium))
                    .foregroundStyle(run.isFailed ? CompanionTheme.danger : CompanionTheme.ink)
                    .lineLimit(1)
                if let title = SubAgentRunFacts.trimmed(run.title) {
                    Text(title)
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(2)
                }
                SubAgentStatusLine(run: run)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
