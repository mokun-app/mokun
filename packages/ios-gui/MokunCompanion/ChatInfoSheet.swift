import MokunGUIKit
import SwiftUI

/// Everything about one chat that does not belong in the transcript: plan, files, sources, sub-agents and
/// the MCP tools. One calm header row (title + icon slots), one slot's content below, as the Mac inspector.
struct ChatInfoSheet: View {
    let title: String
    @Binding var slot: ChatInfoSlot
    let runs: [SubAgentRunPresentation]
    let backgroundTasks: [CompanionBackgroundTask]
    let sources: [MessageCitation]
    let projectId: String
    let projectName: String
    let workspaceRoot: String?
    let sessionId: String
    @EnvironmentObject var api: CompanionAPI

    /// nil until the Mac answered; the Overview count and the Files list read the same fetch.
    @State private var artifacts: [ArtifactEntry]?
    @ScaledMetric(relativeTo: .body) private var slotSide: CGFloat = 36

    var body: some View {
        NavigationStack {
            VStack(spacing: CompanionSpace.s0) {
                header
                content
            }
            .toolbar(.hidden, for: .navigationBar)
            .task { artifacts = await api.listArtifacts(sessionId: sessionId) }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s12) {
            HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s12) {
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: CompanionSpace.s8)
                Text(projectName)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .lineLimit(1)
            }
            HStack(spacing: CompanionSpace.s2) {
                ForEach(ChatInfoSlot.visible(hasBackground: !backgroundTasks.isEmpty)) { option in slotButton(option) }
            }
        }
        .padding(.horizontal, CompanionSpace.s20)
        .padding(.top, CompanionSpace.s24)
        .padding(.bottom, CompanionSpace.s8)
    }

    private func slotButton(_ option: ChatInfoSlot) -> some View {
        let selected = option == slot
        let running = ChatInfoFacts.badge(for: option, runs: runs, tasks: backgroundTasks)
        return Button {
            Haptics.selection()
            slot = option
        } label: {
            CompanionSymbolImage(name: option.icon, size: CompanionIconSize.toolbar)
                .frame(maxWidth: .infinity, minHeight: slotSide)
                .foregroundStyle(selected ? CompanionTheme.ink : CompanionTheme.inkMuted)
                .background(
                    RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                        .fill(selected ? CompanionTheme.ink.opacity(CompanionOpacity.hoverFill) : .clear)
                )
                .overlay(alignment: .bottomTrailing) { ChatInfoCountBadge(count: running) }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(option.title)
        .accessibilityValue(running > 0 ? String(localized: "\(running) running") : "")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder
    private var content: some View {
        switch slot {
        case .overview:
            ChatInfoOverview(artifactCount: artifacts?.count, sources: sources) { slot = .files }
        case .files:
            ArtifactListView(sessionId: sessionId, entries: $artifacts)
        case .agents:
            ChatInfoAgents(runs: ChatInfoFacts.orderedRuns(runs))
        case .background:
            ChatInfoBackground(tasks: backgroundTasks)
        case .tools:
            McpPickerView(
                projectId: projectId,
                projectName: projectName,
                workspaceRoot: workspaceRoot,
                catalog: api.state.toolDiagnostics?.chatToolCatalog ?? []
            )
        }
    }
}
