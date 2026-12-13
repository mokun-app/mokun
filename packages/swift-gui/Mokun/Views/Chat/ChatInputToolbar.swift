// Chat/ChatInputToolbar.swift
// The composer bar: one row at every width, every control in a fixed place.
// Left: add ("+", or the paperclip of the design profile) and the approval
// mode where it acts on the person's files. Right: model & thinking, context ring, dictation, speak, send / stop. A
// narrower card drops labels (`ComposerWidthTier`), never a control's row.

import SwiftUI

struct ChatInputToolbar: View {
    let mode: MokunSurfaceMode
    let status: ComposerStatus?
    let isConnected: Bool
    let isGenerating: Bool
    let isStoppingLocally: Bool
    let canSend: Bool
    let isRecording: Bool
    let chatThinkingMode: String
    let isSavingThinkingMode: Bool
    /// False on a start page: no chat yet, so no context window to show.
    var showsContext = true
    let thinkingCapabilities: ChatThinkingCapabilities
    let chatMcpServers: Set<String>
    let isSavingChatMcpServers: Bool
    let composerMcpServers: [ChatComposerMcpEntry]
    let composerSkills: [SkillState]
    let showTokenCounts: Bool
    let onAttach: () -> Void
    let onPickWorkingFolder: () -> Void
    let onToggleDictation: () -> Void
    /// Starts talk mode (`TalkModeController`); the button sits beside dictation.
    var talkAvailability: TalkModeController.Availability = .unknown
    var onStartTalk: () -> Void = {}
    let onStop: () -> Void
    let onSend: () -> Void
    let onSetThinkingMode: (String) -> Void
    let onToggleMcpServer: (String) -> Void
    let onInvokeSkill: (String) -> Void
    let onOpenMcpSettings: () -> Void
    let onOpenSkillsSettings: () -> Void
    var tier: ComposerWidthTier = .wide
    var inputLevel: Float = 0
    var recordingStartedAt: Date?
    /// Commands lead the draft, so the "Commands" entry exists only while it is empty.
    var canInsertCommand = false
    /// Types the "/" (command palette) or "#" (file mention) trigger into the field.
    var onInsertCommandTrigger: () -> Void = {}
    var onInsertFileTrigger: () -> Void = {}
    var catalogGroups: [ProviderModelGroup] = []
    var liveProvider: String = ""
    var isSavingCatalogModel: Bool = false
    var onSelectCatalogModel: (String, String) -> Void = { _, _ in }
    var onOpenProvidersSettings: () -> Void = {}
    /// Displayed approval mode (optimistic pick, else the runtime's).
    var approvalMode: ApprovalMode = .runtimeDefault
    var onSetApprovalMode: (ApprovalMode) -> Void = { _ in }
    /// A chat without a working folder writes only its own deliverables, so it has no approval mode to pick.
    var showsApprovalMode = true

    /// A design project's chat shows the slim composer (`ComposerProfile`).
    @Environment(\.composerProfile) private var composerProfile

    private var capabilities: SurfaceModeCapabilities { mode.capabilities }

    var body: some View {
        HStack(spacing: 2) {
            leading
            Spacer(minLength: 4)
            trailing
        }
    }

    @ViewBuilder
    private var leading: some View {
        if composerProfile == .design {
            Button(action: onAttach) {
                MokunSymbolImage(name: "paperclip", pointSize: MokunIconSize.toolbar, weight: .medium)
            }
            .buttonStyle(MokunIconButtonStyle(size: MokunControlSize.regularIcon, cornerRadius: MokunRadius.control))
            .help("Attach file")
            .accessibilityLabel("Attach file")
            DesignSystemComposerChip(isCompact: !tier.showsModeLabel)
        } else {
            addButton
            if showsApprovalMode {
                ComposerApprovalChip(mode: approvalMode, showsLabel: tier.showsModeLabel, onSelect: onSetApprovalMode)
                    .fixedSize()
            }
        }
    }

