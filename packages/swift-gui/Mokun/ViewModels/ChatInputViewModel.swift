import MokunGUIKit
import Foundation
import Observation

@MainActor
@Observable
final class ChatInputViewModel {
    var inputText = ""
    var attachError: String?
    var chatThinkingMode = "auto"
    var isSavingThinkingMode = false
    var chatMcpServers: Set<String> = []
    var isSavingChatMcpServers = false
    /// Composer MCP pins keyed by conversation. First live sessionId is the
    /// same chat getting an identity — keep pins. Switching chats restores.
    private var composerMcpPinsBySession: [String: Set<String>] = [:]
    private var draftsBySession: [String: String] = [:]
    private var attachmentsBySession: [String: [PendingAttachment]] = [:]
    /// Configured MCP servers for the composer picker (merged with live status).
    var composerMcpServers: [ChatComposerMcpEntry] = []
    /// Installed skills for the composer picker.
    var composerSkills: [SkillState] = []
    var isSavingCatalogModel = false
    var showAutocomplete = false
    var autocompleteQuery = ""
    var autocompleteSuggestions: [FileSuggestion] = []
    var autocompleteSelection = 0
    var hashUtf16Offset: Int?
    var allWorkspaceFiles: [FileSuggestion] = []
    var showCommandPalette = false
    var commandQuery = ""
    var commandSelection = 0
    var commandSuggestions: [ComposerSlashCommand] = []
    /// A start page's picks (`ComposerStartTarget`): held here, applied to the chat when it is created.
    var draftModel: ComposerStartModelChoice?
    var draftThinking: String?
    var availableComposerCommands: [ComposerSlashCommand] = ComposerSlashCommand.forSurface(.code)
    /// Agents a leading `@handle` can call, and the popup that completes the handle.
    var mentionableAgents: [AgentMentionOption] = []
    private var composerRefreshSequence = 0
    var showAgentPalette = false
    var agentSuggestions: [AgentMentionOption] = []
    var agentSelection = 0

    func placeholder(for mode: MokunSurfaceMode) -> String {
        switch mode {
        case .code:
            return String(localized: "Ask Mokun to inspect, edit, or explain this project")
        case .chat:
            return String(localized: "Ask anything")
        }
    }

    /// A playful placeholder for the surface, themed by what the last submit was
    /// about (runtime `submitTopic`) — never by the user's words.
    func whimsicalPlaceholder(for mode: MokunSurfaceMode, submitTopic: SubmitTopic? = nil) -> String {
        let surface: ComposerPlaceholders.Surface = mode == .code ? .code : .chat
        let topic: ComposerPlaceholders.Topic?
        switch submitTopic {
        case .research: topic = .research
        case .bug: topic = .bug
        case .data, .plan, .explain, nil: topic = nil
        }
        return ComposerPlaceholders.pool(surface: surface, topic: topic).randomElement() ?? placeholder(for: mode)
    }

    var activeComposerCommand: ComposerSlashCommand? {
        ComposerSlashCommand.leadingCommand(in: inputText, commands: availableComposerCommands)
    }

    func setAvailableComposerCommands(_ commands: [ComposerSlashCommand], surfaceMode: MokunSurfaceMode) {
        // Runtime list is the source of truth (already surface-filtered). Offline
        // stubs are display-only and never re-merged on top of a live response.
        let next = commands.isEmpty
            ? ComposerSlashCommand.forSurface(surfaceMode)
            : commands.filter { $0.isAvailable(on: surfaceMode) || $0.source == "skill" }
        availableComposerCommands = ComposerSlashCommand.filtered(next, by: "")
        if showCommandPalette {
            updateCommandPalette(for: inputText)
        }
    }

    func applySurfaceMode(_ mode: MokunSurfaceMode) {
        availableComposerCommands = ComposerSlashCommand.filtered(
            availableComposerCommands.filter { $0.isAvailable(on: mode) || $0.source == "skill" },
            by: ""
        )
        if availableComposerCommands.isEmpty {
            availableComposerCommands = ComposerSlashCommand.filtered(
                ComposerSlashCommand.forSurface(mode),
                by: ""
            )
        }
        if showCommandPalette {
            updateCommandPalette(for: inputText)
        }
    }

