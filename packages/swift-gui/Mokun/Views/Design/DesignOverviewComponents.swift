import AppKit
import SwiftUI

/// A radio-style choice chip (template, brief file).
struct DesignChoiceChip: View {
    let title: String
    let isSelected: Bool
    var help: String = ""
    /// A removable choice (a file of the brief) shows a small × on hover.
    var onRemove: (() -> Void)? = nil
    /// Nil makes a static chip: a label, not a control that does nothing.
    var action: (() -> Void)? = nil

    @State private var isHovered = false
    @State private var isRemoveHovered = false

    var body: some View {
        chip
            .onHover { isHovered = $0 }
            .help(help.isEmpty ? title : help)
            .accessibilityLabel(title)
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            .overlay(alignment: .topTrailing) {
                if let onRemove, isHovered || isRemoveHovered {
                    removeBadge(onRemove)
                }
            }
            .animation(MokunMotion.quick, value: isHovered || isRemoveHovered)
            .mokunContextMenu {
                if let onRemove {
                    Button("Remove", role: .destructive, action: onRemove)
                }
            }
            .accessibilityActions {
                if let onRemove {
                    Button("Remove", action: onRemove)
                }
            }
    }

    @ViewBuilder private var chip: some View {
        if let action {
            Button(action: action) { chipLabel }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.toolbarButton))
        } else {
            chipLabel
        }
    }

    private var chipLabel: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
        return Text(title)
            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
            .lineLimit(1)
            .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
            .padding(.horizontal, 10)
            .frame(height: 28)
            .background(
                shape.fill(
                    isSelected
                        ? MokunTheme.sidebarSelectedFill
                        : (isHovered && action != nil ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : Color.clear)
                )
            )
            .overlay(
                shape.stroke(
                    isSelected ? MokunTheme.border : MokunTheme.borderSoft.opacity(MokunOpacity.strong),
                    lineWidth: 1
                )
            )
            .contentShape(shape)
    }

    /// The × sits on the chip's corner, half outside it, like a removable token.
    private func removeBadge(_ onRemove: @escaping () -> Void) -> some View {
        Button(action: onRemove) {
            MokunSymbolImage(name: "xmark", pointSize: MokunIconSize.chevron, weight: .bold)
                .foregroundStyle(isRemoveHovered ? MokunTheme.ink : MokunTheme.inkSecondary)
                .frame(width: 15, height: 15)
                .background(Circle().fill(MokunTheme.panelBackground))
                .overlay(Circle().stroke(MokunTheme.borderSoft, lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        // A hover shortcut; the context menu and the accessibility action remove too.
        .focusable(false)
        .onHover { isRemoveHovered = $0 }
        .offset(x: 5, y: -5)
        .help("Remove \(title)")
        .accessibilityLabel("Remove \(title)")
        .accessibilityHidden(true)
        .transition(.opacity)
    }
}

/// One design project in the overview grid: the runtime's cover (newest page),
/// a spinner while it renders, or a placeholder glyph, then name and output type.
struct DesignProjectCard: View {
    let project: ChatProject
    let cover: NSImage?
    /// The runtime has not answered for this cover yet.
    var isCoverLoading = false
    let typeTitle: String
    var onStar: (() -> Void)? = nil
    let onOpen: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 0) {
                Color.clear
                    .aspectRatio(16.0 / 10.0, contentMode: .fit)
                    .overlay {
                        if let cover {
                            Image(nsImage: cover)
                                .resizable()
                                .aspectRatio(contentMode: .fill)
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                        } else if isCoverLoading {
                            MokunSpinner()
                                .accessibilityLabel("Loading cover")
                        } else {
                            Image(systemName: "paintpalette")
                                .font(MokunType.glyph(MokunIconSize.hero, weight: .regular))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .accessibilityHidden(true)
                        }
                    }
                    .clipped()
                    .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                VStack(alignment: .leading, spacing: 2) {
                    Text(project.name)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Text(typeTitle)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
            }
            .background(shape.fill(MokunTheme.panelBackground))
            .clipShape(shape)
            .overlay(
                shape.stroke(
                    isHovered ? MokunTheme.border.opacity(MokunOpacity.nearSolid) : MokunTheme.borderSoft.opacity(MokunOpacity.strong),
                    lineWidth: 1
                )
            )
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .help("Open \(project.name)")
        .accessibilityLabel("Open \(project.name)")
        .accessibilityActions {
            if let onStar {
                Button(project.isPinned ? String(localized: "Unstar") : String(localized: "Star"), action: onStar)
            }
        }
        .overlay(alignment: .topLeading) {
            if let onStar, project.isPinned || isHovered {
                DesignStarButton(isStarred: project.isPinned, action: onStar).padding(6)
            }
        }
    }
}

/// The star as a context-menu item: the hover button is the pointer's
/// shortcut, this (and the card's accessibility action) is the way for everyone else.
struct DesignStarAction: View {
    let isStarred: Bool
    let action: () -> Void

    var body: some View {
        Button(isStarred ? String(localized: "Unstar") : String(localized: "Star"), action: action)
    }
}

/// Star / unstar a design: starred designs come first (the record's `pinned`).
struct DesignStarButton: View {
    let isStarred: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: isStarred ? "star.fill" : "star", pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(isStarred ? MokunTheme.accent : MokunTheme.inkSecondary)
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .background(Circle().fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid)))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .help(isStarred ? String(localized: "Unstar") : String(localized: "Star — starred designs come first"))
        .accessibilityLabel(isStarred ? String(localized: "Unstar") : String(localized: "Star"))
    }
}

