import SwiftUI

/// The dev-server task behind a failed page: command, state and the last output lines. Read-only
/// on the phone; starting it again stays on the Mac.
struct BrowserPaneLoadTaskView: View {
    let task: BrowserPaneState.DevTask

    /// How the task stands, in the user's language.
    var status: String {
        if task.running { return String(localized: "Running") }
        if let code = task.exitCode { return String(localized: "Exit code \(code)") }
        if let signal = task.signal { return String(localized: "Ended by signal \(signal)") }
        return String(localized: "Exited")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s2) {
            Text(verbatim: task.command)
                .companionFont(CompanionTheme.mono(CompanionType.micro, weight: .semibold))
                .lineLimit(2)
            Text(status)
                .font(.caption)
                .foregroundStyle(CompanionTheme.inkMuted)
            if !task.log.isEmpty {
                Text(verbatim: task.log.joined(separator: "\n"))
                    .companionFont(CompanionTheme.mono(CompanionType.micro))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .lineLimit(6)
                    .truncationMode(.head)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s4)
        .textSelection(.enabled)
    }
}
