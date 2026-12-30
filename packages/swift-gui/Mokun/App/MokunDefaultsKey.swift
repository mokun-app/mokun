// App/MokunDefaultsKey.swift
// Every `UserDefaults` / `@AppStorage` key of the Mac app and the default of
// each `@AppStorage` one, in one place. A key spelled twice drifts: two views
// that read the same setting must agree on its default, so both take it from
// `Default`. The strings are the on-disk names — never rename one, a user's
// setting would reset.

import Foundation

enum MokunDefaultsKey {
    // Appearance and text
    static let appearanceMode = "appearanceMode"
    static let chatFontSize = "chatFontSize"
    static let chatToolDensity = "chatToolDensity"
    static let showTokenCounts = "showTokenCounts"
    static let chatDiffPrefersSideBySide = "chatDiffPrefersSideBySide"

    // Runtime pool
    /// "Projects kept ready" in Settings › Advanced: 0 = sized from the Mac's memory (`RuntimePoolSizing`).
    static let runtimePoolSlots = "runtimePoolSlots"

    /// The Design inspector's "More options" stays as the user left it.
    static let designInspectorShowsMoreOptions = "designInspectorShowsMoreOptions"

    // Shell layout
    static let shellSidebarWidth = "shellSidebarWidth"
    static let shellInspectorWidth = "shellInspectorWidth"
    static let chatCanvasSplitWidth = "chatCanvasSplitWidth"
    static let workspaceEditorSplitWidth = "workspaceEditorSplitWidth"
    static let browserSplitWidth = "browserSplitWidth"
    static let changesSplitWidth = "changesSplitWidth"
    static let bottomTerminalVisible = "bottomTerminalVisible"
    static let terminalPanelHeight = "terminalPanelHeight"
    static let inspectorMode = "inspectorMode"
    static let sidebarMode = "sidebarMode"
    static let surfaceMode = "surfaceMode"
    /// Pre-`inspectorMode` visibility flag, read once to migrate.
    static let rightInspectorVisible = "rightInspectorVisible"
    static let rightInspectorSelectedTab = "rightInspectorSelectedTab"
    /// `list` or `grid`: how the files of a project are laid out.
    static let projectFilesViewMode = "projectFilesViewMode"
    /// Whether a project's files list groups its rows under the chat they came from.
    static let projectFilesGroupByChat = "projectFilesGroupByChat"
    static let inspectorFinishedTasksCollapsed = "inspectorFinishedTasksCollapsed"
    static let workspaceEditorWrapLines = "workspaceEditor.wrapLines"

    // Workspace and projects
    static let lastCodeWorkspacePath = "lastCodeWorkspacePath"
    /// Ids of the Chat sidebar's unfolded projects.
    static let chatProjectExpanded = "chatProjectExpanded"
    static let codeProjectExpanded = "codeProjectExpanded"
    /// Code workspaces the person removed from the sidebar list, and the ones pinned to its top (paths).
    static let codeWorkspacesForgotten = "codeWorkspacesForgotten"
    static let codeWorkspacesPinned = "codeWorkspacesPinned"
    /// Paths of the Code sidebar's workspaces the person placed by hand, in their order.
    static let codeWorkspacesOrder = "codeWorkspacesOrder"
    static let recentProjects = "recentProjects"
    static let activeChatProjectId = "activeChatProjectId"
    /// Per-root explorer expansion; a working folder keeps its own set.
    static func explorerExpanded(root: String, isWorkingFolder: Bool) -> String {
        isWorkingFolder ? "mokun.explorer.expanded.folder.\(root)" : "mokun.explorer.expanded.\(root)"
    }

    /// A per-workspace list of compared addresses still found on disk: read once to hand it to the runtime store, then removed.
    static func compareAddresses(workspace: String) -> String { "mokun.compareAddresses.\(workspace)" }