    func handleTextChange(_ text: String) {
        updateCommandPalette(for: text)
        guard showAutocomplete, let utf16Offset = hashUtf16Offset else { return }
        guard let hashIdx = utf16Index(at: utf16Offset, in: text), text[hashIdx] == "#" || text[hashIdx] == "@" else {
            dismissAutocomplete()
            return
        }
        let afterIdx = text.index(after: hashIdx)
        let remaining = String(text[afterIdx...])
        if remaining.contains(" ") || remaining.contains("\n") {
            dismissAutocomplete()
            return
        }
        autocompleteQuery = remaining
        updateSuggestions()
    }

    /// A refresh that began before a newer one must not overwrite it; `finishComposerRefresh` checks the token.
    func beginComposerRefresh() -> Int {
        composerRefreshSequence += 1
        return composerRefreshSequence
    }

    /// Applies a refresh's answers. A failed read (nil) keeps what is shown: an empty agent list would send `@name` to the model as plain text.
    func finishComposerRefresh(_ token: Int, commands: [ComposerSlashCommand]?, agents: [AgentSummary]?, surfaceMode: MokunSurfaceMode) {
        guard token == composerRefreshSequence else { return }
        if let commands { setAvailableComposerCommands(commands, surfaceMode: surfaceMode) }
        if let agents { setMentionableAgents(agents) }
    }

    func setMentionableAgents(_ agents: [AgentSummary]) {
        mentionableAgents = agents.map(AgentMentionOption.init)
        updateAgentPalette(for: inputText)
    }

    /// The `@` popup follows a draft that still is `@handle` without a space.
    func updateAgentPalette(for text: String) {
        guard let query = AgentMention.query(in: text), !mentionableAgents.isEmpty else {
            dismissAgentPalette()
            return
        }
        agentSuggestions = AgentMention.suggestions(for: query, from: mentionableAgents)
        agentSelection = min(agentSelection, max(0, agentSuggestions.count - 1))
        showAgentPalette = !agentSuggestions.isEmpty
    }

    func acceptAgent(_ option: AgentMentionOption) {
        inputText = AgentMention.completion(for: option)
        dismissAgentPalette()
    }

    func dismissAgentPalette() {
        showAgentPalette = false
        agentSuggestions = []
        agentSelection = 0
    }

    /// The draft as a call to a known agent (`@handle rest`), nil for ordinary text.
    var agentCall: AgentMention.Call? {
        AgentMention.parse(inputText, known: mentionableAgents)
    }

    /// What the composer shows while the call runs.
    func starting(_ call: AgentMention.Call) -> AgentStarting {
        AgentStarting(name: call.name, title: mentionableAgents.first { $0.name == call.name }?.title ?? call.name)
    }

    /// Starts the called agent's run chat with the rest of the message as extra input, the composer's
    /// attachments as its first message's files, and this chat as the origin of the "started" notice.
    func startMention(
        _ call: AgentMention.Call,
        projectId: String?,
        attachments: [String],
        fromSessionId: String?,
        api: AgentsAPI,
        chatRuntime: (() -> AgentLinkAPI?)? = nil
    ) async throws -> String {
        try await AgentStartRouting.start(
            AgentRunRequest(
                name: call.name,
                projectId: projectId,
                extraText: call.extraText,
                attachments: attachments,
                fromSessionId: fromSessionId
            ),
            on: api,
            chatRuntime: chatRuntime
        )
    }

    func updateCommandPalette(for text: String) {
        updateAgentPalette(for: text)
        guard shouldShowCommandPalette(for: text) else {
            dismissCommandPalette()
            return
        }
        commandQuery = String(text.dropFirst()).trimmingCharacters(in: .whitespacesAndNewlines)
        commandSuggestions = ComposerSlashCommand.filtered(availableComposerCommands, by: commandQuery)
        if commandSelection >= commandSuggestions.count {
            commandSelection = max(0, commandSuggestions.count - 1)
        }
        showCommandPalette = !commandSuggestions.isEmpty
    }

