// Chat/ChatInputToolModes.swift
// Thinking-mode, MCP, and skill toggle helpers
// extracted from ChatInputView.swift.

import MokunGUIKit
import SwiftUI

extension ChatInputView {
    func loadThinkingMode() {
        Task {
            // Refreshing the shared cache also refills the model picker, which reads it.
            guard let settings = try? await apiService.refreshSettingsCache() else { return }
            await MainActor.run {
                let raw = settings.chatThinkingMode.trimmingCharacters(in: .whitespacesAndNewlines)
                viewModel.chatThinkingMode = raw.isEmpty ? "auto" : raw
                appState.chatStreamRevealMode = settings.chatStreamRevealMode == "instant" ? "instant" : "smooth"
            }
        }
    }

    /// Adopt the live session's composer MCP pins (runtime-owned, not AppSettings).
    func applySessionPinsFromRuntime() {
        // A switching chat is painted from the previous chat's state: its pins are not this chat's.
        guard !viewModel.isSavingChatMcpServers, apiService.pendingSwitchSessionId == nil else { return }
        viewModel.chatMcpServers = Set(apiService.currentState?.sessionChatMcpServers ?? [])
        viewModel.rememberComposerMcpPins(for: apiService.displayedSessionId)
    }

    func loadChatMcpServers() {
        mcpRefreshSlot.start { isCurrent in
            await refreshComposerMcpServers(isCurrent: isCurrent)
        }
    }

