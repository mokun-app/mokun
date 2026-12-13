import Foundation

/// Whether the frame loop should run at all: a pane nobody can see must not
/// keep the runtime's screencast alive.
enum BrowserPaneWatching {
    static func isWatching(occluded: Bool, miniaturized: Bool, appHidden: Bool) -> Bool {
        !occluded && !miniaturized && !appHidden
    }
}

/// Keyboard selection in the address bar's suggestion list; -1 = none.
enum BrowserSuggestionSelection {
    static func moved(_ index: Int, by step: Int, count: Int) -> Int {
        guard count > 0 else { return -1 }
        let next = index + step
        if next < -1 { return count - 1 }
        if next >= count { return -1 }
        return next
    }
}

extension BrowserPaneDownload {
    var isRunning: Bool { state == "running" }
    var isDone: Bool { state == "done" }
    var isFailed: Bool { state == "failed" }
}

/// Zoom steps of the pane (the runtime accepts 0.5–3).
enum BrowserPaneZoom {
    static let steps: [Double] = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]

    static func next(from current: Double, direction: Int) -> Double {
        if direction > 0 { return steps.first(where: { $0 > current + 0.001 }) ?? steps[steps.count - 1] }
        return steps.last(where: { $0 < current - 0.001 }) ?? steps[0]
    }

    static func label(_ zoom: Double) -> String { "\(Int((zoom * 100).rounded())) %" }
}
