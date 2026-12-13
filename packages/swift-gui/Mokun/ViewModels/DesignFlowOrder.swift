// DesignFlowOrder.swift
// The order a presentation takes the design's pages in, from the board: it
// starts at the page it was started on and follows each page's outgoing arrow;
// where the arrows end it goes on at the next tile in reading order and
// follows that tile's arrows in turn. Pages the board does not hold come last,
// in the order the design lists them. The Tauri client walks the same way
// (`domain/design-flow-order.ts`).

import Foundation

/// What `getDesignBoard` says of the board: the page ids (`<chatId>/<ref>`) of its tiles in reading order and the
/// arrows between them.
struct DesignBoardFlows: Equatable {
    var tiles: [String] = []
    var arrows: [Arrow] = []

    struct Arrow: Equatable {
        let from: String
        let to: String
    }

    static func decode(_ raw: Any?) -> DesignBoardFlows {
        guard let record = raw as? [String: Any] else { return DesignBoardFlows() }
        let arrows = (record["arrows"] as? [[String: Any]] ?? []).compactMap { arrow -> Arrow? in
            guard let from = arrow["from"] as? String, let to = arrow["to"] as? String else { return nil }
            return Arrow(from: from, to: to)
        }
        return DesignBoardFlows(tiles: record["tiles"] as? [String] ?? [], arrows: arrows)
    }
}

enum DesignFlowOrder {
    /// The pages of `pages` in presentation order, starting at `start`.
    static func sequence(flows: DesignBoardFlows, start: String?, pages: [String]) -> [String] {
        let allowed = Set(pages)
        var sequence: [String] = []
        var visited = Set<String>()
        func follow(_ seed: String?) {
            var page = seed
            while let current = page, allowed.contains(current), !visited.contains(current) {
                visited.insert(current)
                sequence.append(current)
                page = flows.arrows.first { $0.from == current && allowed.contains($0.to) && !visited.contains($0.to) }?.to
            }
        }
        for seed in [start] + flows.tiles.map(Optional.some) + pages.map(Optional.some) { follow(seed) }
        return sequence
    }
}
