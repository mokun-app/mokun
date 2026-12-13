// Chat/ComposerFolderChip.swift
// The chat's working folder in the composer's context strip. One chip for one
// state: the name shows the folder in the explorer, the chevron opens the
// menu (change, index details, remove). While the folder is prepared the
// ring and percentage show the runtime's index progress.

import SwiftUI

struct ComposerFolderChip: View {
    let folder: String
    let showsLabel: Bool
    let maxNameWidth: CGFloat
    let onShow: () -> Void
    let onChange: () -> Void
    /// Where the origin is asked; nil asks the runtime connection.
    var statusReader: (any WorkingFolderStatusReading)? = nil

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatProjectStore.self) private var chatProjects: ChatProjectStore?
    /// Whose folder it is, from the runtime's status of the displayed chat.
    @State private var folderStatus = WorkingFolderStatusModel()
    @State private var isMenuOpen = false
    @State private var panel: Panel = .menu

    private enum Panel { case menu, details }

    private var presentation: FolderIndexPresentation? {
        apiService.folderIndexPresentation(for: folder)
    }

    private var name: String { (folder as NSString).lastPathComponent }

    private var origin: WorkingFolderStatus.Origin? { folderStatus.status.origin }

    /// The project whose folder it is; the chip names it only for a project folder.
    private var project: ChatProject? {
        guard origin == .project, let project = chatProjects?.activeProject, !project.isSharedChatSpace else { return nil }
        return project
    }

    var body: some View {
        MokunChip(tone: .accent) {
            Button(action: onShow) {
                HStack(spacing: 6) {
                    leadingGlyph
                    Text(name)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .frame(maxWidth: maxNameWidth, alignment: .leading)
                    projectBadge
                    if showsLabel { status }
                }
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
            .help(buttonHelp)
            .accessibilityLabel("Show working folder")

            Button {
                panel = .menu
                isMenuOpen.toggle()
            } label: {
                Image(systemName: "chevron.down")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(width: MokunControlSize.miniIcon - 4, height: MokunControlSize.miniIcon)
                    .contentShape(Rectangle())
                    .accessibilityHidden(true)
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
            .help("Working folder options")
            .accessibilityLabel("Working folder options")
            .popover(isPresented: $isMenuOpen, arrowEdge: .top) { popoverContent }
        }
        .task(id: "\(folder)|\(apiService.displayedSessionId ?? "")") { await refreshOrigin() }
        .onChange(of: isMenuOpen) { _, open in
            if open { Task { await refreshOrigin() } }
        }
    }

    private var buttonHelp: String {
        if let project {
            return String(localized: "Project folder — shared by every chat in \(project.name)")
        }
        return presentation?.subtitle ?? String(localized: "Show working folder")
    }

    private func refreshOrigin() async {
        folderStatus.reader = statusReader ?? apiService
        await folderStatus.refresh()
    }

    @ViewBuilder
    private var leadingGlyph: some View {
        if let presentation {
            FolderIndexRing(fraction: presentation.fraction, badge: presentation.badge)
                .accessibilityLabel(presentation.accessibilityLabel)
        } else {
            Image(systemName: "folder.fill")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .accessibilityHidden(true)
        }
    }

    /// The project's badge after the name of a project folder: whose folder it is, at a glance.
    @ViewBuilder
    private var projectBadge: some View {
        if let project {
            ProjectIconBadge(
                iconId: PhosphorIcons.displayId(for: project),
                colorId: project.color,
                size: MokunIconSize.inline + 2,
                glyphSize: MokunIconSize.tiny + 2
            )
            .accessibilityLabel("Project folder")
        }
    }

    @ViewBuilder
    private var status: some View {
        if case .percent(let percent) = presentation?.badge {
            Text("\(percent) %")
                .font(MokunType.chrome(MokunType.sectionLabel, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .monospacedDigit()
        } else if let label = presentation?.chipLabel {
            Text(label)
                .font(MokunType.chrome(MokunType.sectionLabel, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    @ViewBuilder
    private var popoverContent: some View {
        switch panel {
        case .menu:
            ComposerFolderMenuPanel(folder: folder, indexLabel: presentation?.chipLabel, items: menuItems, onSelect: select)
        case .details:
            FolderIndexDetails(folder: folder)
        }
    }

    private var menuItems: [ComposerFolderMenu.Item] {
        ComposerFolderMenu.items(
            origin: origin,
            hasProject: chatProjects?.activeProject.map { !$0.isSharedChatSpace } ?? false,
            projectHasFolder: chatProjects?.activeProject?.workingFolder != nil
        )
    }

    private func select(_ item: ComposerFolderMenu.Item) {
        switch item {
        case .change, .useAnotherForChat:
            isMenuOpen = false
            onChange()
        case .indexDetails:
            panel = .details
        case .openProjectSettings:
            isMenuOpen = false
            openProjectSettings()
        case .remove:
            isMenuOpen = false
            removeFolder()
        }
    }

    private func openProjectSettings() {
        guard let project = chatProjects?.activeProject else { return }
        ProjectHomeNavigation.open(project, tab: .settings, section: .general, appState: appState)
    }

    private func removeFolder() {
        let sessionId = apiService.displayedSessionId
        Task {
            do {
                let result = try await apiService.setChatWorkingFolder(path: nil, sessionId: sessionId)
                if !result.success {
                    appState.showToast(result.error ?? String(localized: "Could not remove working folder"), isError: true)
                }
            } catch {
                appState.showToast(String(localized: "Could not remove working folder — \(error.localizedDescription)"), isError: true)
            }
        }
    }
}
