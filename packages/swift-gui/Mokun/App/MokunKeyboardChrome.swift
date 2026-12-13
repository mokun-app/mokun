import Foundation

/// Documented primary shortcuts (defaults from `MokunHotKeyID`).
/// Rebindable in Settings; system edit shortcuts stay reserved.
enum MokunKeyboardChrome {
    static let documentedDefaults: [(action: String, shortcut: String)] = [
        ("New chat", "⌘N"),
        ("Focus composer", "⌘L"),
        ("Find in thread", "⌘F"),
        ("Find in chats", "⌘⇧F"),
        ("Stop generation", "⌘."),
        ("Toggle terminal", "⌘`"),
        ("Toggle inspector", "⌘⌥I"),
        (MokunAction.paneFill.text(isOn: true), "Esc (while Canvas is full screen)"),
        ("Go to chat", "⌘⇧1"),
        ("Increase / Decrease Text Size", "⌘+ / ⌘−"),
        ("Default text size", "⌘0"),
        ("Settings", "⌘,"),
        ("Keyboard Shortcuts sheet", "Help → Keyboard shortcuts…")
    ]

    /// Manual VoiceOver checklist for fixture transcript.
    static let voiceOverChecklist: [String] = [
        "Session list: selected chat announced; generating chats expose Generating response",
        "Empty chat: empty-state title readable",
        "User bubble: Your message + text value",
        "Assistant bubble: Assistant message + truncated value",
        "Turn rail: expand/collapse hint on collapse control",
        "Composer: Message composer text area; Send / Stop labeled",
        "Files Changed Review: Open / Undo per file"
    ]
}