    func shouldShowCommandPalette(for text: String) -> Bool {
        guard text.hasPrefix("/") else { return false }
        let body = String(text.dropFirst())
        return !body.contains(" ") && !body.contains("\n")
    }

    func handleCommandEvent(_ event: CommandPaletteEvent) {
        if showAgentPalette, !agentSuggestions.isEmpty {
            switch event {
            case .arrowUp: agentSelection = max(0, agentSelection - 1)
            case .arrowDown: agentSelection = min(agentSuggestions.count - 1, agentSelection + 1)
            case .tabOrEnter: acceptAgent(agentSuggestions[min(agentSelection, agentSuggestions.count - 1)])
            case .escape: dismissAgentPalette()
            case .slashTyped: break
            }
            return
        }
        switch event {
        case .slashTyped:
            dismissAutocomplete()
            commandQuery = ""
            commandSelection = 0
            commandSuggestions = ComposerSlashCommand.filtered(availableComposerCommands, by: "")
            showCommandPalette = !commandSuggestions.isEmpty
        case .arrowUp:
            guard showCommandPalette, !commandSuggestions.isEmpty else { return }
            commandSelection = max(0, commandSelection - 1)
        case .arrowDown:
            guard showCommandPalette, !commandSuggestions.isEmpty else { return }
            commandSelection = min(commandSuggestions.count - 1, commandSelection + 1)
        case .tabOrEnter:
            guard showCommandPalette, !commandSuggestions.isEmpty else { return }
            acceptCommand(commandSuggestions[min(commandSelection, commandSuggestions.count - 1)])
        case .escape:
            dismissCommandPalette()
        }
    }

    /// Makes `command` lead the draft: it completes a typed `/name`, replaces a leading command, or
    /// goes in front of ordinary text, which stays.
    func acceptCommand(_ command: ComposerSlashCommand) {
        let rest = inputText.hasPrefix("/")
            ? String(inputText.drop(while: { $0 != " " && $0 != "\n" }))
            : (inputText.isEmpty ? "" : " " + inputText)
        inputText = "/\(command.id)" + (rest.isEmpty ? " " : rest)
        dismissCommandPalette()
    }

