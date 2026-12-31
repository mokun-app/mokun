import AppKit
import SwiftUI

/// The browser pane in the shell's companion slot, sized by `MainShellLayout`
/// exactly like the Canvas column (resize handle while split).
struct BrowserCompanionColumn: View {
    let shellLayout: MainShellLayout
    let height: CGFloat
    @Binding var width: Double

    var body: some View {
        let split = shellLayout.companion
        BrowserPane(
            isVisible: split.showsCompanion,
            isEffectivelyExpanded: split.presentation == .exclusive,
            allowsSplit: split.allowsSplit
        )
            .shellCompanionColumn(
                width: split.companionLayoutWidth,
                height: height,
                isShown: split.showsCompanion,
                handle: split.presentation == .split
                    ? ShellColumnResizeHandle(
                        width: $width,
                        minimum: ShellCompanion.browser.minimumWidth,
                        maximum: shellLayout.companionDragMaximum(for: .browser),
                        standard: ShellCompanion.browser.standardWidth,
                        growth: .leading,
                        accessibilityLabel: String(localized: "Resize browser")
                    ) : nil
            )
    }
}

/// The browser pane's segment in the titlebar view group. A dot marks a page the agent has
/// open while the pane is closed — it never opens the pane by itself.
struct BrowserTitlebarToggle: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(BrowserPaneStore.self) private var store
    @Environment(ChangesReviewStore.self) private var changes

    var body: some View {
        let sessionId = apiService.displayedSessionId
        // The changes column covers an open pane: the button then brings it to the front.
        let isOpen = store.isOpen(for: sessionId) && !changes.isOpen(for: sessionId)
        let hasPage = apiService.workspace.browserPane != nil
        ShellViewSegment(
            systemImage: "globe",
            help: isOpen ? String(localized: "Hide browser") : (hasPage ? String(localized: "Show browser — a page is open") : String(localized: "Show browser")),
            isSelected: isOpen,
            showsDot: hasPage && !isOpen
        ) {
            if isOpen { store.close(sessionId: sessionId) } else { store.open(sessionId: sessionId) }
        }
    }
}

/// The browser's tabs under the navigation row: select, close, and `+` for a
/// new tab. Shown while a page is open (closing the last tab ends the page).
struct BrowserTabStrip: View {
    let tabs: [BrowserPaneTab]
    let onSelect: (BrowserPaneTab) -> Void
    let onClose: (BrowserPaneTab) -> Void
    let onNewTab: () -> Void
    /// The tab the agent works in right now; it carries the Agent badge.
    var agentTabId: String? = nil

    var body: some View {
        HStack(spacing: 2) {
            ScrollViewReader { proxy in
                MokunHorizontalStrip {
                    HStack(spacing: 4) {
                        ForEach(tabs) { tab in
                            MokunTabPill(
                                title: tab.displayTitle,
                                isActive: tab.active,
                                maxTitleWidth: 160,
                                help: tab.url,
                                badge: tab.id == agentTabId ? "Agent" : nil,
                                onSelect: { onSelect(tab) },
                                onClose: { onClose(tab) }
                            ) {
                                BrowserTabIcon(favicon: tab.favicon, isActive: tab.active)
                            }
                            .id(tab.id)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                }
                .onChange(of: tabs.first(where: \.active)?.id) { _, id in
                    guard let id else { return }
                    withAnimation(MokunMotion.quick) { proxy.scrollTo(id) }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            MokunToolbarButton(systemImage: "plus", help: "New tab", action: onNewTab)
                .padding(.trailing, 10)
        }
    }
}

/// The strip above the page while the agent shows it as another device or
/// colour scheme: what is emulated, and a button that gives the pane its own
/// size back (`browserPaneNavigate` `resetEmulation`).
struct BrowserEmulationBar: View {
    let emulation: BrowserPaneEmulation
    let onReset: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: emulation.symbolName, pointSize: MokunIconSize.tiny, weight: .semibold)
                .foregroundStyle(MokunTheme.accent)
            Text(emulation.summary)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityLabel(String(localized: "Page shown as \(emulation.summary)"))
            MokunToolbarLabelButton(
                title: "Reset emulation",
                systemImage: "arrow.counterclockwise",
                action: onReset
            )
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 4)
        .background(MokunTheme.accent.opacity(MokunOpacity.hoverFill))
    }
}

/// A tab's leading icon: the page's favicon at 16 pt, else the globe.
struct BrowserTabIcon: View {
    let favicon: String?
    let isActive: Bool

    var body: some View {
        if let image = BrowserFavicon.image(favicon) {
            Image(nsImage: image)
                .resizable()
                .interpolation(.high)
                .aspectRatio(contentMode: .fit)
                .frame(width: MokunIconSize.toolbar, height: MokunIconSize.toolbar)
                .opacity(isActive ? 1 : MokunOpacity.nearSolid)
                .accessibilityHidden(true)
        } else {
            Image(systemName: "globe")
                .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
    }
}
