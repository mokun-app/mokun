// Models/MokunModels+AgentState.swift
// Agent/runtime state snapshot (AgentState), split out of MokunModels.swift.

import MokunGUIKit
import Foundation

/// What the last submit is about (runtime `agent/presentation/submit-topic.ts`): read from
/// its structure and calibrated views, never from its words. Themes the composer
/// placeholder and the working line; an unknown value reads as none.
enum SubmitTopic: String, Codable, Sendable {
    case bug, research, data, plan, explain
}

struct AgentState: Codable, Sendable {
    /// Stable per-runtime-process id; changes only when the runtime restarts.
    /// Optional so snapshots from an older runtime still decode.
    var runtimeInstanceId: String? = nil
    /// `var` so a merge can preserve the prior transcript without hand-listing
    /// every other field (see WebSocket runtime-restart handling).
    var messages: [StoreMessage]
    var attachments: [StoreAttachment]
    let activeModel: String
    /// Provider `activeModel` runs on — the chat's own composer pick. Nil from
    /// runtimes older than per-session picks (fall back to settings).
    var activeProvider: String? = nil
    /// The chat's own thinking level (an agent run's); nil shows the app setting.
    var chatThinkingMode: String? = nil
    /// The level the active model really runs at, resolved by the runtime; nil from older runtimes.
    var chatThinkingEffective: String? = nil
    let providerHealth: ProviderHealth
    var mcpConnected: Int
    var mcpTotal: Int
    var generating: Bool
    var generationPhase: String?
    var generationNotice: String?
    /// Runtime `generationFailureKind` (a provider `errorKind` such as `model_unloaded`) behind a
    /// `failed` phase; patchable, nil otherwise and on older runtimes. `generationNotice` is the
    /// display text in the UI language, this is what clients classify by.
    var generationFailureKind: String?
    /// Desk-pet mood scalar (runtime `companion-mood.ts`); see `CompanionPetMood`.
    var companionMood: String?
    /// What the last submit is about (runtime `submit-topic.ts`); themes the placeholder and working line.
    var submitTopic: SubmitTopic?
    /// Talk mode of this chat (runtime `speech/talk/`); nil when off.
    var talk: TalkState? = nil
    var canResumeGeneration: Bool?
    var resumeUnavailableReason: String?
    var activeSubAgents: [SubAgentInfo]
    var todos: [TodoItem]
    var activeTodoObligationEpochId: String?
    var isPaused: Bool
    var sessionId: String
    /// Incognito chat (runtime `agent/session/incognito-sessions.ts`): never saved, deleted
    /// when left. Fixed per session — it changes only with `sessionId`.
    var incognito: Bool
    var streamingText: String?
    var streamingReasoning: String?
    var liveTurnPresentation: LiveTurnPresentation?
    /// Active-turn ToolCallRecord projection.
    var toolCallRecords: [ToolCallRecord]
    /// Store has messages older than the wire viewport — fetch via `fetchOlderMessages`.
    var transcriptOlderAvailable: Bool
    var promptProgress: Double?
    var tokensPerSecond: Double?
    /// KV/prefix-cache hit ratio of the most recent provider request (0–1).
    var cacheHitRatio: Double?
    var completionTokens: Int
    var isLoading: Bool
    let currentView: String
    var contextTokens: Int
    var maxContextTokens: Int
    /// Runtime `contextWindowSource` (`discovered` / `profile` / `manual` / `assumed`); nil on older runtimes.
    var contextWindowSource: String?
    /// Runtime `contextUsageLevel` (`normal` / `elevated` / `critical`); patchable. Render it with
    /// `ContextUsagePresentation.Level(wire:)`; nil on older runtimes.
    var contextUsageLevel: String?
    /// What the prompt is made of; nil before the chat's first request and on older runtimes.
    var contextBreakdown: ContextBreakdown?
    var activeTool: String?
    var activeToolCallId: String?
    let availableModels: [String]
    var workspaceSummary: String
    var workspaceRoot: String
    /// Settled disk-change revision of the workspace (runtime change feed).
    /// Explorer and open editors refresh when it moves. 0 on older runtimes.
    var workspaceFilesRevision: Int
    /// Folder index progress (chat working folder indexing); nil before the first pass.
    var folderIndexProgress: FolderIndexProgress? = nil
    /// The design-system import in flight (`DesignImportProgress`); nil while none runs.
    var designSystemImportProgress: DesignImportProgress? = nil
    /// Per-provider model-catalog reachability; empty on older runtimes.
    var providerCatalogStatus: [ProviderCatalogStatusRow] = []
    /// The providers set up, in the order they were added; nil on older runtimes (the Providers pane derives the rows).
    var connectedProviders: [ConnectedProviderRow]? = nil
    /// Mokun's own engine; nil in a build without one.
    var localEngine: LocalEngineStatus? = nil
    /// Checked models a live provider listing proves gone; empty on older runtimes. Full snapshots only.
    var unavailableModels: [UnavailableModelRef] = []
    /// The runtime's own chat-picker list (checked models, provider label included); nil on older runtimes. Full snapshots only.
    var modelChoices: [WireModelChoice]? = nil
    /// Every live chat of the runtime (focused one included) → its status.
    /// Runtime-owned; the sidebar renders it as-is (`SessionRowStatus`).
    var sessionActivity: [String: SessionActivity] = [:]
    /// Chats whose run completed in the background and that were not opened
    /// since — live or released (runtime-owned; the sidebar's done dot).
    var unseenCompletions: [String] = []
    /// Workbench scalars (`WorkbenchModels.swift`): repo strip above the code
    /// composer, the agent's browser page, and the floating outline.
    var gitStrip: GitStripSnapshot? = nil
    var browserPane: BrowserPaneState? = nil
    var conversationOutline: ConversationOutline? = nil
    /// Waiting agent runs, next scheduled runs and whether the runtime must stay alive.
    var agentsStatus: AgentsStatus? = nil
    /// Whether persistent memory is active for this workspace (false in the generic chat space).
    let memoryEnabled: Bool?
    var toolDiagnostics: ToolDiagnostics?
    var pendingPermission: PendingPermission?
    var pendingUserInput: PendingUserInput?
    let chatThinkingCapabilities: ChatThinkingCapabilities?
    let activeSkills: [ActiveSkillSnapshot]?
    let skillsVersion: Int
    /// Session-scoped harness counters (normalizations, demotions, …).
    var harnessObservability: HarnessObservability?
    /// Submit-scoped token budget (warn/halt). Nil until the first observation.
    var taskBudget: TaskBudget?
    /// Session usage ledger (tokens when reported; USD only if the host sent cost).
    var usageLedger: UsageLedgerView?
    /// Q2: inline notice only when demotion/rollback happened this submit.
    var harnessInlineNotice: String?
    /// Follow-ups queued while a turn is generating, FIFO (empty when none).
    var composerQueue: [ComposerQueueItem]
    /// Session approval mode (ask / accept-edits / full-auto / plan).
    var approvalMode: ApprovalMode
    /// Chat-mode working folder (Cowork). Nil when unset or on older runtimes.
    var workingFolder: String?
    /// Live session composer MCP pins. Empty = none pinned.
    var sessionChatMcpServers: [String]

