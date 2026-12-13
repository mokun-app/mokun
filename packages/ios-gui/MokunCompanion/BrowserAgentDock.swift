import SwiftUI

/// The agent's one status line over the page: who drives, the live step, Stop, and the hand-over.
struct BrowserAgentDock: View {
    let state: BrowserPaneState
    let stop: () -> Void
    let drive: (String) -> Void

    private var driving: Bool { state.userDriving }

    private var headline: LocalizedStringKey {
        driving ? LocalizedStringKey("You are driving the page") : LocalizedStringKey("Mokun is driving the page")
    }

    private var detail: String? {
        var parts: [String] = []
        if !driving, let step = state.agentIntent?.step { parts.append(String(localized: "Step \(step.index) of \(step.total)")) }
        if let label = state.lastAction?.label { parts.append(label) }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            if !driving { ProgressView().controlSize(.small) }
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(headline).font(.footnote.weight(.semibold))
                if let detail { Text(detail).font(.caption).foregroundStyle(CompanionTheme.inkMuted).lineLimit(1) }
            }
            Spacer(minLength: CompanionSpace.s4)
            Button("Stop", action: stop)
                .tint(CompanionTheme.danger)
            if driving {
                Button("Resume") { drive("release") }.tint(CompanionTheme.accent)
            } else {
                Button("Take control") { drive("take") }.tint(CompanionTheme.accent)
            }
        }
        .buttonStyle(.bordered)
        .controlSize(.small)
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s6)
        .background(CompanionTheme.panelMuted)
        .accessibilityElement(children: .contain)
        .onChange(of: driving) { _, now in
            AccessibilityNotification.Announcement(
                now ? String(localized: "You are driving the page") : String(localized: "Mokun is driving the page")
            ).post()
        }
    }
}
