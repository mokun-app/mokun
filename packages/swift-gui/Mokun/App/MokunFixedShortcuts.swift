import SwiftUI

/// The app's shortcuts that cannot be rebound, in one place: views bind them
/// from here, and the hotkey-conflict check refuses to hand any of them to a
/// rebindable action. System-owned entries (`isSystem`) are only reserved.
enum MokunFixedShortcut: CaseIterable {
    case cut, copy, paste, selectAll, undo, redo
    case quit, closeWindow, hide, minimize, appSwitcher, spotlight
    case designFit, designBack, designSend
    case designModeEdit, designModeComment, designModeOperate
    case editorSave, editorGoToLine
    case editorNextTab, editorPreviousTab, editorNextTabBrackets, editorPreviousTabBrackets

    var spec: String {
        switch self {
        case .cut: return "x|cmd"
        case .copy: return "c|cmd"
        case .paste: return "v|cmd"
        case .selectAll: return "a|cmd"
        case .undo: return "z|cmd"
        case .redo: return "z|cmd,shift"
        case .quit: return "q|cmd"
        case .closeWindow: return "w|cmd"
        case .hide: return "h|cmd"
        case .minimize: return "m|cmd"
        case .appSwitcher: return "tab|cmd"
        case .spotlight: return " |cmd"
        case .designFit: return "9|cmd"
        case .designBack: return "[|cmd"
        case .designSend: return "return|cmd"
        case .designModeEdit: return "v|"
        case .designModeComment: return "c|"
        case .designModeOperate: return "b|"
        case .editorSave: return "s|cmd"
        case .editorGoToLine: return "g|ctrl"
        case .editorNextTab: return "tab|ctrl"
        case .editorPreviousTab: return "tab|ctrl,shift"
        case .editorNextTabBrackets: return "]|cmd,shift"
        case .editorPreviousTabBrackets: return "[|cmd,shift"
        }
    }

    /// The system or the standard Edit / App menus own these.
    var isSystem: Bool {
        switch self {
        case .cut, .copy, .paste, .selectAll, .undo, .redo, .quit, .closeWindow, .hide, .minimize,
             .appSwitcher, .spotlight:
            return true
        default:
            return false
        }
    }

    var keyboardShortcut: KeyboardShortcut {
        MokunHotKeys.keyboardShortcut(spec: spec) ?? KeyboardShortcut(.escape, modifiers: [])
    }

    var label: String { MokunHotKeys.displayLabel(spec: spec) }
}
