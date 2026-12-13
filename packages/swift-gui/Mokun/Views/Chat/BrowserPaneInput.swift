import AppKit
import CoreGraphics

/// `browserPaneInput` event (runtime `BrowserPaneUserInput`). Coordinates are
/// CSS px in the page viewport — the size sent with `browserPaneResize`.
enum BrowserPaneUserInput: Equatable, Sendable {
    case click(x: Double, y: Double, button: String, clickCount: Int, modifiers: [String] = [])
    /// Press / release: moves in between drag (selection, sliders, drag and drop).
    case down(x: Double, y: Double, button: String, clickCount: Int, modifiers: [String] = [])
    case up(x: Double, y: Double, button: String, clickCount: Int, modifiers: [String] = [])
    case move(x: Double, y: Double)
    case wheel(x: Double, y: Double, deltaX: Double, deltaY: Double)
    /// Playwright key name: "Enter", "ArrowLeft", "Meta+a" …
    case key(String)
    case text(String)
    /// Input-method marked text in progress; replaces the previous one.
    case composition(text: String, selectionStart: Int, selectionEnd: Int)
    /// The composition ended with this text (empty = cancelled).
    case compositionEnd(String)
    /// The system clipboard's text; the page sees a paste.
    case paste(String)
    /// ⌘C / ⌘X: the runtime answers with the page's selection (`text`).
    case copy
    case cut

    var payload: [String: Any] {
        switch self {
        case .click(let x, let y, let button, let clickCount, let modifiers):
            return Self.pointer("click", x, y, button, clickCount, modifiers)
        case .down(let x, let y, let button, let clickCount, let modifiers):
            return Self.pointer("down", x, y, button, clickCount, modifiers)
        case .up(let x, let y, let button, let clickCount, let modifiers):
            return Self.pointer("up", x, y, button, clickCount, modifiers)
        case .composition(let text, let start, let end):
            return ["kind": "composition", "text": text, "selectionStart": start, "selectionEnd": end]
        case .compositionEnd(let text):
            return ["kind": "compositionEnd", "text": text]
        case .move(let x, let y):
            return ["kind": "move", "x": x, "y": y]
        case .wheel(let x, let y, let deltaX, let deltaY):
            return ["kind": "wheel", "x": x, "y": y, "deltaX": deltaX, "deltaY": deltaY]
        case .key(let key):
            return ["kind": "key", "key": key]
        case .text(let text):
            return ["kind": "text", "text": text]
        case .paste(let text):
            return ["kind": "paste", "text": text]
        case .copy:
            return ["kind": "copy"]
        case .cut:
            return ["kind": "cut"]
        }
    }

    private static func pointer(
        _ kind: String, _ x: Double, _ y: Double, _ button: String, _ clickCount: Int, _ modifiers: [String]
    ) -> [String: Any] {
        var payload: [String: Any] = ["kind": kind, "x": x, "y": y, "button": button, "clickCount": clickCount]
        if !modifiers.isEmpty { payload["modifiers"] = modifiers }
        return payload
    }

    /// Needs the page to be laid out at the size the pointer coordinates assume.
    var isPointerAction: Bool {
        switch self {
        case .click, .down, .wheel: return true
        default: return false
        }
    }

    /// The runtime's answer carries the page's selection for the clipboard.
    var answersWithSelection: Bool {
        switch self {
        case .copy, .cut: return true
        default: return false
        }
    }
}

/// The pane's clipboard shortcuts and the system pasteboard behind them. The
/// page runs in the runtime's headless browser, which has no pasteboard, so the
/// text travels through here in both directions.
enum BrowserPaneClipboard {
    enum Command: Equatable, Sendable { case copy, cut, paste }

    /// ⌘C / ⌘X / ⌘V (⇧ allowed for paste only: paste and match style). Anything
    /// with ⌃ or ⌥ stays a key for the page.
    static func command(charactersIgnoringModifiers: String?, modifiers: BrowserPaneKeyMapping.Modifiers) -> Command? {
        guard modifiers.contains(.command), modifiers.isDisjoint(with: [.control, .option]) else { return nil }
        let key = charactersIgnoringModifiers?.lowercased() ?? ""
        let shifted = modifiers.contains(.shift)
        switch key {
        case "v": return .paste
        case "c": return shifted ? nil : .copy
        case "x": return shifted ? nil : .cut
        default: return nil
        }
    }

