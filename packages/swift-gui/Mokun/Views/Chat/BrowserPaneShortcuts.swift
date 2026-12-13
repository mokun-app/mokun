import AppKit

/// Commands of the pane's own chrome that a key chord can trigger while the
/// page has keyboard focus.
enum BrowserPaneShortcut: Equatable, Sendable {
    case focusAddress, reload, back, forward, find, zoomIn, zoomOut, zoomReset, toggleDevtools
    /// The documented way out of the page's keyboard trap (⇧Esc, Ctrl+F6).
    case leaveToChrome
}

/// Who gets a ⌘ chord while the page view is first responder.
enum BrowserPaneChordRoute: Equatable, Sendable {
    /// The page's own: clipboard and editing chords, and every chord nobody else claims.
    case page
    /// A pane command (⌘L, ⌘R, ⌘[, ⌘], ⌘F, ⌘+, ⌘-, ⌘0, ⌘⌥I).
    case pane(BrowserPaneShortcut)
    /// The app: its window commands, or a main-menu key equivalent.
    case app
}

enum BrowserPaneShortcuts {
    /// Window commands that always stay with the app.
    static let appReserved: Set<String> = ["w", "q", ",", "n", "t"]

    static func shortcut(charactersIgnoringModifiers: String?, modifiers: BrowserPaneKeyMapping.Modifiers) -> BrowserPaneShortcut? {
        if modifiers == [.command, .option] {
            return charactersIgnoringModifiers?.lowercased() == "i" ? .toggleDevtools : nil
        }
        guard modifiers.contains(.command), modifiers.isDisjoint(with: [.control, .option]) else { return nil }
        let shifted = modifiers.contains(.shift)
        switch charactersIgnoringModifiers?.lowercased() ?? "" {
        case "l" where !shifted: return .focusAddress
        case "r" where !shifted: return .reload
        case "[" where !shifted: return .back
        case "]" where !shifted: return .forward
        case "f" where !shifted: return .find
        case "=", "+": return .zoomIn
        case "-" where !shifted: return .zoomOut
        case "0" where !shifted: return .zoomReset
        default: return nil
        }
    }

    /// ⇧Esc and Ctrl+F6 (no ⌘); the key codes are Escape and F6.
    static func isLeaveChord(keyCode: UInt16, modifiers: BrowserPaneKeyMapping.Modifiers) -> Bool {
        (keyCode == 53 && modifiers == [.shift]) || (keyCode == 97 && modifiers == [.control])
    }

    /// Clipboard chords are handled before this; `menuOwns` says the main menu
    /// has an enabled item for the chord.
    static func route(
        charactersIgnoringModifiers: String?,
        modifiers: BrowserPaneKeyMapping.Modifiers,
        menuOwns: Bool
    ) -> BrowserPaneChordRoute {
        let key = charactersIgnoringModifiers?.lowercased() ?? ""
        let onlyCommand = modifiers.subtracting(.shift) == [.command]
        if onlyCommand, key == "a" || key == "z" { return .page }
        if appReserved.contains(key) { return .app }
        if let shortcut = shortcut(charactersIgnoringModifiers: key, modifiers: modifiers) { return .pane(shortcut) }
        return menuOwns ? .app : .page
    }

    /// Whether the app's main menu has an enabled key equivalent for this event.
    @MainActor
    static func mainMenuOwns(_ event: NSEvent) -> Bool {
        guard let menu = NSApp.mainMenu, let key = event.charactersIgnoringModifiers?.lowercased() else { return false }
        let flags = event.modifierFlags.intersection([.command, .shift, .option, .control])
        func search(_ menu: NSMenu) -> Bool {
            for item in menu.items where !item.isHidden {
                if let submenu = item.submenu, search(submenu) { return true }
                if item.isEnabled, !item.keyEquivalent.isEmpty, item.keyEquivalent.lowercased() == key,
                   item.keyEquivalentModifierMask.intersection([.command, .shift, .option, .control]) == flags {
                    return true
                }
            }
            return false
        }
        return search(menu)
    }
}

/// An input method's marked text, kept as the page sees it. Pure so the
/// protocol quirks (empty marked text cancels, commit while unmarked is plain
/// typing) are testable without a window.
struct BrowserPaneComposition: Equatable, Sendable {
    private(set) var marked = ""

    var isActive: Bool { !marked.isEmpty }

    mutating func setMarked(_ text: String, selection: NSRange) -> BrowserPaneUserInput? {
        if text.isEmpty { return end(with: "") }
        marked = text
        let start = selection.location == NSNotFound ? text.utf16.count : selection.location
        return .composition(text: text, selectionStart: start, selectionEnd: start + (selection.location == NSNotFound ? 0 : selection.length))
    }

    mutating func insert(_ text: String) -> BrowserPaneUserInput? {
        if isActive { return end(with: text) }
        return text.isEmpty ? nil : .text(text)
    }

    /// The input method commits what is marked as it stands.
    mutating func unmark() -> BrowserPaneUserInput? {
        isActive ? end(with: marked) : nil
    }

    mutating func cancel() -> BrowserPaneUserInput? {
        isActive ? end(with: "") : nil
    }

    private mutating func end(with text: String) -> BrowserPaneUserInput? {
        let wasActive = isActive
        marked = ""
        if !wasActive, text.isEmpty { return nil }
        return .compositionEnd(text)
    }
}
