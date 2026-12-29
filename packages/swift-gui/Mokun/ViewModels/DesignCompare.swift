// DesignCompare.swift
// A second version of a page, and two versions of a design side by side: what
// is asked for, and the comparison's state with one preview host per page.
// Mirrors Tauri `use-design-variants.ts` and `use-design-compare-frame.ts`.

import Foundation
import Observation

/// What a second version should do differently (`requestDesignAction` kind `variant`).
enum DesignVariantDiffer: String, CaseIterable, Sendable {
    case layout, colors, type, free

    var title: String {
        switch self {
        case .layout:
            String(localized: "design.differ.layout", defaultValue: "Layout", comment: "Second version: what should be different — the arrangement")
        case .colors:
            String(localized: "design.differ.colors", defaultValue: "Colors", comment: "Second version: what should be different")
        case .type:
            String(localized: "design.differ.type", defaultValue: "Type", comment: "Second version: what should be different — typography")
        case .free:
            String(localized: "design.differ.free", defaultValue: "Surprise me", comment: "Second version: Mokun chooses what differs")
        }
    }
}

struct DesignSecondVersion: Equatable, Sendable {
    let differ: DesignVariantDiffer
    /// The user's own words; nil when the field stayed empty.
    let message: String?

    init(differ: DesignVariantDiffer, words: String) {
        self.differ = differ
        let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)
        message = trimmed.isEmpty ? nil : trimmed
    }
}

/// What a compared page tells the comparison: it is ready again, it scrolled, a zoom chord reached it.
struct DesignCompareHooks {
    var ready: (() -> Void)?
    var scrolled: ((Double?) -> Void)?
    var zoomKey: ((String) -> Bool)?
}

@MainActor
@Observable
final class DesignCompareModel {
    struct Pair: Equatable {
        let projectId: String?
        /// The page selected when it opened: picking another one ends the comparison.
        let selectedId: String
        /// The page that was on screen.
        let base: DesignPreviewPage
        let otherId: String
    }

    private(set) var pair: Pair?
    /// One preview per page while open; dropped with the comparison, which releases the web views.
    private(set) var hosts: [DesignCompareSide: DesignPreviewHost] = [:]
    @ObservationIgnored private var sync = DesignCompareSync()

    var isOpen: Bool { pair != nil }

    /// Compares the page on screen with `otherId`. The preview's own selection and edit session
    /// end first, with what they changed written.
    func open(with otherId: String, store: DesignTabStore) {
        guard let base = store.shownPage, base.id != otherId, let selected = store.selectedPageId,
              store.allPages.contains(where: { $0.id == otherId }) else { return }
        store.holdShownPage()
        let pair = Pair(projectId: store.openProjectId, selectedId: selected, base: base, otherId: otherId)
        store.edits.flushThen { [weak self] in
            guard let self, store.selectedPageId == selected, store.openProjectId == pair.projectId else { return }
            store.endActionsOnCurrentFile()
            self.begin(pair, preview: store.preview)
        }
    }

    func begin(_ next: Pair, preview: DesignPreviewHost) {
        sync = DesignCompareSync()
        hosts = [:]
        for side in DesignCompareSide.allCases {
            hosts[side] = makeHost(side, preview: preview)
        }
        pair = next
        hosts[.a]?.requestFocus()
    }

    /// Back to the page shown before.
    func close(restoring preview: DesignPreviewHost) {
        guard pair != nil else { return }
        pair = nil
        hosts = [:]
        preview.requestFocus()
    }

    /// The design or the selected page changed, or the other page is gone.
    func isStale(in store: DesignTabStore) -> Bool {
        guard let pair else { return false }
        return pair.projectId != store.openProjectId || pair.selectedId != store.selectedPageId
            || !store.allPages.contains { $0.id == pair.otherId }
    }

    /// The page of `side`, as listed now (a new write reloads it).
    func page(_ side: DesignCompareSide, in store: DesignTabStore) -> DesignPreviewPage? {
        guard let pair else { return nil }
        if side == .b { return store.allPages.first { $0.id == pair.otherId } }
        return store.allPages.first { $0.id == pair.base.id } ?? pair.base
    }

    private func makeHost(_ side: DesignCompareSide, preview: DesignPreviewHost) -> DesignPreviewHost {
        let host = DesignPreviewHost()
        host.device = preview.device
        host.zoom = preview.zoom
        host.compareHooks.ready = { [weak self] in self?.apply { $0.ready(side) } }
        host.compareHooks.scrolled = { [weak self] share in self?.apply { $0.scrolled(side, share: share) } }
        host.onDeck = { [weak self] deck in self?.apply { $0.deck(side, index: deck.index, total: deck.total) } }
        // A link in a compared page: the compared page comes back.
        host.onNavigated = { [weak host] _ in host?.returnToTarget() }
        host.onPageEscape = { [weak self, weak preview] in
            if let preview { self?.close(restoring: preview) }
        }
        host.compareHooks.zoomKey = { [weak preview] key in preview?.zoomKey(key) ?? false }
        return host
    }

    private func apply(_ step: (inout DesignCompareSync) -> [DesignCompareSync.Command]) {
        for command in step(&sync) {
            switch command {
            case .scroll(let side, let share): hosts[side]?.send(.scrollShare(share))
            case .slide(let side, let index): hosts[side]?.goDeck(.goto(index))
            }
        }
    }
}