    enum CodingKeys: String, CodingKey {
        case runtimeInstanceId
        case messages, attachments, activeModel, activeProvider, chatThinkingMode, chatThinkingEffective, providerHealth, mcpConnected, mcpTotal
        case generating, generationPhase, generationNotice, generationFailureKind, activeSubAgents, todos
        case companionMood, submitTopic, talk
        case activeTodoObligationEpochId
        case canResumeGeneration, resumeUnavailableReason
        case isPaused, sessionId, streamingText, streamingReasoning, liveTurnPresentation, toolCallRecords
        case incognito
        case transcriptOlderAvailable
        case promptProgress
        case tokensPerSecond, completionTokens, isLoading, currentView, contextTokens
        case maxContextTokens, contextWindowSource, contextUsageLevel, contextBreakdown, activeTool, activeToolCallId, availableModels, workspaceSummary, workspaceRoot
        case toolDiagnostics, pendingPermission, pendingUserInput, chatThinkingCapabilities
        case activeSkills, skillsVersion, cacheHitRatio, memoryEnabled
        case harnessObservability, harnessInlineNotice, composerQueue
        case approvalMode
        case taskBudget
        case usageLedger
        case workingFolder
        case sessionChatMcpServers
        case workspaceFilesRevision
        case folderIndexProgress
        case designSystemImportProgress
        case providerCatalogStatus
        case connectedProviders
        case localEngine
        case unavailableModels
        case modelChoices
        case sessionActivity
        case unseenCompletions
        case gitStrip, browserPane, conversationOutline
        case agentsStatus
    }

