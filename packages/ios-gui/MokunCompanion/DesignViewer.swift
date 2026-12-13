import MokunGUIKit
import SwiftUI

/// One design, read-only: its pages in the web view (pinch to zoom; a deck's slides turn with a swipe in the
/// page itself), a menu to pick another page or variant, and the page's comments.
struct DesignViewer: View {
    let design: DesignSummary
    @Environment(DesignCatalog.self) private var catalog
    @EnvironmentObject private var api: CompanionAPI
    @State private var selectedId: String?
    @State private var comments: DesignCommentsModel?
    @State private var showsComments = false
    @StateObject private var sharer = ArtifactSharer()

    private var pages: [DesignPageRef] { catalog.pages(of: design) }
    private var selected: DesignPageRef? { pages.first { $0.id == selectedId } ?? pages.first }

    var body: some View {
        content
            .navigationTitle(design.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if pages.count > 1 { ToolbarItem(placement: .topBarTrailing) { pageMenu } }
                if comments != nil { ToolbarItem(placement: .topBarTrailing) { commentsButton } }
                if let selected { ToolbarItem(placement: .topBarTrailing) { shareMenu(of: selected) } }
            }
            .artifactSharing(sharer)
            .task { await catalog.load(design, using: api, force: true) }
            .task(id: selected?.id) { await showComments(of: selected) }
            .sheet(isPresented: $showsComments) {
                if let comments { DesignCommentsSheet(model: comments) }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let page = selected, let url = DesignPreviewRoute.pageURL(sessionId: page.sessionId, ref: page.page.ref) {
            VStack(spacing: CompanionSpace.s0) {
                ArtifactWebView(
                    request: DesignPreviewSchemeHandler.pageRequest(url),
                    transport: api.pageTransport(for: url),
                    allowsZoom: true)
                    .id(page.pictureKey)
                if page.isDeck {
                    Text("Swipe left or right to change slides.")
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .padding(.vertical, CompanionSpace.s8)
                }
            }
        } else if catalog.unreachable.contains(design.id) {
            CompanionEmptyState(
                title: Text("Couldn't load this design"), systemImage: "exclamationmark.triangle",
                message: Text("Check the connection to your \(api.hostKind.name) and try again.")
            ) {
                Button("Retry") { Task { await catalog.load(design, using: api, force: true) } }
                    .buttonStyle(.companionProminent)
            }
        } else if catalog.units[design.id] != nil {
            CompanionEmptyState(
                title: Text("No pages yet"), systemImage: "square.on.square.dashed",
                message: Text("Pages show up here as soon as Mokun has made them."))
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var pageMenu: some View {
        Menu {
            Picker("Page", selection: Binding(get: { selected?.id ?? "" }, set: { selectedId = $0 })) {
                ForEach(pages) { Text($0.page.label).tag($0.id) }
            }
        } label: {
            Image(systemName: "square.on.square")
        }
        .accessibilityLabel("Pages")
    }

    /// The page as the runtime exports it: a self-contained page, PDF, a picture, and slides for a deck.
    private func shareMenu(of page: DesignPageRef) -> some View {
        ArtifactShareMenu(
            target: ArtifactShareTarget(sessionId: page.sessionId, path: page.page.ref, offeredExports: page.exports),
            sharer: sharer)
    }

    private var commentsButton: some View {
        Button {
            Haptics.selection()
            showsComments = true
        } label: {
            Image(systemName: (comments?.comments.open.isEmpty ?? true) ? "bubble.left" : "bubble.left.fill")
        }
        .accessibilityLabel("Comments")
    }

    private func showComments(of page: DesignPageRef?) async {
        guard let page else { comments = nil; return }
        let model = DesignCommentsModel(page: page, api: api)
        comments = model
        await model.load()
    }
}
