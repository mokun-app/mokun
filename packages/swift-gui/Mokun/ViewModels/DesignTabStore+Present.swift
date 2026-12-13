// DesignTabStore+Present.swift
// How a page is presented: a deck page (the runtime reads slides out of the
// deck stage) opens the presenter view, any other page the plain full-screen
// window.

import Foundation

enum DesignPresentation: Equatable {
    case deck([DeckSlideNotes])
    case page
}

extension DesignTabStore {
    /// A page that cannot be read as a deck (no stage, an old runtime, a failed read) presents as a plain page.
    func presentation(of page: DesignPreviewPage) async -> DesignPresentation {
        guard let client else { return .page }
        let slides = (try? await client.designDeckNotes(sessionId: page.sessionId, ref: page.ref)) ?? []
        return slides.isEmpty ? .page : .deck(slides)
    }

    /// `unit`'s pages in the order "Present all variants" takes them: along the board's arrows from the shown page
    /// (`DesignFlowOrder`); without a board read yet, as the unit lists them.
    func presentationOrder(of unit: DesignPreviewUnit) -> [DesignPreviewPage] {
        let ids = unit.pages.map(\.id)
        let sequence = board.info.map {
            DesignFlowOrder.sequence(flows: $0.flows, start: selectedPageId, pages: ids)
        } ?? ids
        let byId = Dictionary(unit.pages.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return sequence.compactMap { byId[$0] }
    }

    /// The listed page of a running deck presentation was written again: the presenter reloads it and reads
    /// the slides anew, so it stays on the slide it showed even when the edit moved it.
    func followPresenter() {
        guard let session = presenter, !session.hasEnded,
              let page = allPages.first(where: { $0.sessionId == session.sessionId && $0.ref == session.ref }),
              page.modifiedAt != session.modifiedAt else { return }
        session.pageWritten(modifiedAt: page.modifiedAt)
        guard let client else { return }
        Task { [weak session] in
            guard let slides = try? await client.designDeckNotes(sessionId: page.sessionId, ref: page.ref) else { return }
            session?.refresh(slides: slides)
        }
    }
}
