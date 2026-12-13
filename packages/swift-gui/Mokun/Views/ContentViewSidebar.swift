import SwiftUI

enum SidebarMetrics {
    static let rowHeight: CGFloat = MokunControlSize.row
    static let projectHeight: CGFloat = 52
    static let rowCornerRadius: CGFloat = 8
    static let iconColumnWidth: CGFloat = 22
    /// Gap between a row's glyph column and its label.
    static let navLabelGap: CGFloat = 10
    /// The nav rows' outer inset and their own padding.
    static let navInset: CGFloat = 12
    static let navRowPadding: CGFloat = 8
    /// The list scrolls 6 pt inside the sidebar edge; its rows' fills span that width.
    static let treeInset: CGFloat = 6
    /// Edge A (from the sidebar's left): nav glyphs, section titles, time labels, project chevrons, loose chat titles.
    static let edgeA: CGFloat = navInset + navRowPadding
    /// Edge B: nav labels and the titles of chats inside a project.
    static let edgeB: CGFloat = edgeA + iconColumnWidth + navLabelGap
    /// A row's leading padding inside the list so its content lands on edge A / edge B.
    static let leadA: CGFloat = edgeA - treeInset
    static let leadB: CGFloat = edgeB - treeInset
    /// Space above a section title ("Projects", "Chats"): more than the gap between rows.
    static let sectionGap: CGFloat = 20
    /// Extra space that sets the primary action apart from the destinations below it.
    static let primaryActionGap: CGFloat = 8
    /// One compact nav row: New chat, Search, the pages, Archive.
    static let navRowHeight: CGFloat = MokunControlSize.treeRow
}

// MARK: - Sidebar View

struct SidebarView: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?

    /// Chat and Code list every project (chat project, code workspace) in one tree; the Design tab has its own.
    private var treeKind: ProjectKind { appState.surfaceMode.capabilities.showsChatProjects ? .chat : .code }

    /// The Design tab's store while that tab is active; nil in Chat and Code.
    private var design: DesignTabStore? {
        guard let designStore, designStore.clientSurface(for: appState.surfaceMode) == .design else { return nil }
        return designStore
    }


    var body: some View {
        VStack(spacing: 0) {
            if design != nil {
                DesignSidebarHeader()
                    .padding([.horizontal, .top], 12)
                    .padding(.bottom, 12)
                divider
            }

            // The Design tab lists folders and designs, never the chats of whichever folder the runtime serves.
            if design != nil {
                DesignSidebarTree()
                    .frame(maxHeight: .infinity)
            } else {
                SessionListView(treeKind: treeKind)
                    .id(treeKind)
                    .frame(maxHeight: .infinity)
            }

            divider

            sidebarFooter
            .overlay(alignment: .top) {
                Rectangle()
                    .fill(MokunTheme.borderSoft.opacity(MokunOpacity.faint))
                    .frame(height: 1)
            }
        }
    }

    // MARK: - Footer

    /// One Settings row in the nav-row form; it opens the window where the user last was.
    /// A project's own settings live on its home ("Project Settings…" in its row's menu), in Code and Chat alike.
    private var sidebarFooter: some View {
        Button {
            appState.presentSettings()
        } label: {
            SidebarNavRow(
                title: "Settings",
                systemImage: "gearshape",
                isActive: appState.presentedModal == .settings
            ) { EmptyView() }
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .help("Settings (\(MokunHotKeys.displayLabel(for: .settings)))")
        .accessibilityLabel("Settings")
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
    }

    private var divider: some View {
        MokunDivider(strength: .section)
    }
}

// MARK: - Top Mode Switcher

struct MokunModeSwitcher: View {
    let selected: ClientSurface
    var iconOnly = false
    let onSelect: (ClientSurface) -> Void

    var body: some View {
        HStack(spacing: 4) {
            ForEach(ClientSurface.allCases) { mode in
                Button {
                    onSelect(mode)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: mode.systemImage)
                            .font(MokunType.glyph(MokunIconSize.caption, weight: .semibold))
                            .accessibilityHidden(true)
                            .frame(width: MokunIconSize.control, height: MokunIconSize.control, alignment: .center)
                        if !iconOnly {
                            Text(mode.label)
                                .font(MokunTheme.chromeFont(MokunType.caption, weight: .semibold))
                        }
                    }
                    .foregroundStyle(selected == mode ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .padding(.horizontal, iconOnly ? 8 : 12)
                    // Titlebar control: 28 + 2 × 4 inset leaves air inside the shell titlebar band.
                    .frame(height: MokunControlSize.compactIcon)
                    .shellSegmentFill(selected: selected == mode)
                }
                .buttonStyle(.plain)
                .focusEffectDisabled()
                .accessibilityLabel(mode.label)
                .help(mode.help)
            }
        }
        .padding(4)
        .shellSegmentRail()
    }
}

// MARK: - Switcher surface

/// The raised, hairline-framed plate behind the project switcher row.
struct SidebarSwitcherFill: View {
    var body: some View {
        RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
            .fill(MokunTheme.chromeRaised.opacity(MokunOpacity.strong))
            .overlay(
                RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
            )
    }
}

// MARK: - Compact connection dot

struct ConnectionStatusDot: View {
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        Circle()
            .fill(apiService.isConnected ? MokunTheme.success : MokunTheme.accentFill)
            .frame(width: 8, height: 8)
            .help(apiService.isConnected ? String(localized: "Connected") : String(localized: "Connecting…"))
    }
}


// MARK: - State decode error banner

/// Shown while the runtime's agent-state payload fails to decode (schema
/// drift between app and runtime). Without it the UI silently renders stale
/// state with no indication anything is wrong.
struct StateDecodeErrorNotice: View {
    let message: String
    let onRetry: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        MokunNoticeCard(
            tone: .warning,
            content: {
                MokunNoticeText(message)
                    .lineLimit(2)
                    .truncationMode(.middle)
            },
            trailing: {
                Button("Retry", action: onRetry)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                MokunToolbarButton(systemImage: "xmark", help: "Dismiss", size: MokunControlSize.miniIcon, action: onDismiss)
            }
        )
        .frame(maxWidth: 560)
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.hoverFill), radius: 12, y: 6)
        .padding(.bottom, 14)
    }
}
