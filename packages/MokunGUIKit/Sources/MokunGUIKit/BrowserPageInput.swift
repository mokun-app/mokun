import Foundation

/// One `browserPaneInput` event of a touch client (runtime `BrowserPaneUserInput`).
/// Coordinates are CSS px in the page viewport.
public enum BrowserPageInput: Equatable, Sendable {
    case click(x: Double, y: Double, button: String)
    case wheel(x: Double, y: Double, deltaX: Double, deltaY: Double)
    /// Playwright key name: "Enter", "Backspace" …
    case key(String)
    case text(String)

    public var payload: [String: any Sendable] {
        switch self {
        case .click(let x, let y, let button):
            return ["kind": "click", "x": x, "y": y, "button": button, "clickCount": 1]
        case .wheel(let x, let y, let deltaX, let deltaY):
            return ["kind": "wheel", "x": x, "y": y, "deltaX": deltaX, "deltaY": deltaY]
        case .key(let key):
            return ["kind": "key", "key": key]
        case .text(let text):
            return ["kind": "text", "text": text]
        }
    }
}

/// Pending input while one request is in flight. Order is kept; a burst
/// collapses: a pan's wheel steps add up (at the latest position) and typed
/// text joins trailing text. Clicks and keys are never merged or dropped.
public struct BrowserPageInputQueue: Sendable {
    public private(set) var pending: [BrowserPageInput] = []

    public init() {}

    public var isEmpty: Bool { pending.isEmpty }

    public mutating func enqueue(_ input: BrowserPageInput) {
        switch (pending.last, input) {
        case (.wheel(_, _, let dx, let dy), .wheel(let x, let y, let deltaX, let deltaY)):
            pending[pending.count - 1] = .wheel(x: x, y: y, deltaX: dx + deltaX, deltaY: dy + deltaY)
        case (.text(let typed), .text(let more)):
            pending[pending.count - 1] = .text(typed + more)
        default:
            pending.append(input)
        }
    }

    public mutating func next() -> BrowserPageInput? {
        pending.isEmpty ? nil : pending.removeFirst()
    }

    public mutating func removeAll() {
        pending.removeAll()
    }
}

public extension BrowserPageInput {
    /// The page inputs for an edit of the keyboard field from `old` to `new`:
    /// backspaces for what disappeared past the common prefix, then the new
    /// tail as text. Counted in characters, the unit one Backspace deletes.
    static func inputs(editing old: String, to new: String) -> [BrowserPageInput] {
        let prefix = zip(old, new).prefix { $0 == $1 }.count
        let removed = old.count - prefix
        let added = String(new.dropFirst(prefix))
        var inputs = [BrowserPageInput](repeating: .key("Backspace"), count: removed)
        if !added.isEmpty { inputs.append(.text(added)) }
        return inputs
    }
}
