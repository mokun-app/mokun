// Chat/ComposerCommandPage.swift
// What a composer command opens instead of leading a message (runtime `ComposerCommandPage`).

import Foundation

enum ComposerCommandPage: Equatable {
    case pane(CustomizePane)
    case agents, findChat, newChat, model, context

    init?(wire: String) {
        switch wire {
        case "hooks": self = .pane(.hooks)
        case "mcp": self = .pane(.mcp)
        case "skills": self = .pane(.skills)
        case "security": self = .pane(.security)
        case "memory": self = .pane(.memory)
        case "agents": self = .agents
        case "find-chat": self = .findChat
        case "new-chat": self = .newChat
        case "model": self = .model
        case "context": self = .context
        default: return nil
        }
    }
}

/// Each new number opens that panel of the composer.
struct ComposerPanelRequests: Equatable {
    var model = 0
    var context = 0
}

extension MokunAppState {
    func open(_ page: ComposerCommandPage) {
        switch page {
        case .pane(let pane): presentCustomize(pane)
        case .agents: presentAgents()
        case .findChat: NotificationCenter.default.post(name: .mokunSearchEverything, object: GlobalSearchScope.all)
        case .newChat: NewChatCommand.send()
        case .model: composerPanels.model += 1
        case .context: composerPanels.context += 1
        }
    }
}
