import SwiftUI

/// What a load error on a dev-server port shows about its server: state, the last log lines and the restart.
struct BrowserServerTaskPanel: View {
    let task: BrowserPaneLoadTask
    let isRestarting: Bool
    let error: String?
    let onRestart: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Text(Self.statusText(task))
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
            let lines = Self.lastLines(task.log ?? [])
            if !lines.isEmpty {
                ScrollView(.vertical) {
                    Text(lines.joined(separator: "\n"))
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(8)
                }
                .frame(maxWidth: 520, maxHeight: 140)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                        .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                )
            }
            HStack(spacing: 8) {
                Button("Restart", action: onRestart)
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(isRestarting)
                if isRestarting { MokunSpinner() }
            }
            if let error {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// "Server npm run dev exited (code 1)" / "…stopped" / "…is running".
    static func statusText(_ task: BrowserPaneLoadTask) -> String {
        if task.isRunning { return String(localized: "Server \(task.command) is running") }
        if let code = task.exitCode { return String(localized: "Server \(task.command) exited (code \(code))") }
        return String(localized: "Server \(task.command) was stopped")
    }

    /// The tail of the log, blank lines dropped.
    static func lastLines(_ log: [String], limit: Int = 12) -> [String] {
        Array(log.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.suffix(limit))
    }
}