    init(
        runtimeInstanceId: String? = nil,
        messages: [StoreMessage],
        attachments: [StoreAttachment],
        activeModel: String,
        providerHealth: ProviderHealth,
        mcpConnected: Int,
        mcpTotal: Int,
        generating: Bool,
        generationPhase: String?,
        generationNotice: String?,
        generationFailureKind: String? = nil,
        companionMood: String? = nil,
        submitTopic: SubmitTopic? = nil,
        canResumeGeneration: Bool? = nil,
        resumeUnavailableReason: String? = nil,
        activeSubAgents: [SubAgentInfo],
        todos: [TodoItem],
        activeTodoObligationEpochId: String? = nil,
        isPaused: Bool,
        sessionId: String,
        incognito: Bool = false,
        streamingText: String?,
        streamingReasoning: String?,
        liveTurnPresentation: LiveTurnPresentation? = nil,
        toolCallRecords: [ToolCallRecord] = [],
        transcriptOlderAvailable: Bool = false,
        promptProgress: Double?,
        tokensPerSecond: Double?,
        completionTokens: Int,
        isLoading: Bool,
        currentView: String,
        contextTokens: Int,
        maxContextTokens: Int,
        contextWindowSource: String? = nil,
        contextUsageLevel: String? = nil,
        contextBreakdown: ContextBreakdown? = nil,
        activeTool: String?,
        activeToolCallId: String? = nil,
        availableModels: [String],
        workspaceSummary: String,
        workspaceRoot: String,
        toolDiagnostics: ToolDiagnostics?,
        pendingPermission: PendingPermission?,
        pendingUserInput: PendingUserInput?,
        chatThinkingCapabilities: ChatThinkingCapabilities? = nil,
        activeSkills: [ActiveSkillSnapshot]? = nil,
        skillsVersion: Int = 0,
        cacheHitRatio: Double? = nil,
        memoryEnabled: Bool? = nil,
        harnessObservability: HarnessObservability? = nil,
        taskBudget: TaskBudget? = nil,
        usageLedger: UsageLedgerView? = nil,
        harnessInlineNotice: String? = nil,
        composerQueue: [ComposerQueueItem] = [],
        approvalMode: ApprovalMode = .runtimeDefault,
        workingFolder: String? = nil,
        sessionChatMcpServers: [String] = [],
        workspaceFilesRevision: Int = 0,
        sessionActivity: [String: SessionActivity] = [:]
    ) {
        self.runtimeInstanceId = runtimeInstanceId
        self.messages = messages
        self.attachments = attachments
        self.activeModel = activeModel
        self.providerHealth = providerHealth
        self.mcpConnected = mcpConnected
        self.mcpTotal = mcpTotal
        self.generating = generating
        self.generationPhase = generationPhase
        self.generationNotice = generationNotice
        self.generationFailureKind = generationFailureKind
        self.companionMood = companionMood
        self.submitTopic = submitTopic
        self.canResumeGeneration = canResumeGeneration
        self.resumeUnavailableReason = resumeUnavailableReason
        self.activeSubAgents = activeSubAgents
        self.todos = todos
        self.activeTodoObligationEpochId = activeTodoObligationEpochId
        self.isPaused = isPaused
        self.sessionId = sessionId
        self.incognito = incognito
        self.streamingText = streamingText
        self.streamingReasoning = streamingReasoning
        self.liveTurnPresentation = liveTurnPresentation
        self.toolCallRecords = toolCallRecords
        self.transcriptOlderAvailable = transcriptOlderAvailable
        self.promptProgress = promptProgress
        self.tokensPerSecond = tokensPerSecond
        self.completionTokens = completionTokens
        self.isLoading = isLoading
        self.currentView = currentView
        self.contextTokens = contextTokens
        self.maxContextTokens = maxContextTokens
        self.contextWindowSource = contextWindowSource
        self.contextUsageLevel = contextUsageLevel
        self.contextBreakdown = contextBreakdown
        self.activeTool = activeTool
        self.activeToolCallId = activeToolCallId
        self.availableModels = availableModels
        self.workspaceSummary = workspaceSummary
        self.workspaceRoot = workspaceRoot
        self.toolDiagnostics = toolDiagnostics
        self.pendingPermission = pendingPermission
        self.pendingUserInput = pendingUserInput
        self.chatThinkingCapabilities = chatThinkingCapabilities
        self.activeSkills = activeSkills
        self.skillsVersion = skillsVersion
        self.cacheHitRatio = cacheHitRatio
        self.memoryEnabled = memoryEnabled
        self.harnessObservability = harnessObservability
        self.taskBudget = taskBudget
        self.usageLedger = usageLedger
        self.harnessInlineNotice = harnessInlineNotice
        self.composerQueue = composerQueue
        self.approvalMode = approvalMode
        self.workingFolder = workingFolder
        self.sessionChatMcpServers = sessionChatMcpServers
        self.workspaceFilesRevision = workspaceFilesRevision
        self.sessionActivity = sessionActivity
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        runtimeInstanceId = try c.decodeIfPresent(String.self, forKey: .runtimeInstanceId)
        messages = c.decodeLossy(StoreMessage.self, forKey: .messages)
        attachments = c.decodeLossy(StoreAttachment.self, forKey: .attachments)
        activeModel = try c.decode(String.self, forKey: .activeModel)
        activeProvider = try c.decodeIfPresent(String.self, forKey: .activeProvider)
        chatThinkingMode = try? c.decodeIfPresent(String.self, forKey: .chatThinkingMode)
        chatThinkingEffective = try? c.decodeIfPresent(String.self, forKey: .chatThinkingEffective)
        providerHealth = (try? c.decode(ProviderHealth.self, forKey: .providerHealth)) ?? .degraded
        mcpConnected = try c.decode(Int.self, forKey: .mcpConnected)
        mcpTotal = try c.decode(Int.self, forKey: .mcpTotal)
        generating = try c.decode(Bool.self, forKey: .generating)
        generationPhase = try c.decodeIfPresent(String.self, forKey: .generationPhase)
        generationNotice = try c.decodeIfPresent(String.self, forKey: .generationNotice)
        generationFailureKind = try c.decodeIfPresent(String.self, forKey: .generationFailureKind)
        companionMood = try c.decodeIfPresent(String.self, forKey: .companionMood)
        submitTopic = (try? c.decodeIfPresent(String.self, forKey: .submitTopic))
            .flatMap(SubmitTopic.init(rawValue:))
        do {
            talk = try c.decodeIfPresent(TalkState.self, forKey: .talk)
        } catch {
            talk = nil
            NSLog("[agent-state] talk state did not decode: %@", String(describing: error))
        }
        canResumeGeneration = try c.decodeIfPresent(Bool.self, forKey: .canResumeGeneration)
        resumeUnavailableReason = try c.decodeIfPresent(String.self, forKey: .resumeUnavailableReason)
        activeSubAgents = c.decodeLossy(SubAgentInfo.self, forKey: .activeSubAgents)
        todos = c.decodeLossy(TodoItem.self, forKey: .todos)
        activeTodoObligationEpochId = try c.decodeIfPresent(String.self, forKey: .activeTodoObligationEpochId)
        isPaused = try c.decode(Bool.self, forKey: .isPaused)
        sessionId = try c.decode(String.self, forKey: .sessionId)
        incognito = (try c.decodeIfPresent(Bool.self, forKey: .incognito)) ?? false
        streamingText = try c.decodeIfPresent(String.self, forKey: .streamingText)
        streamingReasoning = try c.decodeIfPresent(String.self, forKey: .streamingReasoning)
        liveTurnPresentation = try c.decodeIfPresent(LiveTurnPresentation.self, forKey: .liveTurnPresentation)
        toolCallRecords = c.decodeLossy(ToolCallRecord.self, forKey: .toolCallRecords)
        transcriptOlderAvailable = (try c.decodeIfPresent(Bool.self, forKey: .transcriptOlderAvailable)) ?? false
        promptProgress = try c.decodeIfPresent(Double.self, forKey: .promptProgress)
        tokensPerSecond = try c.decodeIfPresent(Double.self, forKey: .tokensPerSecond)
        completionTokens = try c.decode(Int.self, forKey: .completionTokens)
        isLoading = try c.decode(Bool.self, forKey: .isLoading)
        currentView = try c.decode(String.self, forKey: .currentView)
        contextTokens = try c.decode(Int.self, forKey: .contextTokens)
        maxContextTokens = try c.decode(Int.self, forKey: .maxContextTokens)
        contextWindowSource = try c.decodeIfPresent(String.self, forKey: .contextWindowSource)
        contextUsageLevel = try c.decodeIfPresent(String.self, forKey: .contextUsageLevel)
        contextBreakdown = try? c.decodeIfPresent(ContextBreakdown.self, forKey: .contextBreakdown)
        activeTool = try c.decodeIfPresent(String.self, forKey: .activeTool)
        activeToolCallId = try c.decodeIfPresent(String.self, forKey: .activeToolCallId)
        availableModels = try c.decode([String].self, forKey: .availableModels)
        workspaceSummary = try c.decode(String.self, forKey: .workspaceSummary)
        workspaceRoot = try c.decode(String.self, forKey: .workspaceRoot)
        memoryEnabled = try c.decodeIfPresent(Bool.self, forKey: .memoryEnabled)
        toolDiagnostics = try? c.decodeIfPresent(ToolDiagnostics.self, forKey: .toolDiagnostics)
        pendingPermission = try c.decodeIfPresent(PendingPermission.self, forKey: .pendingPermission)
        pendingUserInput = try c.decodeIfPresent(PendingUserInput.self, forKey: .pendingUserInput)
        chatThinkingCapabilities = try? c.decodeIfPresent(ChatThinkingCapabilities.self, forKey: .chatThinkingCapabilities)
        activeSkills = c.contains(.activeSkills) ? c.decodeLossy(ActiveSkillSnapshot.self, forKey: .activeSkills) : nil
        skillsVersion = try c.decodeIfPresent(Int.self, forKey: .skillsVersion) ?? 0
        cacheHitRatio = try c.decodeIfPresent(Double.self, forKey: .cacheHitRatio)
        harnessObservability = try? c.decodeIfPresent(HarnessObservability.self, forKey: .harnessObservability)
        taskBudget = try? c.decodeIfPresent(TaskBudget.self, forKey: .taskBudget)
        usageLedger = try? c.decodeIfPresent(UsageLedgerView.self, forKey: .usageLedger)
        harnessInlineNotice = try c.decodeIfPresent(String.self, forKey: .harnessInlineNotice)
        composerQueue = ComposerQueueItem.decodeQueue(from: c, forKey: .composerQueue)
        approvalMode = ApprovalMode.decode(
            (try? c.decodeIfPresent(String.self, forKey: .approvalMode)) ?? nil
        )
        workingFolder = try c.decodeIfPresent(String.self, forKey: .workingFolder)
        sessionChatMcpServers = (try c.decodeIfPresent([String].self, forKey: .sessionChatMcpServers)) ?? []
        workspaceFilesRevision = (try c.decodeIfPresent(Int.self, forKey: .workspaceFilesRevision)) ?? 0
        // A newer runtime's progress shape must never drop the whole snapshot.
        folderIndexProgress = try? c.decodeIfPresent(FolderIndexProgress.self, forKey: .folderIndexProgress)
        designSystemImportProgress = try? c.decodeIfPresent(DesignImportProgress.self, forKey: .designSystemImportProgress)
        providerCatalogStatus = (try? c.decodeIfPresent([ProviderCatalogStatusRow].self, forKey: .providerCatalogStatus)) ?? []
        connectedProviders = (try? c.decodeIfPresent([ConnectedProviderRow].self, forKey: .connectedProviders)) ?? nil
        localEngine = (try? c.decodeIfPresent(LocalEngineStatus.self, forKey: .localEngine)) ?? nil
        unavailableModels = (try? c.decodeIfPresent([UnavailableModelRef].self, forKey: .unavailableModels)) ?? []
        modelChoices = (try? c.decodeIfPresent([WireModelChoice].self, forKey: .modelChoices)) ?? nil
        sessionActivity = (try? c.decodeIfPresent([String: SessionActivity].self, forKey: .sessionActivity)) ?? [:]
        unseenCompletions = (try? c.decodeIfPresent([String].self, forKey: .unseenCompletions)) ?? []
        gitStrip = try? c.decodeIfPresent(GitStripSnapshot.self, forKey: .gitStrip)
        browserPane = try? c.decodeIfPresent(BrowserPaneState.self, forKey: .browserPane)
        conversationOutline = try? c.decodeIfPresent(ConversationOutline.self, forKey: .conversationOutline)
        agentsStatus = try? c.decodeIfPresent(AgentsStatus.self, forKey: .agentsStatus)
    }
}


/// The runtime's talk-mode state of one chat (`AgentState.talk`); the being and captions render it.
struct TalkState: Codable, Equatable {
    let active: Bool
    /// `listening`, `thinking`, `speaking` or `interrupted`.
    let phase: String
    let locale: String
    /// `audio` (the runtime synthesizes) or `text` (the client does).
    let output: String
    let streamId: String
    /// When the session began (ms); its messages carry the same `talk.startedAt`.
    let startedAt: Double?
    let lastUserText: String?
    /// The running tool step's title while the answer is silent.
    let status: String?
    /// The running step's icon family (`PresentationIcon` raw value).
    let statusIcon: String?
    let interruptedMessageId: String?
}
