package app.mokun.companion.projects

/** The runtime a call goes to: the chat runtime, or one repo's own code runtime. */
enum class HostSurface { Chat, Code }

/**
 * The methods the computer lets a paired phone call, one table per surface (`IPC_COMPANION_METHODS` and the
 * code listener's omissions in `method-risk-map.ts`). A control whose method is not here is never shown:
 * the computer would refuse it.
 */
object HostMethods {
    private val chat: Set<String> = setOf(
        "listSessions", "createSession", "searchEverything", "switchSession", "renameSession", "deleteSession",
        "setSessionArchived", "setSessionPinned", "deleteProject", "createChatProject", "updateChatProject",
        "getChatProject", "markChatProjectViewed", "listProjects", "listCodeProjects", "wakeCodeProject",
        "revokeOwnDevice", "peekSession", "loadSession", "fetchTurnDetails", "fetchMessageDetails", "fetchOlderMessages",
        "fetchSubAgentChat", "exportSession", "sendMessage", "clearComposerQueue", "updateComposerQueue", "steerComposerQueue",
        "setApprovalMode", "resolvePlanApproval", "rewindTo", "revertCheckpointFile", "regenerateResponse",
        "editUserMessage", "refreshWorkspaceSummary", "cancel", "resume", "clearMessages", "resolvePermission",
        "resolveUserInput", "chooseInlineWidgetReply", "updateEmailDraft", "listProjectArtifacts",
        "listChatArtifactPreviews", "getDesignPageThumbnail", "listArtifactComments", "updateArtifactComments",
        "sendArtifactComments", "attach", "detach", "browserPaneNavigate", "browserPaneInput", "browserPaneResize",
        "browserPanePrompt", "browserPaneLaunchpad", "browserPaneDevOrigins", "browserPaneDevtools",
        "browserPaneDrive", "addAllowedCommands", "allowMcpTools", "speechStatus", "speechSetPreferences",
        "speechSynthesize", "speechCancel", "speechAcceptTerms", "talkStart", "talkStop", "talkSubmit",
        "talkPlayback", "talkInterrupt", "setModel", "setChatThinkingMode", "getThinkingVariants", "getSettings",
        "listComposerCommands", "listMcpServers", "listAgents", "listAgentInbox", "getAgentsStatus", "runAgent",
        "setAgentPaused", "setAgentsPaused",
    )

    /** What a code runtime's listener drops from the chat surface: chat-project records, agents, designs and the gateway's own methods. */
    private val codeOmitted: Set<String> = setOf(
        "listCodeProjects", "wakeCodeProject", "revokeOwnDevice", "listProjectArtifacts", "listChatArtifactPreviews",
        "getDesignPageThumbnail", "listArtifactComments", "updateArtifactComments", "sendArtifactComments",
        "deleteProject", "createChatProject", "updateChatProject", "getChatProject", "markChatProjectViewed",
        "listProjects", "listAgents", "listAgentInbox", "getAgentsStatus", "runAgent", "setAgentPaused",
        "setAgentsPaused",
    )

    private val codeOnly: Set<String> = setOf("readWorkspaceFile")

    val chatMethods: Set<String> get() = chat

    val codeMethods: Set<String> = (chat - codeOmitted) + codeOnly

    fun allows(method: String, surface: HostSurface = HostSurface.Chat): Boolean =
        method in (if (surface == HostSurface.Code) codeMethods else chat)
}
