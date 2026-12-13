// DesignOpenView.swift
// Which view a design opens in, decided by what it holds (the Tauri client
// keeps the same table in `design-open-view.ts`): one deck opens on its
// slides, one page large, one film with its timeline; several pages (a
// website, variants) or several folders open on the board, where a
// double-click goes into a page. The deck's strip and the film's timeline are
// what that page's own content brings, so only the board is a different place.

import Foundation

enum DesignOpenView: Equatable {
    case deck, page, film, board

    /// nil while the design holds no page yet: the empty state stays.
    static func of(_ units: [DesignPreviewUnit]) -> DesignOpenView? {
        let filled = units.filter { !$0.pages.isEmpty }
        guard let only = filled.first else { return nil }
        if filled.count > 1 || only.pages.count > 1 { return .board }
        switch only.kind {
        case .deck: return .deck
        case .film: return .film
        case .page: return .page
        }
    }
}