    /// A paste of the pasteboard's text; nil when it holds none.
    static func pasteInput(text: String?) -> BrowserPaneUserInput? {
        guard let text, !text.isEmpty else { return nil }
        return .paste(text)
    }

    static func readText() -> String? {
        NSPasteboard.general.string(forType: .string)
    }

    static func write(_ text: String) {
        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()
        pasteboard.setString(text, forType: .string)
    }
}

/// Pending user input while one `browserPaneInput` request is in flight.
/// Order is kept; a burst collapses: a move replaces a trailing move, a wheel
/// adds into a trailing wheel (at the latest pointer position), typed text
/// joins trailing text. Clicks and keys are never merged or dropped.
struct BrowserPaneInputQueue: Sendable {
    private(set) var pending: [BrowserPaneUserInput] = []

    var isEmpty: Bool { pending.isEmpty }

    mutating func enqueue(_ input: BrowserPaneUserInput) {
        switch (pending.last, input) {
        case (.move, .move):
            pending[pending.count - 1] = input
        case (.wheel(_, _, let dx, let dy), .wheel(let x, let y, let deltaX, let deltaY)):
            pending[pending.count - 1] = .wheel(x: x, y: y, deltaX: dx + deltaX, deltaY: dy + deltaY)
        case (.text(let typed), .text(let more)):
            pending[pending.count - 1] = .text(typed + more)
        default:
            pending.append(input)
        }
    }

    mutating func next() -> BrowserPaneUserInput? {
        pending.isEmpty ? nil : pending.removeFirst()
    }

    mutating func removeAll() {
        pending.removeAll()
    }
}

/// Maps the pane's page area to the remote viewport.
enum BrowserPaneGeometry {
    /// Aspect-fit rect of a `imageSize` frame inside `container`, top aligned
    /// and horizontally centered (the page area's drawing rule).
    static func imageRect(container: CGSize, imageSize: CGSize) -> CGRect {
        guard container.width > 0, container.height > 0, imageSize.width > 0, imageSize.height > 0 else {
            return .zero
        }
        let scale = min(container.width / imageSize.width, container.height / imageSize.height)
        let size = CGSize(width: imageSize.width * scale, height: imageSize.height * scale)
        return CGRect(x: (container.width - size.width) / 2, y: 0, width: size.width, height: size.height)
    }

    /// A point in the page area (top-left origin) → viewport CSS px; nil
    /// outside the drawn frame.
    static func viewportPoint(
        local: CGPoint,
        imageRect: CGRect,
        viewport: CGSize
    ) -> CGPoint? {
        guard imageRect.width > 0, imageRect.height > 0, imageRect.contains(local) else { return nil }
        let x = (local.x - imageRect.minX) * (viewport.width / imageRect.width)
        let y = (local.y - imageRect.minY) * (viewport.height / imageRect.height)
        return CGPoint(x: x.rounded(), y: y.rounded())
    }

    /// A viewport CSS px box → the page area (inverse of `viewportPoint`).
    static func localRect(viewportRect: CGRect, imageRect: CGRect, viewport: CGSize) -> CGRect {
        guard viewport.width > 0, viewport.height > 0 else { return .zero }
        let sx = imageRect.width / viewport.width
        let sy = imageRect.height / viewport.height
        return CGRect(
            x: imageRect.minX + viewportRect.minX * sx,
            y: imageRect.minY + viewportRect.minY * sy,
            width: viewportRect.width * sx,
            height: viewportRect.height * sy
        )
    }

    /// A point clamped onto the drawn frame: a drag that leaves the view still
    /// ends at the nearest edge, so its release always arrives.
    static func clampedViewportPoint(local: CGPoint, imageRect: CGRect, viewport: CGSize) -> CGPoint? {
        guard imageRect.width > 0, imageRect.height > 0 else { return nil }
        let clamped = CGPoint(
            x: min(max(local.x, imageRect.minX), imageRect.maxX),
            y: min(max(local.y, imageRect.minY), imageRect.maxY)
        )
        return CGPoint(
            x: ((clamped.x - imageRect.minX) * (viewport.width / imageRect.width)).rounded(),
            y: ((clamped.y - imageRect.minY) * (viewport.height / imageRect.height)).rounded()
        )
    }

