import SwiftUI

/// What a roster row says about its agent: title, the runtime's status, then why it does not run or when it next does.
struct AutomationsAgentFacts: View {
    let agent: CompanionAgentSummary
    let needsTrust: Bool
    let nextRun: String?

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s2) {
            Text(agent.title)
                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
            if let status = CompanionAgentRowStatus(agent) {
                Label(status.label, systemImage: status.systemImage)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                    .foregroundStyle(status.color)
            } else if needsTrust {
                Label("Trust on your \(HostKind.current.name)", systemImage: "lock.shield")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                    .foregroundStyle(CompanionTheme.warning)
            }
            if needsTrust {
                Text("It does not run on its own, and Run now is refused, until you trust it on your \(HostKind.current.name).")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                    .foregroundStyle(CompanionTheme.inkMuted)
            } else if let nextRun {
                Text(nextRun)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
    }
}