    func refreshComposerMcpServers(isCurrent: @MainActor () -> Bool = { true }) async {
        let configured = await apiService.loadMcpServersCached()
        guard isCurrent() else { return }
        // Read the live state after the await: a toggle made while loading must not be overwritten.
        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: apiService.currentState?.toolDiagnostics,
            pinnedChatServers: viewModel.chatMcpServers,
            surfaceMode: appState.surfaceMode
        )
        let allowed = Set(entries.map(\.serverId))
        viewModel.composerMcpServers = entries
        // An empty catalog is a load blip, not "user unpinned everything".
        // Settings-disabled servers stay out of `allowed` and still drop.
        if !allowed.isEmpty {
            viewModel.chatMcpServers = viewModel.chatMcpServers.intersection(allowed)
        }
        viewModel.rememberComposerMcpPins(for: apiService.displayedSessionId)
    }

    func toggleMcpServer(_ serverId: String) {
        let trimmed = serverId.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return }
        let allowed = Set(viewModel.composerMcpServers.map(\.serverId))
        let previous = viewModel.chatMcpServers
        var next = previous
        if next.contains(trimmed) {
            next.remove(trimmed)
        } else {
            guard allowed.contains(trimmed) else { return }
            next.insert(trimmed)
        }
        viewModel.chatMcpServers = next
        viewModel.rememberComposerMcpPins(for: apiService.displayedSessionId)
        composerSavesInFlight += 1
        viewModel.isSavingChatMcpServers = true
        composerSaveQueue.enqueue {
            do {
                try await apiService.patchSessionPins(chatMcpServers: Array(next).sorted())
            } catch {
                if viewModel.chatMcpServers == next {
                    viewModel.chatMcpServers = previous
                    viewModel.rememberComposerMcpPins(for: apiService.displayedSessionId)
                }
                viewModel.attachError = String(localized: "Could not save connector pins — \(error.localizedDescription)")
            }
            composerSavesInFlight -= 1
            viewModel.isSavingChatMcpServers = composerSavesInFlight > 0
            if composerSavesInFlight == 0 { loadChatMcpServers() }
        }
    }

    func loadComposerSkills() {
        Task {
            let skills = await apiService.loadSkillsCached()
            await MainActor.run {
                viewModel.composerSkills = skills.sorted {
                    $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending
                }
            }
        }
    }

    /// Invokes a skill for the next message: its `/skill-name` row of the palette, through the one `acceptCommand`.
    func invokeComposerSkill(_ skillId: String) {
        guard let command = viewModel.availableComposerCommands.first(where: {
            $0.source == "skill" && $0.skillId == skillId
        }) else { return }
        acceptCommand(command)
    }

    /// What the chip shows: the picked level while it saves, then the runtime's resolved level; an older runtime without it falls back to
    /// the chat's own level (an agent run's), else the app setting, mapped onto the model's levels.
    var effectiveThinkingMode: String {
        if composerStart != nil {
            return Self.clampedThinkingMode(viewModel.draftThinking ?? viewModel.chatThinkingMode, to: thinkingCapabilities)
        }
        let state = apiService.chromeState
        if viewModel.isSavingThinkingMode, !viewModel.chatThinkingMode.isEmpty { return viewModel.chatThinkingMode }
        if let effective = state?.chatThinkingEffective, !effective.isEmpty { return effective }
        let stored = state?.chatThinkingMode ?? viewModel.chatThinkingMode
        guard let caps = state?.chatThinkingCapabilities else { return stored }
        return Self.clampedThinkingMode(stored, to: caps)
    }

    /// One mapping of a stored level onto the model's levels, so a start page and a chat name it alike.
    static func clampedThinkingMode(_ stored: String, to caps: ChatThinkingCapabilities) -> String {
        let catalog = ThinkingLevelCatalog(
            controllable: caps.controllable, levelIds: caps.levels.map(\.id), defaultLevelId: caps.defaultLevelId)
        return ThinkingLevelClamp.clamp(stored, to: catalog)
    }

    /// What the model picker lists: the runtime's own list plus this chat's model.
    var modelPickerGroups: [ProviderModelGroup] {
        let settingsGroups = apiService.cachedSettings?.catalogGroups(
            catalog: apiService.cachedProviderCatalog, hiding: apiService.chromeState?.unavailableModels ?? []
        ) ?? []
        let active = composerStart != nil ? (viewModel.draftModel?.model ?? apiService.cachedSettings?.defaultModel ?? "")
            : (apiService.chromeState?.activeModel ?? "")
        return .pickerGroups(
            choices: apiService.chromeState?.modelChoices, settingsGroups: settingsGroups,
            activeProvider: pickProvider, activeModel: active)
    }

    func setCatalogModel(provider: String, model: String) {
        guard !provider.isEmpty, !model.isEmpty else { return }
        if composerStart != nil {
            viewModel.draftModel = ComposerStartModelChoice(provider: provider, model: model)
            viewModel.draftThinking = nil
            return
        }
        guard provider != pickProvider || model != apiService.currentState?.activeModel else {
            return
        }
        viewModel.isSavingCatalogModel = true
        Task {
            do {
                _ = try await apiService.setModel(model, provider: provider)
                _ = try? await apiService.refreshSettingsCache()
            } catch {
                await MainActor.run {
                    viewModel.attachError = String(localized: "Could not switch model — \(error.localizedDescription)")
                }
            }
            await MainActor.run {
                viewModel.isSavingCatalogModel = false
            }
        }
    }

    func setThinkingMode(_ mode: String) {
        let caps = composerStart != nil ? thinkingCapabilities : apiService.currentState?.chatThinkingCapabilities ?? .unknown
        guard caps.controllable else { return }
        guard thinkingModeAvailable(mode, caps: caps) else { return }
        guard mode != effectiveThinkingMode else { return }
        if composerStart != nil {
            viewModel.draftThinking = mode
            return
        }
        let previous = viewModel.chatThinkingMode
        viewModel.chatThinkingMode = mode
        viewModel.isSavingThinkingMode = true
        Task {
            do {
                _ = try await apiService.setChatThinkingMode(mode)
                _ = try? await apiService.refreshSettingsCache()
            } catch {
                await MainActor.run {
                    viewModel.chatThinkingMode = previous
                    viewModel.attachError = String(localized: "Could not save thinking mode — \(error.localizedDescription)")
                }
            }
            await MainActor.run {
                viewModel.isSavingThinkingMode = false
            }
        }
    }

    func thinkingModeAvailable(_ mode: String, caps: ChatThinkingCapabilities) -> Bool {
        caps.levels.contains(where: { $0.id == mode })
    }
}