/// One design in the Projects list: small cover, name, type, when last viewed.
struct DesignProjectRow: View {
    let project: ChatProject
    let cover: NSImage?
    let typeTitle: String
    let lastViewed: Double?
    let onStar: () -> Void
    let onOpen: () -> Void

    @State private var isHovered = false

    private var showsStar: Bool { project.isPinned || isHovered }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        HStack(spacing: 12) {
            Button(action: onOpen) {
                HStack(spacing: 12) {
                    Color.clear
                        .frame(width: 64, height: 40)
                        .overlay {
                            if let cover {
                                Image(nsImage: cover).resizable().aspectRatio(contentMode: .fill)
                            } else {
                                MokunSymbolImage(name: "paintpalette", pointSize: MokunIconSize.control, weight: .medium)
                                    .foregroundStyle(MokunTheme.inkMuted)
                            }
                        }
                        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(project.name)
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                            .lineLimit(1)
                        Text(typeTitle)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    if let lastViewed {
                        Text(Date(timeIntervalSince1970: lastViewed), format: .relative(presentation: .named))
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .help("Last viewed")
                    }
                }
                .contentShape(shape)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open \(project.name)")
            // Shown for a starred design or under the pointer; hidden, it takes no clicks.
            DesignStarButton(isStarred: project.isPinned, action: onStar)
                .opacity(showsStar ? 1 : 0)
                .allowsHitTesting(showsStar)
                .accessibilityHidden(!showsStar)
            Color.clear.frame(width: MokunControlSize.toolbarButton)
        }
        .accessibilityElement(children: .contain)
        .accessibilityActions {
            Button(project.isPinned ? String(localized: "Unstar") : String(localized: "Star"), action: onStar)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(shape.fill(isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : .clear))
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
    }
}

/// Open, rename, duplicate and delete for a design project: the overview
/// card's and the sidebar row's context menu, plus a "…" button on hover where
/// the card asks for one. The runtime owns every change (`updateChatProject`,
/// `duplicateChatProject`, `deleteProject`); this only asks.
struct DesignProjectActions: ViewModifier {
    let project: ChatProject
    var showsMenuButton = false

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects

    @State private var isHovered = false
    @State private var isRenaming = false
    @State private var newName = ""
    @State private var isConfirmingDelete = false
    @State private var isMoving = false

    private var canDelete: Bool { chatProjects.projects.count > 1 && !project.isSharedChatSpace }

