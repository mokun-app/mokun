import SwiftUI

/// Hosts the floating outline over the transcript (`ChatView` overlay):
/// follows the scroll position (scroll-spy) and jumps through the existing
/// highlight → scroll path (`ChatView.revealOutlineAnchor`). Hidden without an outline and on a transcript
/// narrower than `minimumTranscriptWidth`.
///
/// The row under the probe line comes from the rows themselves
/// (`chatOutlineProbe` → `ChatOutlineScrollSpy`), reported only when a row
/// starts crossing the line — exact geometry, no per-frame work. Row heights
/// plus the clip offset are the fallback while no mounted row has reported.
struct ChatOutlineOverlay: View {
    let timeline: ChatTimelineViewModel
    let hasLeftBottom: Bool
    /// Brings the anchor message into view, paging older rows in when it is not loaded.
    let onRevealAnchor: (_ anchorMessageId: String) -> Void

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    /// The clicked entry; its line stays focused until the reader scrolls away.
    @State private var selection: ConversationOutlinePolicy.Selection?
    /// Row lookup tables, rebuilt off the main thread when the timeline changes — not per scroll frame.
    @State private var rowTable = ChatOutlineRowTable.empty

    var body: some View {
        GeometryReader { geo in
            if let entries = apiService.chromeState?.conversationOutline?.entries,
               ConversationOutlinePolicy.isActive(entryCount: entries.count),
               geo.size.width >= ConversationOutlinePolicy.minimumTranscriptWidth {
                let derived = currentIndex(entries: entries)
                ConversationOutlineTOC(
                    entries: entries,
                    currentIndex: selection.flatMap { entries.indices.contains($0.index) ? $0.index : nil } ?? derived,
                    maxStripHeight: geo.size.height * ConversationOutlinePolicy.maxStripHeightRatio,
                    loadingAnchorMessageId: timeline.loadingAnchorMessageId,
                    onSelect: { index in
                        selection = .init(index: index, at: Date())
                        onRevealAnchor(entries[index].anchorMessageId)
                    }
                )
                .padding(.trailing, 14)
                .frame(width: geo.size.width, height: geo.size.height, alignment: .trailing)
                .onChange(of: derived) { _, next in
                    selection = ConversationOutlinePolicy.selection(selection, afterScrollTo: next, now: Date())
                }
            }
        }
        .task(id: ChatOutlineRowTable.Key(
            blocksVersion: timeline.cachedBlocksVersion, loadedCount: timeline.loadedBlockCount
        )) {
            let blocks = timeline.cachedBlocks
            let loadedCount = timeline.loadedBlockCount
            let table = await Task.detached(priority: .userInitiated) {
                ChatOutlineRowTable(blocks: blocks, loadedCount: loadedCount)
            }.value
            if !Task.isCancelled { rowTable = table }
        }
        .onChange(of: apiService.displayedSessionId) { _, _ in
            selection = nil
        }
    }

    private func currentIndex(entries: [ConversationOutlineEntry]) -> Int? {
        let probedRow = timeline.outlineSpy.probedRowId.flatMap { rowTable.rowById[$0] } ?? estimatedProbedRow()
        return ConversationOutlinePolicy.currentEntryIndex(
            anchorRows: entries.map { rowTable.rowByMessageId[$0.anchorMessageId] },
            probedRow: probedRow
        )
    }

    /// Fallback before any mounted row has reported: the row under the probe
    /// from measured (or estimated) row heights and the clip offset.
    private func estimatedProbedRow() -> Int? {
        let heights = zip(rowTable.itemIds, rowTable.estimatedHeights).map { row in
            timeline.rowHeights.height(for: row.0, fallback: row.1)
        }
        let total = heights.reduce(0, +)
        let visibleHeight = timeline.viewport.visibleHeight
        let documentTopOffset = timeline.viewport.documentTopOffset
        // Following the tail reports no offset; the viewport then ends at the bottom.
        let top = hasLeftBottom ? documentTopOffset : max(0, total - visibleHeight)
        let ratio = ConversationOutlinePolicy.probeRatio(
            distanceFromBottom: total - visibleHeight - top,
            visibleHeight: visibleHeight
        )
        return ConversationOutlinePolicy.rowIndex(atDocumentY: top + visibleHeight * ratio, heights: heights)
    }
}

/// The transcript row the outline's probe line crosses, as reported by the
/// rows (`chatOutlineProbe`). Written only when the crossing row changes, so
/// observers re-render once per section boundary, not per scroll frame.
@MainActor
@Observable
final class ChatOutlineScrollSpy {
    private(set) var probedRowId: String?

    /// A row started (`true`) or stopped crossing the probe line. Stopping
    /// keeps the id: the gap between two rows must not flicker to the
    /// estimate — the next row's report replaces it.
    func report(rowId: String, crossesProbe: Bool) {
        guard crossesProbe, probedRowId != rowId else { return }
        probedRowId = rowId
    }

    /// An unmounted row can no longer report (scrolled out of the mounted
    /// window, or another chat opened); fall back until a mounted one does.
    func rowDisappeared(_ rowId: String) {
        if probedRowId == rowId { probedRowId = nil }
    }
}

/// Visual-row lookup tables of the loaded timeline for the outline: a pure
/// value built off-main from the cached blocks, so the overlay's body only reads it.
struct ChatOutlineRowTable: Sendable {
    struct Key: Equatable {
        let blocksVersion: Int
        let loadedCount: Int
    }

    static let empty = ChatOutlineRowTable(blocks: [], loadedCount: 0)

    let itemIds: [String]
    let estimatedHeights: [CGFloat]
    let rowById: [String: Int]
    let rowByMessageId: [String: Int]

    init(blocks: [ChatTimelineItem], loadedCount: Int) {
        let visualItems = groupConversationTurns(ChatRenderState.windowedBlocks(blocks, loadedCount: loadedCount))
        itemIds = visualItems.map(\.id)
        estimatedHeights = visualItems.map { ChatRenderState.estimatedHeight(for: $0) }
        var byId: [String: Int] = [:]
        var byMessageId: [String: Int] = [:]
        for (index, item) in visualItems.enumerated() {
            byId[item.id] = index
            for id in item.messageIds { byMessageId[id] = index }
        }
        rowById = byId
        rowByMessageId = byMessageId
    }
}

extension View {
    /// Reports to `spy` when this transcript row starts crossing the outline
    /// probe line (`ConversationOutlinePolicy.probeRatio`). The geometry
    /// transform runs during layout; the action fires only when the crossing flips.
    /// Inactive (no outline shown) attaches nothing. The probe is a background
    /// so the row keeps its identity when `active` flips; removing it fires
    /// `onDisappear`, which clears the spy if this was the probed row.
    @MainActor
    func chatOutlineProbe(rowId: String, spy: ChatOutlineScrollSpy, probeRatio: CGFloat, active: Bool) -> some View {
        background {
            if active {
                Color.clear
                    .onGeometryChange(for: Bool.self) { proxy in
                        ConversationOutlinePolicy.rowCrossesProbe(
                            viewport: proxy.bounds(of: .scrollView),
                            rowHeight: proxy.size.height,
                            probeRatio: probeRatio
                        )
                    } action: { crosses in
                        spy.report(rowId: rowId, crossesProbe: crosses)
                    }
                    .onDisappear { spy.rowDisappeared(rowId) }
            }
        }
    }
}
