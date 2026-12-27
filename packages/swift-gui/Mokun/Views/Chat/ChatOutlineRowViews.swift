import MokunGUIKit
import SwiftUI

/// Transcript row for outline material (`OutlineRowPresentation`). The answer
/// cards carry no horizontal gutter of their own: a standalone row adds the
/// transcript gutter here, a card inside an assistant row (`embeddedInAnswer`)
/// sits in that row's gutter.
struct OutlineTimelineRow: View {
    let row: OutlineRowPresentation
    var embeddedInAnswer = false

    @Environment(\.chatTranscriptHydrator) private var transcriptHydrator

    var body: some View {
        switch row.kind {
        case .chapter(let chapter):
            ChapterDividerRow(chapter: chapter)
        case .followUps(let followUps):
            FollowUpChips(rowOrder: row.message.order, followUps: followUps)
        case .sideTask, .emailDraft, .places:
            card.padding(.horizontal, embeddedInAnswer ? 0 : ChatGutter.rowHorizontal)
        }
    }

    @ViewBuilder
    private var card: some View {
        switch row.kind {
        case .sideTask(let task):
            SideTaskCard(messageId: row.message.id, task: task)
        case .emailDraft(let draft):
            // A fork keeps the message ids: its card is another one, not the source chat's.
            EmailDraftCard(messageId: row.message.id, sessionId: transcriptHydrator.sessionId, draft: draft)
                .id(transcriptHydrator.sessionId)
        case .places(let places):
            PlacesMapCard(messageId: row.message.id, places: places)
        case .chapter, .followUps:
            EmptyView()
        }
    }
}

/// Hairline across the content column with the chapter title; the summary
/// stays in the tooltip.
struct ChapterDividerRow: View {
    let chapter: ChapterPresentation

    var body: some View {
        HStack(spacing: 10) {
            Text(chapter.title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.tail)
                .layoutPriority(1)
            Rectangle()
                .fill(MokunTheme.borderSoft)
                .frame(height: 1)
        }
        .padding(.horizontal, ChatGutter.rowHorizontal)
        .padding(.top, 20)
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .help(chapter.summary ?? chapter.title)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Chapter: \(chapter.title)")
        .accessibilityAddTraits(.isHeader)
    }
}

/// The agent's offer to run a related task in a new chat (`suggest_side_task`).
/// Start / Dismiss go to the runtime; status changes arrive as a message upsert.
struct SideTaskCard: View {
    let messageId: String
    let task: SideTaskPresentation

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var isWorking = false
    @State private var didStart = false
    @State private var startedSessionId: String?
    @State private var failure: String?
    @State private var showsPrompt = false

    private var status: String { didStart && task.status == "offered" ? "started" : task.status }
    private var openSessionId: String? { task.sessionId ?? startedSessionId }

    var body: some View {
        if status == "dismissed" {
            Text("Suggested task dismissed: \(task.title)")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .padding(.vertical, 4)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            card
                .padding(.vertical, 6)
        }
    }

    private var card: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                MokunIconTile(systemImage: "arrow.triangle.branch", size: 28)
                VStack(alignment: .leading, spacing: 4) {
                    Text(task.title)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(2)
                    if !task.summary.isEmpty {
                        Text(task.summary)
                            .font(MokunType.chrome(MokunType.label))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .lineLimit(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if showsPrompt {
                        Text(task.prompt)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.top, 4)
                    }
                }
                Spacer(minLength: 4)
                MokunToolbarButton(
                    systemImage: showsPrompt ? "chevron.up" : "chevron.down",
                    help: showsPrompt ? "Hide task prompt" : "Show task prompt",
                    size: MokunControlSize.miniIcon
                ) {
                    showsPrompt.toggle()
                }
            }
            actions
            if let failure {
                Text(failure)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
    }

    @ViewBuilder
    private var actions: some View {
        HStack(spacing: 8) {
            if status == "started" {
                Text("Started in a new chat")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                Spacer(minLength: 0)
                if let openSessionId, !openSessionId.isEmpty {
                    Button("Open") { open(openSessionId) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            } else {
                Button {
                    start()
                } label: {
                    HStack(spacing: 6) {
                        if isWorking { MokunSpinner(size: .mini) }
                        Text("Start task")
                    }
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                Button("Dismiss") { dismiss() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                Spacer(minLength: 0)
            }
        }
        .disabled(isWorking)
    }

    private func start() {
        isWorking = true
        failure = nil
        Task {
            let result = await apiService.startSideTask(messageId: messageId)
            isWorking = false
            if result.success {
                didStart = true
                startedSessionId = result.sessionId
            } else {
                failure = result.reason ?? String(localized: "The task could not be started.")
            }
        }
    }

    private func dismiss() {
        isWorking = true
        failure = nil
        Task {
            let result = await apiService.dismissSideTask(messageId: messageId)
            isWorking = false
            if !result.success {
                failure = result.reason ?? String(localized: "The suggestion could not be dismissed.")
            }
        }
    }

    private func open(_ sessionId: String) {
        guard !sessionId.isEmpty else { return }
        appState.selectedSessionId = sessionId
        guard sessionId != apiService.displayedSessionId else { return }
        Task {
            let ok = (try? await apiService.switchSession(id: sessionId)) ?? false
            if !ok {
                appState.showToast(String(localized: "Could not open the task's chat"), isError: true)
                appState.selectedSessionId = apiService.currentState?.sessionId
            }
        }
    }
}
