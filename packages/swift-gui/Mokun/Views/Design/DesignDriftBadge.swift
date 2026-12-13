import SwiftUI

/// "Styles changed": the page was written before its design's source changed
/// (`DesignPageDrift`). Sits where the page's title shows — the variant menu
/// and its rows, the board and the Canvas header; the tooltip names the components and
/// styles that changed. With `update` it also offers "Update pages", which asks the page's chat for a
/// `restyle` job; the pill alone only reports.
struct DesignDriftBadge: View {
    /// The action beside the pill: runs the request, or waits with its reason.
    struct Update {
        let lock: String?
        let action: () -> Void
    }

    let drift: DesignPageDrift
    var update: Update? = nil

    var body: some View {
        HStack(spacing: 4) {
            McpScopeBadge(title: String(localized: "Styles changed", comment: "Design: badge on a page older than its design system's source"), tint: MokunTheme.warning)
                .fixedSize()
                .help(drift.help)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Styles changed")
                .accessibilityHint(drift.help)
            if let update {
                MokunToolbarLabelButton(
                    title: .verbatim(DesignActionKind.restyle.label), systemImage: DesignActionKind.restyle.systemImage,
                    help: .verbatim(update.lock ?? DesignActionKind.restyle.help), action: update.action
                )
                .disabled(update.lock != nil)
            }
        }
    }
}

/// The selected page's badge in the Design preview bar, with "Update pages" while the page is shown.
struct DesignPageDriftMark: View {
    let drift: DesignPageDrift

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        DesignDriftBadge(drift: drift, update: .init(
            lock: store.actionLock(running: apiService.currentState?.generating == true)
        ) {
            store.request(.restyle, changed: drift, shownChat: apiService.displayedSessionId)
        })
    }
}