    /// Pointer input maps through the frame being drawn; while a resize is
    /// unanswered that frame has the old layout, so pointer input waits.
    static func acceptsPointer(requested: (width: Int, height: Int)?, frame: CGSize, emulating: Bool) -> Bool {
        guard let requested, !emulating else { return true }
        return requested.width == Int(frame.width.rounded()) && requested.height == Int(frame.height.rounded())
    }

    /// AppKit wheel deltas → CSS px with the web sign (scrolling down = +deltaY).
    /// Line-based wheels (non-precise) scroll ~40 points per line; `scale` is
    /// viewport px per drawn point, as for clicks.
    static func wheelDelta(
        scrollingDeltaX: CGFloat, scrollingDeltaY: CGFloat, precise: Bool, scale: CGFloat = 1
    ) -> CGSize {
        let factor: CGFloat = (precise ? 1 : 40) * scale
        return CGSize(width: -scrollingDeltaX * factor, height: -scrollingDeltaY * factor)
    }

    /// Device scale sent with the resize: the backing scale, capped at 2.
    static func deviceScaleFactor(backingScale: CGFloat) -> Double {
        Double(min(max(backingScale, 1), 2))
    }
}

/// Keyboard → `browserPaneInput`. Special keys use Playwright names; ⌘ / ⌃
/// combos become "Meta+a" / "Control+a"; other printable input is text.
enum BrowserPaneKeyMapping {
    struct Modifiers: OptionSet, Sendable {
        let rawValue: Int
        static let command = Modifiers(rawValue: 1)
        static let control = Modifiers(rawValue: 2)
        static let option = Modifiers(rawValue: 4)
        static let shift = Modifiers(rawValue: 8)

        init(rawValue: Int) { self.rawValue = rawValue }

        /// Playwright names of the held keys, for pointer events.
        var playwrightNames: [String] {
            var names: [String] = []
            if contains(.shift) { names.append("Shift") }
            if contains(.control) { names.append("Control") }
            if contains(.option) { names.append("Alt") }
            if contains(.command) { names.append("Meta") }
            return names
        }

        init(_ flags: NSEvent.ModifierFlags) {
            var value: Modifiers = []
            if flags.contains(.command) { value.insert(.command) }
            if flags.contains(.control) { value.insert(.control) }
            if flags.contains(.option) { value.insert(.option) }
            if flags.contains(.shift) { value.insert(.shift) }
            self = value
        }
    }

    /// macOS virtual key codes of the keys with a Playwright name.
    static let specialKeys: [UInt16: String] = [
        36: "Enter", 76: "Enter", 51: "Backspace", 48: "Tab", 53: "Escape",
        123: "ArrowLeft", 124: "ArrowRight", 125: "ArrowDown", 126: "ArrowUp",
        117: "Delete", 115: "Home", 119: "End", 116: "PageUp", 121: "PageDown"
    ]

    static func input(
        keyCode: UInt16,
        characters: String?,
        charactersIgnoringModifiers: String?,
        modifiers: Modifiers
    ) -> BrowserPaneUserInput? {
        let special = specialKeys[keyCode]
        let isCombo = modifiers.contains(.command) || modifiers.contains(.control)
        if special != nil || isCombo {
            var parts: [String] = []
            if modifiers.contains(.control) { parts.append("Control") }
            if modifiers.contains(.option) { parts.append("Alt") }
            if modifiers.contains(.command) { parts.append("Meta") }
            if modifiers.contains(.shift) { parts.append("Shift") }
            if let special { return .key((parts + [special]).joined(separator: "+")) }
            guard let base = charactersIgnoringModifiers?.lowercased(), !base.isEmpty else { return nil }
            return .key((parts + [base]).joined(separator: "+"))
        }
        guard let characters, !characters.isEmpty,
              characters.unicodeScalars.allSatisfy({ !CharacterSet.controlCharacters.contains($0) && $0.value < 0xF700 })
        else { return nil }
        return .text(characters)
    }
}
