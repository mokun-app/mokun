import SwiftUI

extension View {
    /// The chat header's controls on an opaque disc (a pill when it holds several) instead of the
    /// system's Liquid Glass, so the header matches the app's flat, warm surfaces. The toolbar item
    /// that holds it hides its shared glass with `.sharedBackgroundVisibility(.hidden)`.
    func opaqueChrome() -> some View {
        // A toolbar proposes less than a pill of several buttons needs; the pill keeps its own width.
        fixedSize()
            .frame(minWidth: OpaqueChromeMetrics.side, minHeight: OpaqueChromeMetrics.side)
            .background(
                Capsule()
                    .fill(CompanionTheme.panelBackground)
                    .overlay(Capsule().stroke(CompanionTheme.borderSoft, lineWidth: 1))
                    .companionElevation(.raised)
            )
    }
}

enum OpaqueChromeMetrics {
    /// The disc's side: the HIG hit target.
    static let side: CGFloat = 44
}

/// The header button that opens the drawer, on every surface the shell shows.
struct ShellMenuButton: View {
    @Environment(\.chatShell) private var shell

    var body: some View {
        Button {
            shell.openDrawer()
        } label: {
            Image(systemName: "line.3.horizontal")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .medium))
                .foregroundStyle(CompanionTheme.ink)
                .opaqueChrome()
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Menu")
    }
}
