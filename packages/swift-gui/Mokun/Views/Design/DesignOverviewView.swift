import SwiftUI

/// The Design tab's start page,
/// in place of the chat while no design project is open, modeled on Claude
/// Design: "What should we create?", the composer card, the template grid (one
/// tile per runtime output type) and the Projects / Design systems / Templates
/// tabs. Everything listed comes from the runtime; the draft lives in
/// `DesignTabStore`. Mirrors Tauri `DesignOverview.tsx`.
struct DesignOverviewView: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager

    private static let composerAnchor = "design-composer"
    private static let blueprintHeight: CGFloat = 520
    private static let titlebarBand = MainShellLayout.titlebarHeight

    var body: some View {
        if store.isSetupOpen {
            DesignSystemSetupView(onCreated: openProject)
        } else {
            startPage
        }
    }

    private var startPage: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    header
                        .padding(.bottom, 6)
                    DesignComposerCard(onCreated: openProject)
                        .id(Self.composerAnchor)
                    if let error = store.createError {
                        Text(error)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    DesignTemplateGrid()
                    DesignLibraryTabs(onOpen: openProject)
                        .padding(.top, 24)
                }
                .frame(maxWidth: MokunTheme.composerMaxWidth)
                .padding(.horizontal, 28)
                .padding(.top, 40 + Self.titlebarBand)
                .padding(.bottom, 48)
                .windowAxisCentered()
                // Behind the heading and composer only; it scrolls with them and
                // starts under the titlebar band.
                .background(alignment: .top) {
                    DesignBlueprintGrid(leadIn: Self.titlebarBand)
                        .frame(height: Self.blueprintHeight + Self.titlebarBand)
                }
            }
            .scrollIndicators(.automatic)
            .onChange(of: store.composerFocusRequest) { _, _ in
                withAnimation(MokunMotion.standard) { proxy.scrollTo(Self.composerAnchor, anchor: .top) }
            }
        }
        // The shell pads this page below the titlebar; the page claims that band
        // back so the grid has no hard edge under the Code / Chat / Design switch.
        .padding(.top, -Self.titlebarBand)
    }

    private var header: some View {
        VStack(spacing: 8) {
            Text("What should we create?")
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .multilineTextAlignment(.center)
            Text("Describe it, pick a starting point, and watch it take shape beside the chat.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private func openProject(_ project: ChatProject) {
        store.openDesignProject(project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
    }
}
