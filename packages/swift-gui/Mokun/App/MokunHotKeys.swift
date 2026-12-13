import AppKit
import Foundation
import SwiftUI

/// User-customizable app hotkeys (system edit shortcuts stay fixed).
enum MokunHotKeyID: String, CaseIterable, Identifiable {
    case settings
    case newChat
    case newIncognitoChat
    case openFolder
    case searchEverything
    case focusComposer
    case findInChats
    case findInThread
    case stopGeneration
    case toggleTerminal
    case toggleSidebar
    case toggleInspector
    case goToChat
    case showCode
    case showChat
    case showDesign
    case quickOpen
    case increaseTextSize
    case decreaseTextSize
    case resetTextSize

    var id: String { rawValue }

    var title: String {
        switch self {
        case .settings: return String(localized: "Settings")
        case .newChat: return String(localized: "New chat")
        case .newIncognitoChat: return String(localized: "New incognito chat")
        case .openFolder: return String(localized: "Open folder")
        case .searchEverything: return String(localized: "Search")
        case .focusComposer: return String(localized: "Focus composer")
        case .findInChats: return String(localized: "Find in chats")
        case .findInThread: return String(localized: "Find in thread")
        case .stopGeneration: return String(localized: "Stop generation")
        case .toggleTerminal: return String(localized: "Toggle terminal")
        case .toggleSidebar: return String(localized: "Toggle sidebar")
        case .toggleInspector: return String(localized: "Toggle inspector")
        case .goToChat: return String(localized: "Go to chat")
        case .showCode: return String(localized: "Show Code")
        case .showChat: return String(localized: "Show Chat")
        case .showDesign: return String(localized: "Show Design")
        case .quickOpen: return String(localized: "Go to file")
        case .increaseTextSize: return String(localized: "Increase text size")
        case .decreaseTextSize: return String(localized: "Decrease text size")
        case .resetTextSize: return String(localized: "Default text size")
        }
    }

    var defaultsKey: String { MokunDefaultsKey.hotkey(rawValue) }

    /// Stored as "key|modifiers" where modifiers is a comma list: cmd,shift,opt,ctrl
    var defaultSpec: String {
        switch self {
        case .settings: return ",|cmd"
        case .newChat: return "n|cmd"
        case .newIncognitoChat: return "n|cmd,shift"
        case .openFolder: return "o|cmd"
        case .searchEverything: return "k|cmd"
        case .focusComposer: return "l|cmd"
        case .findInChats: return "f|cmd,shift"
        case .findInThread: return "f|cmd"
        case .stopGeneration: return ".|cmd"
        case .toggleTerminal: return "`|cmd"
        case .toggleSidebar: return "s|cmd,ctrl"
        case .toggleInspector: return "i|cmd,opt"
        case .goToChat: return "1|cmd,shift"
        case .showCode: return "1|cmd"
        case .showChat: return "2|cmd"
        case .showDesign: return "3|cmd"
        case .quickOpen: return "p|cmd"
        case .increaseTextSize: return "+|cmd"
        case .decreaseTextSize: return "-|cmd"
        case .resetTextSize: return "0|cmd"
        }
    }
}

enum MokunHotKeyConflict: Equatable {
    case none
    case reserved(String)
    case duplicate(MokunHotKeyID)

    var message: String? {
        switch self {
        case .none: return nil
        case .reserved(let label):
            return String(localized: "Conflicts with reserved shortcut \(label).")
        case .duplicate(let other):
            return String(localized: "Already used by \(other.title).")
        }
    }
}

enum MokunHotKeys {
    /// Fixed shortcuts (`MokunFixedShortcut`) we never allow rebinding onto.
    static let reservedSpecs: [(spec: String, label: String)] = MokunFixedShortcut.allCases.map { ($0.spec, $0.label) }