    @ViewBuilder
    private var trailing: some View {
        if let status {
            ComposerModelThinkingChip(
                status: status,
                isConnected: isConnected,
                tier: tier,
                showsThinking: capabilities.showsThinkingControls,
                thinkingMode: chatThinkingMode,
                thinkingCapabilities: thinkingCapabilities,
                isSavingThinking: isSavingThinkingMode,
                onSelectThinking: onSetThinkingMode,
                catalogGroups: catalogGroups,
                liveProvider: liveProvider,
                isSavingModel: isSavingCatalogModel,
                onSelectModel: onSelectCatalogModel,
                onOpenProviders: onOpenProvidersSettings
            )
            if showsContext {
                ComposerContextRing(
                    status: status,
                    showsTokenCounts: showTokenCounts
                )
                .fixedSize()
            }
        }
        if composerProfile != .design {
            ComposerDictationControl(
                isRecording: isRecording,
                level: inputLevel,
                startedAt: recordingStartedAt,
                onToggle: onToggleDictation
            )
            .fixedSize()
            if showsContext {
                ComposerTalkButton(availability: talkAvailability, showsLabel: tier.showsModeLabel, action: onStartTalk)
                    .fixedSize()
            }
        }
        ComposerSendControls(
            state: ComposerSendState(isGenerating: isGenerating, isStopping: isStoppingLocally, canSend: canSend),
            isConnected: isConnected,
            onSend: onSend,
            onStop: onStop
        )
        .fixedSize()
        .padding(.leading, 4)
    }

    private var addButton: some View {
        ComposerAddButton(
            showsWorkingFolder: capabilities.showsWorkingFolder && showsContext,
            showsSkillsAndMcp: capabilities.showsComposerSkillsAndMcp && showsContext,
            skills: composerSkills,
            mcpServers: composerMcpServers,
            pinnedMcp: chatMcpServers,
            workingFolder: status?.workingFolder?.nilIfEmpty,
            showsCommands: canInsertCommand,
            onAttach: onAttach,
            onPickWorkingFolder: onPickWorkingFolder,
            onInsertCommandTrigger: onInsertCommandTrigger,
            onInsertFileTrigger: onInsertFileTrigger,
            onInvokeSkill: onInvokeSkill,
            onToggleMcpServer: onToggleMcpServer,
            onOpenSkillsSettings: onOpenSkillsSettings,
            onOpenMcpSettings: onOpenMcpSettings
        )
    }
}

/// The slice of the chat state the composer bar shows: model, context window
/// and working folder. A small value, so the bar does not hold the whole `AgentState`.
struct ComposerStatus {
    let activeModel: String
    let providerCatalogStatus: [ProviderCatalogStatusRow]
    let contextTokens: Int
    let maxContextTokens: Int
    let contextWindowSource: String?
    let contextUsageLevel: String?
    let workingFolder: String?

    /// A start page's bar: the picked (else the default) model, nothing of a chat.
    init(draftModel: String) {
        activeModel = draftModel
        providerCatalogStatus = []
        contextTokens = 0
        maxContextTokens = 0
        contextWindowSource = nil
        contextUsageLevel = nil
        workingFolder = nil
    }

    init(_ state: AgentState) {
        activeModel = state.activeModel
        providerCatalogStatus = state.providerCatalogStatus
        contextTokens = state.contextTokens
        maxContextTokens = state.maxContextTokens
        contextWindowSource = state.contextWindowSource
        contextUsageLevel = state.contextUsageLevel
        workingFolder = state.workingFolder
    }
}

/// Hover fill for composer controls whose width follows their content (badge
/// counts, model / thinking labels) — the same soft fill `MokunIconButtonStyle`
/// paints under fixed-size icons. Active controls keep their accent chip.
struct ComposerToolbarHoverFill: ViewModifier {
    let cornerRadius: CGFloat
    var isActive = false

    @Environment(\.isEnabled) private var isEnabled
    @State private var isHovered = false

    func body(content: Content) -> some View {
        content
            .background(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(isHovered && !isActive ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : .clear)
            )
            .onHover { isHovered = $0 && isEnabled }
            .animation(MokunMotion.quick, value: isHovered)
    }
}
