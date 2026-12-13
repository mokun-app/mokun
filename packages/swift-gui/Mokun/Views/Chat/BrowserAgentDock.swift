import SwiftUI

/// The floating dock over the page while the agent acts or the user drives: who
/// holds the page, the agent's current action, and the way to switch. It takes
/// no room from the page.
struct BrowserAgentDock: View {
    let mode: BrowserAgentDockMode
    let detail: String?
    let onTake: () -> Void
    let onRelease: () -> Void
    let onStop: () -> Void

    var body: some View {
        let shape = Capsule(style: .continuous)
        HStack(spacing: 12) {
            Circle()
                .fill(MokunTheme.accent)
                .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
                .padding(4)
                .background(Circle().fill(MokunTheme.accent.opacity(MokunOpacity.tintStrong)))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                Text(title)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                if let detail, !detail.isEmpty {
                    Text(detail)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                }
            }
            switch mode {
            case .acting:
                Button("Take control", action: onTake)
                    .buttonStyle(MokunSecondaryButtonStyle())
            case .driving:
                Button("Continue", action: onRelease)
                    .buttonStyle(MokunPrimaryButtonStyle())
            }
            MokunToolbarButton(systemImage: "stop.fill", help: "Stop", action: onStop)
        }
        .padding(.leading, 12)
        .padding(.trailing, 6)
        .padding(.vertical, 6)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: 4)
        .padding(.horizontal, 16)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(title))
    }

    var title: String { BrowserAgentDock.title(mode) }

    static func title(_ mode: BrowserAgentDockMode) -> String {
        switch mode {
        case .acting: String(localized: "Mokun is controlling the page")
        case .driving: String(localized: "You are controlling the page")
        }
    }
}
