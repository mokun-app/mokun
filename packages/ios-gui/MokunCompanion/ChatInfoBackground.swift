import SwiftUI

/// The chat's background commands, running ones first: a spinner while one runs, a check or a cross after.
struct ChatInfoBackground: View {
    let tasks: [CompanionBackgroundTask]

    var body: some View {
        List(BackgroundTaskFacts.ordered(tasks)) { task in
            ChatInfoBackgroundRow(task: task)
                .listRowBackground(CompanionTheme.panelBackground)
        }
        .scrollContentBackground(.hidden)
    }
}

private struct ChatInfoBackgroundRow: View {
    let task: CompanionBackgroundTask

    var body: some View {
        HStack(spacing: CompanionSpace.s10) {
            statusMark
                .frame(width: CompanionIconSize.toolbar)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(task.title)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .medium))
                    .foregroundStyle(task.isFailed ? CompanionTheme.danger : CompanionTheme.ink)
                    .lineLimit(1)
                HStack(spacing: CompanionSpace.s4) {
                    Text(statusLabel)
                    Text(task.anchor, style: .relative)
                }
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
                .lineLimit(1)
            }
            Spacer(minLength: CompanionSpace.s6)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var statusMark: some View {
        if task.isRunning {
            ProgressView().controlSize(.small)
        } else if task.isFailed {
            Image(systemName: "xmark.circle")
                .foregroundStyle(CompanionTheme.danger)
                .accessibilityHidden(true)
        } else {
            Image(systemName: "checkmark.circle")
                .foregroundStyle(CompanionTheme.inkMuted)
                .accessibilityHidden(true)
        }
    }

    private var statusLabel: String {
        switch task.status {
        case "running": return String(localized: "Running")
        case "completed": return String(localized: "Done")
        case "killed": return String(localized: "Stopped")
        default: return String(localized: "Failed")
        }
    }
}
