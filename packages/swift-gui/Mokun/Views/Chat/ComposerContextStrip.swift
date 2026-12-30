// Chat/ComposerContextStrip.swift
// Everything that travels with the next message, as chips above the field
// inside the card: the chat's project, working folder, skills, MCP servers, attachments, picked
// page elements, the active /command and the "editing a message" mark. It
// wraps; it is absent when nothing travels.

import SwiftUI

struct ComposerContextStrip: View {
    let tier: ComposerWidthTier
    /// A start page's own chip (the Code start page's folder), ahead of everything else.
    var accessory: AnyView? = nil
    /// The chat project the open chat belongs to (`ComposerProjectContext.project`); nil shows no chip.
    var project: ChatProject? = nil
    /// The chat's working folder; nil hides the chip (also where the surface has none).
    let folder: String?
    let onShowFolder: () -> Void
    let onChangeFolder: () -> Void

    let skills: [SkillState]
    let activeSkillNames: [String]
    let showsSkillsAndMcp: Bool
    let onInvokeSkill: (String) -> Void
    let onOpenSkillsSettings: () -> Void

    let mcpServers: [ChatComposerMcpEntry]
    let pinnedMcp: Set<String>
    let isSavingMcp: Bool
    let onToggleMcp: (String) -> Void
    let onOpenMcpSettings: () -> Void

    let attachments: [PendingAttachment]
    /// The Design tab's picked element, shown as a chip until a message is sent (`DesignChatReference`).
    var designReference: AttachmentReference? = nil
    var onRemoveDesignReference: () -> Void = {}
    let onRemoveAttachment: (PendingAttachment) -> Void
    /// The comments on changed lines that go out with the message (`ChangesReviewStore`).
    var comments: [ChangeComment] = []
    var onShowComments: () -> Void = {}
    var onRemoveComments: () -> Void = {}

    let command: ComposerSlashCommand?
    let onRemoveCommand: (ComposerSlashCommand) -> Void

    let editingMessageId: String?
    let onCancelEdit: () -> Void

    /// What the turn is using shows on every surface.
    private var showsSkills: Bool { !activeSkillNames.isEmpty }

    private var showsMcp: Bool { showsSkillsAndMcp && !pinnedMcp.isEmpty }

    var hasContent: Bool {
        accessory != nil || project != nil || folder != nil || showsSkills || showsMcp || !attachments.isEmpty || designReference != nil || !comments.isEmpty || command != nil || editingMessageId != nil
    }

    var body: some View {
        if hasContent {
            FlowLayout(spacing: 6) {
                if let accessory { accessory }
                if let project {
                    ComposerProjectTag(project: project, showsLabel: tier.showsChipLabels, maxNameWidth: tier.folderNameMaxWidth)
                }
                if let editingMessageId {
                    ComposerEditingChip(showsLabel: tier.showsChipLabels, messageId: editingMessageId, onCancel: onCancelEdit)
                }
                if let folder {
                    ComposerFolderChip(
                        folder: folder,
                        showsLabel: tier.showsChipLabels,
                        maxNameWidth: tier.folderNameMaxWidth,
                        onShow: onShowFolder,
                        onChange: onChangeFolder
                    )
                }
                if showsSkills {
                    ComposerSkillsChip(
                        skills: skills,
                        activeNames: activeSkillNames,
                        showsLabel: tier.showsChipLabels,
                        onInvoke: onInvokeSkill,
                        onManage: onOpenSkillsSettings
                    )
                }
                if showsMcp {
                    ComposerMcpChip(
                        servers: mcpServers,
                        pinned: pinnedMcp,
                        showsLabel: tier.showsChipLabels,
                        isSaving: isSavingMcp,
                        onToggle: onToggleMcp,
                        onManage: onOpenMcpSettings
                    )
                }
                ForEach(attachments) { attachment in
                    if let reference = attachment.summary?.reference {
                        ReferenceChip(reference: reference, onRemove: { onRemoveAttachment(attachment) }, height: MokunControlSize.compactIcon)
                    } else {
                        ComposerAttachmentChip(
                            attachment: attachment,
                            showsLabel: tier.showsChipLabels,
                            onRemove: { onRemoveAttachment(attachment) }
                        )
                    }
                }
                if let designReference {
                    ReferenceChip(reference: designReference, onRemove: onRemoveDesignReference, height: MokunControlSize.compactIcon)
                }
                if !comments.isEmpty {
                    ComposerChangeComments(comments: comments, onShow: onShowComments, onRemove: onRemoveComments)
                }
                if let command {
                    ComposerCommandChip(command: command) { onRemoveCommand(command) }
                }
            }
            .padding(.horizontal, 10)
            .padding(.top, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .transition(.opacity)
        }
    }
}
