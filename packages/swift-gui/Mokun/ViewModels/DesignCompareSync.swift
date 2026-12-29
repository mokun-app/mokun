// DesignCompareSync.swift
// Keeps the two pages of a comparison together: one scrolls the other by the
// share of its height, and a deck's slide moves both. It reads the page agent's
// reports and says what to send back. Mirrors Tauri `design-compare-sync.ts`.

enum DesignCompareSide: CaseIterable, Hashable, Sendable {
    case a, b

    var other: DesignCompareSide { self == .a ? .b : .a }
}

struct DesignCompareSync {
    enum Command: Equatable {
        case scroll(DesignCompareSide, share: Double)
        case slide(DesignCompareSide, index: Int)
    }

    /// One side's deck: nothing is known until its document reports.
    private struct Deck {
        var total: Int?
        var at = 0
        /// The slides asked for and not yet answered, oldest first.
        var sent: [Int] = []
    }

    private var decks: [DesignCompareSide: Deck] = [:]
    private var share = 0.0
    private var slide = 0

    /// A page is ready, also again after a reload. The share is sent even at the
    /// top: it switches the page to reporting every frame.
    mutating func ready(_ side: DesignCompareSide) -> [Command] {
        decks[side] = Deck()
        return [.scroll(side, share: share)]
    }

    mutating func scrolled(_ side: DesignCompareSide, share next: Double?) -> [Command] {
        guard let next else { return [] }
        share = next
        return [.scroll(side.other, share: share)]
    }

    mutating func deck(_ side: DesignCompareSide, index: Int, total: Int) -> [Command] {
        var mine = decks[side] ?? Deck()
        // The first report of a document says where it opened, not where the reader went.
        let opened = mine.total == nil
        mine.total = total
        mine.at = index
        decks[side] = mine
        if opened { return go(side, to: slide) }
        // The answer to a slide asked for; a page may skip the ones before it.
        if let answered = mine.sent.firstIndex(of: index) {
            decks[side]?.sent.removeFirst(answered + 1)
            return []
        }
        decks[side]?.sent = []
        slide = index
        return go(side.other, to: slide)
    }

    private mutating func go(_ side: DesignCompareSide, to slide: Int) -> [Command] {
        guard var deck = decks[side], let total = deck.total else { return [] }
        let index = min(slide, total - 1)
        guard index != (deck.sent.last ?? deck.at) else { return [] }
        deck.sent.append(index)
        decks[side] = deck
        return [.slide(side, index: index)]
    }
}