    // Companion and voice
    static let companionEnabled = "companionEnabled"
    static let companionPort = "companionPort"
    static let companionAllowNetwork = "companionAllowNetwork"
    static let companionPetEnabled = "companionPetEnabled"
    static let dictationAudioDeviceId = "dictationAudioDeviceId"
    static let dictationLanguage = "dictationLanguage"
    /// Input device UIDs on which voice processing (echo cancellation) failed: talk mode skips it there.
    static let talkVoiceProcessingFailedInputs = "talkVoiceProcessingFailedInputs"
    static let talkDebugLog = "talkDebugLog"
    /// The model-terms version the user accepted: settles the consent without asking the runtime.
    static let speechTermsAcceptedVersion = "speechTermsAcceptedVersion"
    static let readAloudAudioDeviceId = "readAloudAudioDeviceId"

    // Hot keys
    static let hotkeyRevision = "mokun.hotkey.revision"
    static func hotkey(_ rawValue: String) -> String { "mokun.hotkey.\(rawValue)" }

    // Prompts and consent
    static let onboardingCompletedVersion = "onboardingCompletedVersion"
    /// The main window's frame before onboarding fixed it, until onboarding gives the window back.
    static let onboardingReturnFrame = "onboardingReturnFrame"
    static let appManagementPromptDismissed = "appManagementPromptDismissed"
    static let agentLinkConsent = "agentLinkConsent"

    // Design tab
    static let designTab = "designTab"
    static let designPreviewWidth = "designPreviewWidth"
    static let designNotesVisible = "designNotesVisible"
    static let designNotesHeight = "designNotesHeight"
    static let designOpenProject = "designOpenProject"
    static let designSidebarMode = "designSidebarMode"
    static let designInspectorMode = "designInspectorMode"
    static let designPagePanelWidth = "designPagePanelWidth"
    static let designProjectLayout = "designProjectLayout"
    static let designProjectSort = "designProjectSort"
    static let designLastViewed = "designLastViewed"
    static let designFolderExpanded = "designFolderExpanded"
    static let designTemplateGridExpanded = "designTemplateGridExpanded"

    /// The default of every key an `@AppStorage` reads, so two readers of one
    /// key cannot disagree.
    enum Default {
        static let appearanceMode = MokunAppearanceMode.system.rawValue
        static let chatFontSize = ChatTextSize.defaultPoints
        static let chatToolDensity = ChatToolDensity.standard.rawValue
        static let showTokenCounts = true
        static let runtimePoolSlots = 0
        static let chatDiffPrefersSideBySide = true
        static let shellSidebarWidth = Double(MainShellLayout.sidebarWidthRange.standard)
        static let shellInspectorWidth = Double(MainShellLayout.inspectorWidthRange.standard)
        static let chatCanvasSplitWidth = Double(ShellCompanion.canvas.standardWidth)
        static let workspaceEditorSplitWidth = Double(ShellCompanion.editor.standardWidth)
        static let browserSplitWidth = Double(ShellCompanion.browser.standardWidth)
        static let changesSplitWidth = Double(ShellCompanion.changes.standardWidth)
        static let bottomTerminalVisible = false
        static let terminalPanelHeight: Double = 240
        static let designNotesVisible = true
        static let designPagePanelWidth = Double(DesignPageLayout.panelWidth.standard)
        static let designNotesHeight = DeckNotesMetrics.defaultHeight
        /// Empty until the user picks a tab: each surface then opens on its own default.
        static let rightInspectorSelectedTab = ""
        static let projectFilesViewMode = ProjectFilesViewMode.list.rawValue
        static let projectFilesGroupByChat = false
        static let inspectorFinishedTasksCollapsed = false
        static let workspaceEditorWrapLines = false
        static let companionEnabled = false
        static let companionPort = 8790
        static let companionAllowNetwork = false
        static let companionPetEnabled = false
        static let dictationAudioDeviceId = VoiceService.dictationAudioDeviceAuto
        static let dictationLanguage = VoiceService.dictationLanguageAuto
        static let readAloudAudioDeviceId = VoiceService.readAloudAudioDeviceAuto
        static let hotkeyRevision = 0
        static let designTemplateGridExpanded = true
    }
}