    func body(content: Content) -> some View {
        content
            .onHover { isHovered = $0 }
            .overlay(alignment: .topTrailing) {
                if showsMenuButton && isHovered {
                    MokunToolbarMenu(systemImage: "ellipsis", help: "Design actions") { menuItems }
                        .background(
                            RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                        )
                        .padding(6)
                }
            }
            .mokunContextMenu { menuItems }
            .popover(isPresented: $isMoving, arrowEdge: .bottom) {
                DesignMovePanel(design: project) { isMoving = false }
            }
            .mokunAlert("Rename design", isPresented: $isRenaming) {
                TextField("Name", text: $newName)
                Button("Rename", action: rename)
                Button("Cancel", role: .cancel) {}
            }
            .mokunAlert("Delete “\(project.name)”?", action: .designProjectDelete, isPresented: $isConfirmingDelete) {
                Button("Delete", role: .destructive, action: delete)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Its pages, chats and comments are removed. This cannot be undone.")
            }
    }

    @ViewBuilder
    private var menuItems: some View {
        Button {
            store.openDesignProject(project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
        } label: {
            Label("Open", systemImage: "arrow.right.circle")
        }
        Button {
            newName = project.name
            isRenaming = true
        } label: {
            Label("Rename…", mokunSymbol: MokunSymbol.edit)
        }
        Button(action: duplicate) {
            Label("Duplicate", systemImage: "plus.square.on.square")
        }
        DesignStarAction(isStarred: project.isPinned) { store.toggleStar(project, projects: chatProjects) }
        Button {
            store.beginAddToChatProject(project, chatProjects: chatProjects)
        } label: {
            Label(MokunAction.designToChat.label, systemImage: MokunAction.designToChat.symbol)
        }
        Button {
            store.beginContinueInCode(project, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects)
        } label: {
            Label(MokunAction.designToCode.label, systemImage: MokunAction.designToCode.symbol)
        }
        if !chatProjects.designFolders.isEmpty {
            Button { isMoving = true } label: {
                Label("Move to…", systemImage: "folder")
            }
        }
        if project.design?.ownDesignSystem == true, chatProjects.folder(of: project)?.hasDesignSystem == true {
            Button(action: useProjectSystem) {
                Label("Use project system", systemImage: "swatchpalette")
            }
        }
        if canDelete {
            Divider()
            Button(role: .destructive) {
                isConfirmingDelete = true
            } label: {
                Label("Delete…", systemImage: "trash")
            }
        }
    }

    private func rename() {
        let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name != project.name else { return }
        Task {
            do {
                try await chatProjects.updateDetails(project, name: name)
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not rename the design: \(error.localizedDescription)")
            }
        }
    }

    private func useProjectSystem() {
        runtimeManager.runReporting(String(localized: "Could not switch to the project's design system")) {
            try await chatProjects.useFolderDesignSystem(project)
        }
    }

    private func duplicate() {
        Task {
            do {
                _ = try await chatProjects.duplicateProject(project)
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not duplicate the design: \(error.localizedDescription)")
            }
        }
    }

    private func delete() {
        Task {
            do {
                let wasActive = try await chatProjects.deleteProject(project)
                if store.openProjectId == project.id { store.open(nil) }
                // The shared chat runtime keeps running for every other project: switch, never stop.
                if wasActive, let next = chatProjects.activeProject {
                    ModeSwitchCoordinator.openChatProject(
                        next, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects
                    )
                }
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not delete the design: \(error.localizedDescription)")
            }
        }
    }
}

/// The chosen design system at a glance under the picker: the runtime's
/// specimen card and its summary — never its raw `DESIGN.md`.
struct DesignSystemPreviewPanel: View {
    let preview: DesignSystemPreview

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            DesignCatalogPreviewImage(kind: .system, id: preview.id) {
                DesignSwatchDots(swatches: preview.swatches, size: 14)
            }
            .frame(width: 160)
            .clipShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                Text(preview.title)
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if !preview.summary.isEmpty {
                    Text(preview.summary)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(4)
                        .fixedSize(horizontal: false, vertical: true)
                }
                DesignSwatchDots(swatches: Array(preview.swatches.prefix(8)), size: 10)
            }
        }
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(MokunOpacity.faint))
        )
        .accessibilityElement(children: .combine)
    }
}