    func removeActiveComposerCommand(_ command: ComposerSlashCommand) {
        let pattern = "/\(command.id)"
        guard inputText.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix(pattern) else { return }
        var next = inputText
        if let range = next.range(of: pattern, options: [.caseInsensitive]) {
            next.removeSubrange(range)
        }
        inputText = next.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func dismissCommandPalette() {
        showCommandPalette = false
        commandQuery = ""
        commandSuggestions = []
        commandSelection = 0
    }

    func handleAutocompleteEvent(_ event: AutocompleteEvent) {
        switch event {
        case .hashTyped(let utf16Offset):
            hashUtf16Offset = max(0, utf16Offset - 1)
            autocompleteQuery = ""
            autocompleteSelection = 0
            updateSuggestions()
            showAutocomplete = true
        case .arrowUp:
            guard showAutocomplete, !autocompleteSuggestions.isEmpty else { return }
            autocompleteSelection = max(0, autocompleteSelection - 1)
        case .arrowDown:
            guard showAutocomplete, !autocompleteSuggestions.isEmpty else { return }
            autocompleteSelection = min(autocompleteSuggestions.count - 1, autocompleteSelection + 1)
        case .tabOrEnter:
            guard showAutocomplete, !autocompleteSuggestions.isEmpty else { return }
            acceptSuggestion(autocompleteSuggestions[min(autocompleteSelection, autocompleteSuggestions.count - 1)])
        case .escape, .deletedPastHash:
            dismissAutocomplete()
        }
    }

    func updateSuggestions() {
        if autocompleteQuery.isEmpty {
            autocompleteSuggestions = Array(allWorkspaceFiles.prefix(8))
        } else {
            autocompleteSuggestions = allWorkspaceFiles
                .compactMap { file in fuzzyScore(query: autocompleteQuery, target: file.path).map { ($0, file) } }
                .sorted { $0.0 < $1.0 }
                .prefix(8)
                .map(\.1)
        }
        if autocompleteSelection >= autocompleteSuggestions.count {
            autocompleteSelection = max(0, autocompleteSuggestions.count - 1)
        }
    }

    func acceptSuggestion(_ suggestion: FileSuggestion) {
        guard let utf16Offset = hashUtf16Offset else { return }
        var text = inputText
        guard let hashIdx = utf16Index(at: utf16Offset, in: text) else {
            dismissAutocomplete()
            return
        }
        var end = text.index(after: hashIdx)
        while end < text.endIndex && text[end] != " " && text[end] != "\n" {
            end = text.index(after: end)
        }
        text.replaceSubrange(hashIdx..<end, with: ComposerTokenHighlight.fileToken(for: suggestion.path) + " ")
        inputText = text
        dismissAutocomplete()
    }

    private func utf16Index(at offset: Int, in text: String) -> String.Index? {
        guard offset >= 0, offset < text.utf16.count else { return nil }
        return String.Index(utf16Offset: offset, in: text)
    }

    func dismissAutocomplete() {
        showAutocomplete = false
        autocompleteQuery = ""
        autocompleteSuggestions = []
        autocompleteSelection = 0
        hashUtf16Offset = nil
    }

    /// Applies the optimistic user-message + generating flags through the API
    /// service — Views must not assign `api.currentState` ad hoc.
    func applyOptimisticUserMessage(_ draft: ChatInputDraft, to apiService: MokunAPIService) {
        guard let state = apiService.currentState else { return }
        apiService.currentState = ChatInputOptimisticState.appendingUserMessage(
            text: draft.text,
            imagePaths: draft.optimisticImagePaths,
            documents: draft.optimisticDocuments,
            to: state
        )
        apiService.refreshHistoryIsolationFromCurrentState()
    }

    func rememberComposerMcpPins(for sessionId: String?) {
        guard let key = Self.composerSessionKey(sessionId) else { return }
        composerMcpPinsBySession[key] = chatMcpServers
    }

    /// Keep pins when a chat first receives its session id (`nil` → id).
    /// Switching conversations restores that chat's pins (or none).
    func adoptComposerMcpPins(from previousSessionId: String?, to newSessionId: String?) {
        let prev = Self.composerSessionKey(previousSessionId)
        let next = Self.composerSessionKey(newSessionId)
        if prev == next { return }
        if let prev {
            composerMcpPinsBySession[prev] = chatMcpServers
        }
        if prev == nil, let next {
            composerMcpPinsBySession[next] = chatMcpServers
            return
        }
        chatMcpServers = next.flatMap { composerMcpPinsBySession[$0] } ?? []
    }

    /// Drafts belong to the chat they were typed in; a chat that first gets its id (`nil` → id) keeps its text.
    func switchDraft(from previousSessionId: String?, to newSessionId: String?) {
        let prev = Self.composerSessionKey(previousSessionId)
        let next = Self.composerSessionKey(newSessionId)
        if prev == next { return }
        if let prev {
            draftsBySession[prev] = inputText.isEmpty ? nil : inputText
        } else if next != nil {
            return
        }
        inputText = next.flatMap { draftsBySession[$0] } ?? ""
    }

    /// Runtime-confirmed chips stay with their chat across a switch; an upload still running has no id
    /// to come back to, so it is returned in `dropped` for the caller to detach. A chat that first gets
    /// its id (`nil` → id) keeps everything.
    func switchAttachments(
        _ current: [PendingAttachment], from previousSessionId: String?, to newSessionId: String?
    ) -> (shown: [PendingAttachment], dropped: [PendingAttachment]) {
        let prev = Self.composerSessionKey(previousSessionId)
        let next = Self.composerSessionKey(newSessionId)
        if prev == next || (prev == nil && next != nil) { return (current, []) }
        let confirmed = current.filter { $0.ipcId != nil }
        if let prev { attachmentsBySession[prev] = confirmed.isEmpty ? nil : confirmed }
        let shown = next.flatMap { attachmentsBySession.removeValue(forKey: $0) } ?? []
        return (shown, prev == nil ? current : current.filter { $0.ipcId == nil })
    }

    static func composerSessionKey(_ sessionId: String?) -> String? {
        let trimmed = sessionId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }
}
