import SwiftUI

/// The design's board over the preview: every page of the design on the
/// shared whiteboard editor, arranged freely, with titles, notes and arrows
/// between them. The tiles are the runtime's pictures of the pages; a
/// double-click zooms into that page: the preview, the one live page view,
/// shows through an opening that grows out of the tile once the page has
/// painted (a cross-fade under Reduce Motion), and the board stays mounted and
/// inert until Esc or the path brings it back (`DesignBoardZoom`). Blend stays where it was, in the preview bar's
/// menu for the shown page. The runtime lays the board out and keeps it true to
/// the design's pages (`getDesignBoard`), asked again whenever the files change.
struct DesignBoardView: View {
    let project: ChatProject

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @State private var retry = 0
    /// How far the opening onto the page has grown (0: the tile, 1: the whole board).
    @State private var progress: CGFloat = 0
    /// The page was shown through the opening: a zoom back has something to fall into the tile with.
    @State private var isOpened = false
    @State private var waitedOut = false
    /// Where the board editor sits in the board, below the header: the tile's rect is the editor's.
    @State private var editorOrigin: CGPoint = .zero

    /// What asks the runtime to bring the board up to date.
    private struct ReconcileKey: Hashable {
        let sessionId: String?
        let filesRevision: Int
        let retry: Int
        let refresh: Int
    }

    private var sessionId: String? { apiService.displayedSessionId }

    var body: some View {
        let zoom = store.boardZoom
        VStack(spacing: 0) {
            header
            Rectangle().fill(MokunTheme.borderSoft).frame(height: 1)
            content.onGeometryChange(for: CGPoint.self) { $0.frame(in: .named(Self.space)).origin } action: { editorOrigin = $0 }
        }
        .coordinateSpace(name: Self.space)
        .background(MokunTheme.windowBackground)
        .modifier(DesignBoardOpening(tile: zoom.from, origin: editorOrigin, progress: progress, isOpened: isOpened))
        // A page over the board owns pointer and keys; the board is only looked past.
        .allowsHitTesting(!zoom.boardIsInert)
        .accessibilityHidden(zoom.boardIsInert)
        .task(id: zoom.stage) {
            waitedOut = false
            guard zoom.stage == .entering else { return }
            try? await Task.sleep(for: .seconds(DesignBoardZoom.revealWait))
            if !Task.isCancelled { waitedOut = true }
        }
        .task(id: ZoomRun(stage: zoom.stage, up: store.zoomedPageIsUp || waitedOut || isOpened)) { await run(zoom) }
        .task(id: ReconcileKey(sessionId: sessionId, filesRevision: apiService.workspace.filesRevision, retry: retry, refresh: store.board.refreshToken)) {
            guard let sessionId, !sessionId.isEmpty else { return }
            // A burst of page writes asks once, after it.
            if store.board.info != nil { try? await Task.sleep(for: .milliseconds(400)) }
            guard !Task.isCancelled else { return }
            await store.board.reconcile(sessionId: sessionId, title: project.name)
        }
        .onChange(of: DesignBoardStore.signature(of: store.allPages), initial: true) { _, _ in
            store.board.follow(pages: store.allPages)
        }
        .onExitCommand { store.isBoardOpen = false }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Board")
    }

    private nonisolated static let space = "design-board"

    /// What a zoom's stage asks of the opening: the page grows out of the tile once it is up (the paint gate's own
    /// decision), falls back into it, and a zoom left before it ever showed ends at once.
    private struct ZoomRun: Hashable {
        let stage: DesignBoardZoom.Stage
        let up: Bool
    }

