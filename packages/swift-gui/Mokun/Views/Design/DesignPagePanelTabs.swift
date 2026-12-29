import SwiftUI

/// The three fixed tabs across the top of the page panel; Comments carries the number of open notes.
struct DesignPanelTabBar: View {
    @Environment(DesignTabStore.self) private var store

    var body: some View {
        let open = store.comments.pins.openPins.count
        MokunSegmentedControl(
            segments: [
                .init(value: DesignPanelTab.change, title: "Change", help: "Change the picked element or the page"),
                .init(
                    value: DesignPanelTab.comments,
                    title: open > 0 ? LocalizedStringResource("Comments · \(open)") : MokunAction.designComment.label,
                    help: "The notes on this page"),
                .init(value: DesignPanelTab.history, title: "History", help: "Earlier versions of this page"),
            ],
            selection: store.pagePanel.tab,
            fillsWidth: true,
            accessibilityLabel: "Page panel"
        ) { store.showPanelTab($0) }
    }
}

/// Change: the picked element's fields, else the page's.
struct DesignPanelChange: View {
    let project: ChatProject
    let projects: ChatProjectStore

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        if store.changeShowsElement {
            ScrollView {
                DesignEditPanel(store: store.edits, selection: store)
                    .padding(12)
            }
            .scrollIndicators(.hidden)
        } else {
            DesignPanelPage(project: project, projects: projects)
        }
    }
}

/// The page's comments: Open and Done lists, pins, the hand-over button.
struct DesignPanelComments: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        DesignCommentsPanel(
            comments: store.comments,
            chatSessionId: store.selectedPage?.sessionId ?? apiService.displayedSessionId
        )
    }
}

/// The page's earlier versions: show one in the preview, restore it.
struct DesignPanelHistory: View {
    @Environment(DesignTabStore.self) private var store

    var body: some View {
        DesignVersionsPanel(
            store: store.versions,
            onShow: { store.showVersion($0) },
            onShowCurrent: { store.versions.showCurrent() },
            onRestore: { version in
                Task { await store.versions.restore(version) }
            },
            width: nil,
            maxListHeight: nil,
            copiedFrom: store.history.copiedFrom
        )
        // Read when it opens, again for another page and after each write of it.
        .task(id: store.versions.page) { await store.versions.load() }
    }
}
