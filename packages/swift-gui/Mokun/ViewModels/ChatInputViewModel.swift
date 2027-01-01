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
    var fileSource: (any ComposerFileSource)?
    var isSearchingFiles = false
    var fileSearch: Task<Void, Never>?
    var showCommandPalette = false
    var commandQuery = ""
    var commandSelection = 0
    var commandSuggestions: [ComposerSlashCommand] = []
    /// A start page's picks (`ComposerStartTarget`): held here, applied to the chat when it is created.
    var draftModel: ComposerStartModelChoice?
    var draftThinking: String?
    var workplaces = ComposerWorkplacePicks()
    var availableComposerCommands: [ComposerSlashCommand] = ComposerSlashCommand.forSurface(.code)
    /// Agents a leading `@handle` can call, and the popup that completes the handle.
    var mentionableAgents: [AgentMentionOption] = []
    private var composerRefreshSequence = 0
    var showAgentPalette = false
    @ObservationIgnored var recall = SentMessageRecall()

    /// A list stands open above the composer.
    /// The palette is open without a row to pick: Return sends the text as it is.
    /// The palette's rows take the arrow keys, Tab and Return. Return sends a control typed in full.
    var commandRowsTakeKeys: Bool {
        guard showCommandPalette, !commandSuggestions.isEmpty else { return false }
        let picked = commandSuggestions[min(commandSelection, commandSuggestions.count - 1)]
        return !(picked.control == true && picked.page == nil && picked.id == commandQuery)
    }
    var saysNoCommandMatches: Bool { showCommandPalette && commandSuggestions.isEmpty }
    var showsList: Bool { showCommandPalette || showAgentPalette || showAutocomplete }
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

    /// Opens a part of the app, for the commands that have one; nil before the composer is on screen.
    @ObservationIgnored var openPage: ((ComposerCommandPage) -> Void)?

    var activeComposerCommand: ComposerSlashCommand? {
        ComposerSlashCommand.leadingCommand(in: inputText, commands: availableComposerCommands)
    }

    func setAvailableComposerCommands(_ commands: [ComposerSlashCommand], surfaceMode: MokunSurfaceMode) {
        // Runtime list is the source of truth (already surface-filtered). Offline
        // stubs are display-only and never re-merged on top of a live response.
        let next = commands.isEmpty
            ? ComposerSlashCommand.forSurface(surfaceMode)
            : commands.filter { $0.isAvailable(on: surfaceMode) || $0.source == "skill" }
        availableComposerCommands = next
        if showCommandPalette {
            updateCommandPalette(for: inputText)
        }
    }

    func applySurfaceMode(_ mode: MokunSurfaceMode) {
        availableComposerCommands = availableComposerCommands.filter { $0.isAvailable(on: mode) || $0.source == "skill" }
        if availableComposerCommands.isEmpty { availableComposerCommands = ComposerSlashCommand.forSurface(mode) }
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

    /// The `@` popup follows a draft that still is `@handle` without a space. While an agent matches it covers
    /// the file menu the same `@` opened.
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
        dismissAutocomplete()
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
        // A path starts with a slash too and is no search for a command.
        showCommandPalette = !commandSuggestions.isEmpty || !commandQuery.contains("/")
    }

    func shouldShowCommandPalette(for text: String) -> Bool {
        guard text.hasPrefix("/"), !recall.holds(text) else { return false }
        let body = String(text.dropFirst())
        return !body.contains(" ") && !body.contains("\n")
    }

    func handleCommandEvent(_ event: CommandPaletteEvent) {
        if showAgentPalette, !agentSuggestions.isEmpty {
            switch event {
            case .arrowUp: agentSelection = max(0, agentSelection - 1)
            case .arrowDown: agentSelection = min(agentSuggestions.count - 1, agentSelection + 1)
            case .tabOrEnter: acceptAgent(agentSuggestions[min(agentSelection, agentSuggestions.count - 1)])
            case .escape:
                dismissAgentPalette()
                dismissAutocomplete()
            case .slashTyped: break
            }
            return
        }
        switch event {
        case .slashTyped:
            dismissAutocomplete()
            commandQuery = ""
            commandSelection = 0
            commandSuggestions = availableComposerCommands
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
    /// A command that opens a page does so instead, and leaves nothing to send.
    func acceptCommand(_ command: ComposerSlashCommand) {
        if let page = command.page, let openPage {
            inputText = ""
            dismissCommandPalette()
            return openPage(page)
        }
        let rest = inputText.hasPrefix("/")
            ? String(inputText.drop(while: { $0 != " " && $0 != "\n" }))
            : (inputText.isEmpty ? "" : " " + inputText)
        inputText = "/\(command.id)" + (rest.isEmpty ? " " : rest)
        dismissCommandPalette()
    }

    /// Sending a command that opens a page, with nothing written after it, opens the page; false for any other draft.
    func openTypedPage() -> Bool {
        guard openPage != nil, let command = activeComposerCommand, command.page != nil,
              inputText.trimmingCharacters(in: .whitespacesAndNewlines).count == command.id.count + 1 else { return false }
        acceptCommand(command)
        return true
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
