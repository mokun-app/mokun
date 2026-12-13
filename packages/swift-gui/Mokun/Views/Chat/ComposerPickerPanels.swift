// Chat/ComposerPickerPanels.swift
// The skills and MCP pickers, shared by the "+" menu and the context-strip
// chips so both open the same panel. Only the "+" menu passes `onBack`.

import SwiftUI

enum ComposerPickerHelp {
    static func skills(_ skills: [SkillState]) -> String {
        if skills.isEmpty {
            return String(localized: "Skills: none installed. Open Browse to add one.")
        }
        return String(localized: "Pick a skill to use it in your next message.")
    }

    static func mcp(servers: [ChatComposerMcpEntry], pinned: Set<String>) -> String {
        if servers.isEmpty {
            return String(localized: "Connectors: none enabled in settings. Turn one on in the connector settings to use it here.")
        }
        if pinned.isEmpty {
            return String(localized: "Connectors: off in this chat. Enable one, or Mokun can turn one on from the settings pool.")
        }
        let names = pinned.sorted().map { ChatComposerMcpCatalog.displayName(for: $0) }
        return String(localized: "Connectors enabled: \(names.joined(separator: ", "))")
    }
}

struct ComposerSkillsPanel: View {
    let skills: [SkillState]
    let onInvoke: (String) -> Void
    let onManage: () -> Void
    var onBack: (() -> Void)? = nil

    var body: some View {
        ComposerPopoverScaffold(
            title: String(localized: "Pick a skill to use it in your next message. Mokun also loads one itself when it fits."),
            heading: onBack == nil ? nil : String(localized: "Skills"),
            onBack: onBack,
            footerTitle: String(localized: "Manage skills…"),
            onFooter: onManage
        ) {
            ComposerSkillsPopover(skills: skills, onInvoke: onInvoke)
        }
    }
}

struct ComposerMcpPanel: View {
    let servers: [ChatComposerMcpEntry]
    let pinned: Set<String>
    let onToggle: (String) -> Void
    let onManage: () -> Void
    var onBack: (() -> Void)? = nil

    var body: some View {
        ComposerPopoverScaffold(
            title: String(localized: "Connectors enabled in settings. Off in this chat until you turn one on — Mokun can also enable them when needed."),
            heading: onBack == nil ? nil : String(localized: "Connectors"),
            onBack: onBack,
            footerTitle: String(localized: "Manage connectors…"),
            onFooter: onManage
        ) {
            ComposerMcpPopover(servers: servers, pinned: pinned, onToggle: onToggle)
        }
    }
}