    private func run(_ zoom: DesignBoardZoom) async {
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let duration = DesignBoardZoom.duration(reduceMotion: reduce)
        switch DesignBoardZoom.pose(stage: zoom.stage, painted: store.zoomedPageIsUp || waitedOut || isOpened) {
        case .hidden:
            progress = 0
            isOpened = false
            if zoom.stage == .leaving { store.boardZoom.settle() }
        case .waiting:
            break
        case .grow:
            isOpened = true
            // The opening starts as the tile, then grows.
            try? await Task.sleep(for: .milliseconds(16))
            guard !Task.isCancelled else { return }
            withAnimation(MokunMotion.zoom) { progress = 1 }
            try? await Task.sleep(for: .seconds(duration))
            guard !Task.isCancelled else { return }
            store.boardZoom.settle()
        case .shown:
            isOpened = true
            progress = 1
        case .fall:
            withAnimation(MokunMotion.zoom) { progress = 0 }
            try? await Task.sleep(for: .seconds(duration))
            guard !Task.isCancelled else { return }
            isOpened = false
            store.boardZoom.settle()
        }
    }

    @ViewBuilder
    private var content: some View {
        switch store.board.phase {
        case .idle, .loading:
            InspectorLoadingState(text: String(localized: "Opening board"))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let message):
            VStack(spacing: 12) {
                MokunEmptyState(systemImage: "exclamationmark.triangle", title: "Board failed to load", text: .verbatim(message))
                Button("Reload board") { retry &+= 1 }
                    .buttonStyle(MokunPrimaryButtonStyle())
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready(let info):
            WhiteboardCanvasBody(
                sessionId: sessionId,
                artifact: InspectorArtifact(
                    id: info.path,
                    path: URL(fileURLWithPath: project.rootPath).appendingPathComponent(info.path).path,
                    source: String(localized: "Board"),
                    origin: .generated
                ),
                pages: WhiteboardPagesBinding(
                    host: store, pagesToken: store.board.pagesToken, boardToken: store.board.boardToken,
                    focusToken: store.boardZoom.returns
                )
            )
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Text("Board")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            if let drift = DesignPageDrift.merged(store.allPages.compactMap(\.drift)) { DesignDriftBadge(drift: drift) }
            if store.board.missingCount > 0 {
                Text("\(store.board.missingCount) pages no longer exist")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .help("A marker stays on the board where each of these pages was")
            }
            if store.board.omittedCount > 0 {
                Text("\(store.board.omittedCount) pages did not fit on the board")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            if let error = store.board.staleError {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.danger)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            Spacer(minLength: 0)
            if store.board.hiddenCount > 0, let sessionId {
                MokunToolbarLabelButton(
                    title: "Show \(store.board.hiddenCount) hidden pages", systemImage: "eye",
                    help: "Put the hidden pages back on the board"
                ) {
                    Task { await store.board.showHidden(sessionId: sessionId) }
                }
            }
            MokunToolbarLabelButton(title: "Done", systemImage: "xmark", help: "Back to the preview") {
                store.isBoardOpen = false
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 40)
    }
}

/// The board with an opening onto the page behind it: where the tile was, the page shows through, and the
/// opening grows until it is the whole board. Reduce Motion leaves the opening out and fades the board away.
/// The mask is always there (whole while nothing is open), so the board's web view keeps its place in the tree.
private struct DesignBoardOpening: ViewModifier {
    let tile: CGRect?
    let origin: CGPoint
    let progress: CGFloat
    let isOpened: Bool

    func body(content: Content) -> some View {
        let slides = MokunMotion.isEnabled
        content
            .opacity(isOpened && !slides ? 1 - progress : 1)
            .mask {
                OpeningShape(tile: isOpened && slides ? tile : nil, origin: origin, progress: progress)
                    .fill(style: FillStyle(eoFill: true))
            }
    }
}

/// The whole board minus the opening (`DesignBoardZoom.opening`) as an even-odd path.
private struct OpeningShape: Shape {
    let tile: CGRect?
    let origin: CGPoint
    var progress: CGFloat

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func path(in rect: CGRect) -> Path {
        var path = Path(rect)
        if let tile {
            let opening = DesignBoardZoom.opening(tile: tile, origin: origin, in: rect.size, progress: progress)
            let radius = MokunRadius.row * (1 - progress)
            path.addPath(RoundedRectangle(cornerRadius: radius, style: .continuous).path(in: opening))
        }
        return path
    }
}