    static func normalizeSpec(_ spec: String) -> String {
        let parts = spec.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 2 else { return spec.lowercased() }
        let key = parts[0].lowercased()
        let mods = parts[1]
            .split(separator: ",")
            .map { String($0).trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
            .filter { !$0.isEmpty }
            .sorted()
        return "\(key)|\(mods.joined(separator: ","))"
    }

    static func spec(for id: MokunHotKeyID) -> String {
        let stored = UserDefaults.standard.string(forKey: id.defaultsKey)?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let stored, !stored.isEmpty, stored.contains("|") {
            return normalizeSpec(stored)
        }
        return normalizeSpec(id.defaultSpec)
    }

    static func setSpec(_ spec: String, for id: MokunHotKeyID) {
        UserDefaults.standard.set(normalizeSpec(spec), forKey: id.defaultsKey)
    }

    static func resetAll() {
        for id in MokunHotKeyID.allCases {
            UserDefaults.standard.removeObject(forKey: id.defaultsKey)
        }
    }

    static func displayLabel(for id: MokunHotKeyID) -> String {
        displayLabel(spec: spec(for: id))
    }

    static func displayLabel(spec: String) -> String {
        let normalized = normalizeSpec(spec)
        let parts = normalized.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 2 else { return spec }
        let key = parts[0]
        let mods = Set(parts[1].split(separator: ",").map { String($0) })
        var out = ""
        if mods.contains("ctrl") { out += "⌃" }
        if mods.contains("opt") { out += "⌥" }
        if mods.contains("shift") { out += "⇧" }
        if mods.contains("cmd") { out += "⌘" }
        out += keyDisplay(key)
        return out
    }

    static func keyboardShortcut(for id: MokunHotKeyID) -> KeyboardShortcut? {
        keyboardShortcut(spec: spec(for: id))
    }

    static func keyboardShortcut(spec: String) -> KeyboardShortcut? {
        let normalized = normalizeSpec(spec)
        let parts = normalized.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 2 else { return nil }
        let key = parts[0]
        guard let equiv = keyEquivalent(for: key) else { return nil }
        let mods = Set(parts[1].split(separator: ",").map { String($0) })
        var modifiers: EventModifiers = []
        if mods.contains("cmd") { modifiers.insert(.command) }
        if mods.contains("shift") { modifiers.insert(.shift) }
        if mods.contains("opt") { modifiers.insert(.option) }
        if mods.contains("ctrl") { modifiers.insert(.control) }
        return KeyboardShortcut(equiv, modifiers: modifiers)
    }

    static func conflict(for candidate: String, excluding: MokunHotKeyID? = nil) -> MokunHotKeyConflict {
        let normalized = normalizeSpec(candidate)
        guard keyboardShortcut(spec: normalized) != nil else { return .none }

        for reserved in reservedSpecs {
            if normalizeSpec(reserved.spec) == normalized {
                return .reserved(reserved.label)
            }
        }
        for id in MokunHotKeyID.allCases {
            if id == excluding { continue }
            if spec(for: id) == normalized {
                return .duplicate(id)
            }
        }
        return .none
    }

    /// Build a storage spec from an NSEvent key-down.
    static func spec(from event: NSEvent) -> String? {
        guard event.type == .keyDown else { return nil }
        // Ignore pure modifier presses
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if event.keyCode == 56 || event.keyCode == 60 || // shift
            event.keyCode == 59 || event.keyCode == 62 || // control
            event.keyCode == 58 || event.keyCode == 61 || // option
            event.keyCode == 55 || event.keyCode == 54 { // command
            return nil
        }

        var mods: [String] = []
        if flags.contains(.control) { mods.append("ctrl") }
        if flags.contains(.option) { mods.append("opt") }
        if flags.contains(.shift) { mods.append("shift") }
        if flags.contains(.command) { mods.append("cmd") }

        guard let key = keyString(from: event) else { return nil }
        // Require at least Command for app shortcuts (avoids hijacking typing)
        if mods.isEmpty { mods = ["cmd"] }
        if !mods.contains("cmd") && !mods.contains("ctrl") {
            mods.insert("cmd", at: 0)
        }
        return normalizeSpec("\(key)|\(mods.joined(separator: ","))")
    }

    /// Parse a user-typed label like "⌘⇧N" or "cmd+shift+n" into a storage spec.
    static func parseUserInput(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        if trimmed.contains("|") {
            let normalized = normalizeSpec(trimmed)
            return keyboardShortcut(spec: normalized) != nil ? normalized : nil
        }

        var mods: [String] = []
        var working = trimmed

        for (token, mod) in [("⌘", "cmd"), ("⇧", "shift"), ("⌥", "opt"), ("⌃", "ctrl")] {
            if working.contains(token) {
                if !mods.contains(mod) { mods.append(mod) }
                working = working.replacingOccurrences(of: token, with: "")
            }
        }

        var lower = working.lowercased()
            .replacingOccurrences(of: "command", with: "cmd")
            .replacingOccurrences(of: "option", with: "opt")
            .replacingOccurrences(of: "alternate", with: "opt")
            .replacingOccurrences(of: "control", with: "ctrl")

        for (token, mod) in [
            ("cmd+", "cmd"), ("shift+", "shift"), ("opt+", "opt"), ("ctrl+", "ctrl"),
            ("cmd-", "cmd"), ("shift-", "shift"), ("opt-", "opt"), ("ctrl-", "ctrl"),
            ("cmd", "cmd"), ("shift", "shift"), ("opt", "opt"), ("ctrl", "ctrl")
        ] {
            if lower.contains(token) {
                if !mods.contains(mod) { mods.append(mod) }
                lower = lower.replacingOccurrences(of: token, with: "")
            }
        }

        lower = lower
            .replacingOccurrences(of: "+", with: "")
            .replacingOccurrences(of: "-", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let key: String
        if let mapped = keyAlias[lower] {
            key = mapped
        } else if lower.count == 1 {
            key = lower
        } else {
            return nil
        }

        if mods.isEmpty { mods = ["cmd"] }
        let spec = normalizeSpec("\(key)|\(mods.joined(separator: ","))")
        return keyboardShortcut(spec: spec) != nil ? spec : nil
    }

    private static let keyAlias: [String: String] = [
        "comma": ",",
        ",": ",",
        "period": ".",
        ".": ".",
        "grave": "`",
        "`": "`",
        "space": " ",
        "tab": "tab",
        "esc": "escape",
        "escape": "escape",
        "return": "return",
        "enter": "return"
    ]

    private static func keyDisplay(_ key: String) -> String {
        switch key {
        case ",": return ","
        case ".": return "."
        case "`": return "`"
        case " ": return "Space"
        case "tab": return "⇥"
        case "escape": return "⎋"
        case "return": return "↩"
        case "delete": return "⌫"
        default: return key.uppercased()
        }
    }

    private static func keyEquivalent(for key: String) -> KeyEquivalent? {
        switch key {
        case "tab": return .tab
        case "escape": return .escape
        case "return": return .return
        case " ": return .space
        default:
            guard let first = key.first else { return nil }
            return KeyEquivalent(first)
        }
    }

    private static func keyString(from event: NSEvent) -> String? {
        switch event.keyCode {
        case 36, 76: return "return"
        case 48: return "tab"
        case 53: return "escape"
        case 49: return " "
        case 43: return ","
        case 47: return "."
        case 50: return "`"
        default:
            break
        }
        guard let chars = event.charactersIgnoringModifiers, let first = chars.lowercased().first else {
            return nil
        }
        // Digits / letters
        if first.isLetter || first.isNumber || ",.`-=+[]\\';'/".contains(first) {
            return String(first)
        }
        return nil
    }
}

// MARK: - Recorder control

struct HotKeyRecorderButton: View {
    let id: MokunHotKeyID
    var onCommitted: ((String) -> Void)?
    var onConflict: ((String?) -> Void)?

    @State private var isRecording = false
    @State private var monitor: Any?

    var body: some View {
        Button {
            if isRecording {
                stopRecording()
            } else {
                startRecording()
            }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: isRecording ? "record.circle" : "keyboard")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(isRecording ? MokunTheme.danger : MokunTheme.accent)
                    .accessibilityHidden(true)
                Text(isRecording ? "Listening… (Esc to cancel)" : MokunHotKeys.displayLabel(for: id))
                    .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(isRecording ? MokunTheme.danger : MokunTheme.ink)
                    .lineLimit(1)
                    .frame(minWidth: 88, alignment: .leading)
            }
            .padding(.horizontal, 10)
            .frame(height: 32)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .fill(isRecording ? MokunTheme.danger.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                            .stroke(
                                isRecording ? MokunTheme.danger.opacity(MokunOpacity.faint) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid),
                                lineWidth: 1
                            )
                    )
            )
        }
        .buttonStyle(.plain)
        .help(isRecording ? "Press a shortcut now. Esc cancels." : "Click to record a new shortcut")
        .onDisappear { stopRecording() }
    }

    private func startRecording() {
        stopRecording()
        isRecording = true
        onConflict?(nil)
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            // Esc cancels
            if event.keyCode == 53 {
                DispatchQueue.main.async { stopRecording() }
                return nil
            }
            guard let spec = MokunHotKeys.spec(from: event) else { return nil }
            let conflict = MokunHotKeys.conflict(for: spec, excluding: id)
            DispatchQueue.main.async {
                if let message = conflict.message {
                    onConflict?(message)
                } else {
                    MokunHotKeys.setSpec(spec, for: id)
                    onConflict?(nil)
                    onCommitted?(spec)
                    stopRecording()
                }
            }
            // Swallow the event while recording
            return nil
        }
    }

    private func stopRecording() {
        if let monitor {
            NSEvent.removeMonitor(monitor)
            self.monitor = nil
        }
        isRecording = false
    }
}
