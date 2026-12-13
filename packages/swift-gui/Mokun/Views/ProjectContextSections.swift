import SwiftUI

/// The sources a chat project always has at hand: its files in context and the files and folders it may read (the
/// Knowledge tab's Sources), and the memories of other projects it links to (the Settings tab's Memory & search).

/// A titled block with its add button and a stack of rows.
struct ProjectContextSection<Content: View>: View {
    let title: String
    var subtitle: String? = nil
    let buttonTitle: String
    let buttonImage: String
    let action: () -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(title)
                        .mokunSectionTitle()
                    if let subtitle {
                        Text(subtitle)
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                Spacer()
                MokunToolbarButton(systemImage: buttonImage, help: .verbatim(buttonTitle), action: action)
            }
            VStack(spacing: 6) {
                content()
            }
        }
    }
}

/// The project's files in context: the same files the Files tab marks "In context", read from its listing — kept
/// files and older document copies alike. Removing one takes it out of context; a kept file stays in the project.
struct ProjectContextFilesSection: View {
    let project: ChatProject
    let model: ProjectHomeModel
    let library: ProjectLibraryStore

    @Environment(MokunAppState.self) private var appState
    @Environment(ChatProjectStore.self) private var chatProjects

    var body: some View {
        ProjectContextSection(
            title: String(localized: "Files in context"),
            buttonTitle: String(localized: "Add files…"),
            buttonImage: "doc.badge.plus",
            action: pickFiles
        ) {
            if library.listing == nil {
                MokunSpinner().frame(maxWidth: .infinity, alignment: .center)
            } else if library.contextEntries.isEmpty {
                EmptyProjectContextRow(text: String(localized: "Drop in PDFs, notes, or docs. Mokun will read the boring parts."))
            } else {
                ForEach(library.contextEntries) { entry in
                    ContextRow(
                        title: entry.fileName,
                        subtitle: subtitle(entry),
                        icon: entry.inspectorArtifact.kind.icon,
                        onRemove: { remove(entry) },
                        removeHelp: String(localized: "Remove from context")
                    )
                }
            }
        }
    }

    private func subtitle(_ entry: ProjectArtifactEntry) -> String {
        let size = ByteCountFormatter.string(fromByteCount: Int64(entry.file.size), countStyle: .file)
        guard let origin = LibraryCatalog.originText(of: entry, titles: LibraryCatalog.chatTitles(in: library.entries)) else { return size }
        return "\(size) · \(origin)"
    }

    private func remove(_ entry: ProjectArtifactEntry) {
        Task {
            if let error = await library.removeFromContext(entry) {
                appState.showToast(error, isError: true)
            }
            await chatProjects.refresh()
        }
    }

    private func pickFiles() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        panel.message = String(localized: "Add files to this project's context")
        panel.prompt = String(localized: "Add", comment: "Open panel confirm button")
        guard panel.runModal() == .OK else { return }
        model.addDocuments(panel.urls)
    }
}

struct ProjectReadOnlyPathsSection: View {
    let project: ChatProject
    let model: ProjectHomeModel

    @Environment(MokunAPIService.self) private var apiService
    /// Asks before a picked folder joins the project's document index.
    @State private var folderConfirm = FolderIndexConfirmationModel()

    var body: some View {
        ProjectContextSection(
            title: String(localized: "Read-only paths"),
            subtitle: String(localized: "Files or folders the model may inspect, never edit."),
            buttonTitle: String(localized: "Add path"),
            buttonImage: "lock.open",
            action: pickPaths
        ) {
            if project.readOnlyPaths.isEmpty {
                EmptyProjectContextRow(text: String(localized: "Reference a local folder without turning chat into code mode."))
            } else {
                ForEach(project.readOnlyPaths) { entry in
                    ContextRow(
                        title: entry.label,
                        subtitle: entry.path,
                        icon: entry.isDirectory ? "folder" : "doc",
                        onRemove: { model.removeReadOnlyPath(entry) }
                    )
                }
            }
        }
        .folderIndexConfirmation(folderConfirm)
    }

    private func pickPaths() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = true
        panel.message = String(localized: "Choose files or folders Mokun may read for context")
        panel.prompt = String(localized: "Add", comment: "Open panel confirm button")
        guard panel.runModal() == .OK else { return }
        model.addReadOnlyPaths(panel.urls) { [folderConfirm, apiService] url in
            await folderConfirm.confirm(path: url.standardizedFileURL.path, planner: apiService)
        }
    }
}

struct ProjectLinkedMemorySection: View {
    let project: ChatProject
    let linkable: [ChatProject]
    let model: ProjectHomeModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Linked project memory")
                    .mokunSectionTitle()
                Text("Read memories from similar projects. New memories still save only here.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            if linkable.isEmpty {
                EmptyProjectContextRow(text: String(localized: "Create another project to link its memories here."))
            } else {
                ForEach(linkable) { other in
                    MemoryLinkRow(
                        title: other.name,
                        isLinked: project.memoryLinkIds.contains(other.id),
                        onToggle: { model.toggleMemoryLink(to: other) }
                    )
                }
            }
        }
    }
}

/// One read-only line about the project's document index, with the way to its settings. `line` is nil until
/// the runtime has answered.
struct ProjectIndexStatusRow: View {
    let line: String?
    let onOpenSettings: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            MokunSymbolImage(name: CustomizePane.index.systemImage, pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.accent)
                .frame(width: 22)
            if let line {
                Text(line)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
            } else {
                MokunSpinner()
            }
            Spacer(minLength: 8)
            Button("Search settings", action: onOpenSettings)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed), in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
    }
}

/// Over the Memories list while "Remember automatically" is off for the project.
struct ProjectMemoryOffNote: View {
    let onOpenSettings: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Text("Remember automatically is off for this project.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
            Spacer(minLength: 8)
            Button("Open Memory & search", action: onOpenSettings)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed), in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
    }
}
