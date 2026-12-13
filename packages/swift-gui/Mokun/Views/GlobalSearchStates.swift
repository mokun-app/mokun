import SwiftUI

/// The palette's key hints: real keycaps, and one slot for the selected row's own shortcut that keeps
/// the width of the widest candidate, so the trailing Esc never moves.
struct GlobalSearchFooter: View {
    enum Slot {
        case none
        case archive
        case run
    }

    let slot: Slot
    /// A scope control exists: only then Tab does something.
    var scopeSwitch = true

    var body: some View {
        HStack(spacing: 16) {
            hint(["↑", "↓"], "Navigate")
            hint(["↵"], "Open")
            if scopeSwitch { hint(["⇥"], "Scope") }
            ZStack(alignment: .leading) {
                hint([MokunHotKeys.displayLabel(spec: "delete|cmd")], "Archive").hidden()
                hint(["⌘↵"], "Run").hidden()
                switch slot {
                case .none: EmptyView()
                case .archive: hint([MokunHotKeys.displayLabel(spec: "delete|cmd")], "Archive")
                case .run: hint(["⌘↵"], "Run")
                }
            }
            Spacer(minLength: 0)
            hint(["esc"], "Close")
        }
        .font(MokunType.chrome(MokunType.caption))
        .foregroundStyle(MokunTheme.inkMuted)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .accessibilityHidden(true)
    }

    private func hint(_ keys: [String], _ label: LocalizedStringKey) -> some View {
        HStack(spacing: 6) {
            HStack(spacing: 4) { ForEach(keys, id: \.self) { PaletteKeycap(label: $0) } }
            Text(label)
        }
    }
}

/// Nothing matched: the query, what was searched, and a way out of a narrowed scope.
struct GlobalSearchNoResults: View {
    let query: String
    let scope: GlobalSearchScope
    let workspaceName: String?
    /// "Everywhere" is on offer: the way out of a narrowed scope.
    var canSearchEverywhere = true
    let onSearchEverywhere: () -> Void

    var body: some View {
        GlobalSearchStateBlock(
            systemImage: "magnifyingglass",
            title: String(localized: "No results for \u{201C}\(query)\u{201D}"),
            detail: detail
        ) {
            if scope != .all, canSearchEverywhere {
                Button("Search everywhere", action: onSearchEverywhere)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }

    private var detail: String? {
        switch scope {
        case .all: return nil
        case .workspace: return workspaceName.map { String(localized: "Only searched in \u{201C}\($0)\u{201D}.") }
        case .archived: return String(localized: "Only archived chats were searched.")
        }
    }
}

/// The search itself failed: what the runtime said, and a fresh try.
struct GlobalSearchError: View {
    let message: String
    let onRetry: () -> Void

    var body: some View {
        GlobalSearchStateBlock(systemImage: "exclamationmark.triangle", title: String(localized: "Search is unavailable"), detail: message) {
            Button("Try again", action: onRetry)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
    }
}

/// A centered icon, title, optional detail line and an action.
private struct GlobalSearchStateBlock<Action: View>: View {
    let systemImage: String
    let title: String
    let detail: String?
    @ViewBuilder var action: Action

    var body: some View {
        VStack(spacing: 6) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.large, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.bottom, 4)
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .multilineTextAlignment(.center)
            if let detail {
                Text(detail)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .multilineTextAlignment(.center)
            }
            action.padding(.top, 6)
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 24)
        .padding(.vertical, 28)
        .accessibilityElement(children: .contain)
    }
}
