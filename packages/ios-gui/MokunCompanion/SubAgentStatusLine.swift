import MokunGUIKit
import SwiftUI

/// The run's state in one quiet line: a spinner, the current activity and a ticking clock while it works;
/// a check and the duration when done; a red "Failed"; "Stopped" for an interrupted run.
struct SubAgentStatusLine: View {
    let run: SubAgentRunPresentation

    var body: some View {
        HStack(spacing: CompanionSpace.s6) {
            switch run.state {
            case .running: running
            case .completed: done
            case .failed: mark("xmark", Text("Failed"), CompanionTheme.danger)
            case .interrupted: mark("stop.circle", Text("Stopped"), CompanionTheme.inkMuted)
            case .unknown: EmptyView()
            }
        }
        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
        .foregroundStyle(CompanionTheme.inkMuted)
        .lineLimit(1)
    }

    private var running: some View {
        HStack(spacing: CompanionSpace.s6) {
            ProgressView().controlSize(.mini)
            Text(SubAgentRunFacts.activity(run) ?? String(localized: "Running"))
                .truncationMode(.tail)
                .layoutPriority(-1)
            if let since = SubAgentRunFacts.runningSince(run) {
                Text(since, style: .timer).monospacedDigit().fixedSize()
            }
        }
    }

    @ViewBuilder
    private var done: some View {
        Image(systemName: "checkmark")
            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
            .accessibilityHidden(true)
        if let duration = SubAgentRunFacts.durationText(run) {
            Text("Done · \(duration)")
        } else {
            Text("Done")
        }
    }

    private func mark(_ symbol: String, _ label: Text, _ tint: Color) -> some View {
        HStack(spacing: CompanionSpace.s4) {
            Image(systemName: symbol)
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                .accessibilityHidden(true)
            label
        }
        .foregroundStyle(tint)
    }
}
