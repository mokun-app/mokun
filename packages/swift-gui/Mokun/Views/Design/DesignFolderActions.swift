import SwiftUI
import UniformTypeIdentifiers

/// What the sidebar asks about a design folder: its name when it is created
/// or renamed, a confirmation before it is deleted.
enum DesignFolderPrompt: Equatable {
    case create
    case rename(DesignFolder)
    case delete(DesignFolder)
}

/// The three prompts of a design folder as alerts. The runtime owns every
/// change; this asks, reports a failure in the shell's error line, and opens
/// the folder it just created.
struct DesignFolderPrompts: ViewModifier {
    @Binding var prompt: DesignFolderPrompt?

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(RuntimeManager.self) private var runtimeManager
    @State private var name = ""

    func body(content: Content) -> some View {
        content
            .onChange(of: prompt) { _, next in
                if case .rename(let folder) = next { name = folder.name } else if next == .create { name = "" }
            }
            .mokunAlert("New project", isPresented: isShown(.create)) {
                TextField("Name", text: $name)
                Button("Create", action: create)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("A project groups designs that share a design system.")
            }
            .mokunAlert("Rename project", isPresented: isShown(.rename)) {
                TextField("Name", text: $name)
                Button("Rename", action: rename)
                Button("Cancel", role: .cancel) {}
            }
            .mokunAlert(
                "Delete project?", action: .designFolderDelete, isPresented: isShown(.delete)
            ) {
                Button("Delete", role: .destructive, action: delete)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Its designs stay and become loose designs. The project’s shared design system and sources are removed.")
            }
    }

    private enum Kind { case create, rename, delete }

    private func isShown(_ kind: Kind) -> Binding<Bool> {
        Binding(
            get: {
                switch (kind, prompt) {
                case (.create, .create?), (.rename, .rename?), (.delete, .delete?): return true
                default: return false
                }
            },
            set: { if !$0 { prompt = nil } }
        )
    }

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func create() {
        guard !trimmed.isEmpty else { return }
        let named = trimmed
        run(String(localized: "Could not create the project")) {
            let folder = try await chatProjects.createDesignFolder(name: named)
            store.folderView.setExpanded(folder.id, true)
        }
    }

    private func rename() {
        guard case .rename(let folder)? = prompt, !trimmed.isEmpty, trimmed != folder.name else { return }
        let named = trimmed
        run(String(localized: "Could not rename the project")) { try await chatProjects.renameDesignFolder(folder, to: named) }
    }

    private func delete() {
        guard case .delete(let folder)? = prompt else { return }
        run(String(localized: "Could not delete the project")) { try await chatProjects.deleteDesignFolder(folder) }
    }

    private func run(_ failure: String, _ work: @escaping @MainActor () async throws -> Void) {
        runtimeManager.runReporting(failure, work)
    }
}

extension RuntimeManager {
    /// Runs a project-owner call; a failure shows in the shell's error line under `failure`.
    func runReporting(_ failure: String, _ work: @escaping @MainActor () async throws -> Void) {
        Task {
            do {
                try await work()
            } catch {
                errorMessage = "\(failure): \(DesignFailure.text(error))"
            }
        }
    }
}

/// "Design system…" of a folder: the system its designs start from and follow
/// until one picks its own. The pack's and imported systems, grouped as on the
/// start page; the choice goes to the project owner.
struct DesignFolderSystemPanel: View {
    let folder: DesignFolder
    let onDone: () -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(RuntimeManager.self) private var runtimeManager
    @State private var query = ""

    var body: some View {
        let sections = DesignSystemSection.sections(DesignTabStore.matchingSystems(store.pack.designSystems, query: query))
        ComposerPopoverScaffold(
            title: String(localized: "Designs in “\(folder.name)” start from this design system, unless one picks its own"),
            width: 320
        ) {
            VStack(alignment: .leading, spacing: 8) {
                if store.pack.designSystems.count > 6 {
                    SettingsSearchField(prompt: String(localized: "Filter design systems"), text: $query)
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        if sections.isEmpty {
                            MokunEmptyState(compact: "No design system matches “\(query)”.")
                                .padding(8)
                        }
                        if query.isEmpty {
                            ComposerPickerRow(
                                selected: folder.designSystem == nil && folder.importedDesignSystem == nil,
                                icon: "circle.slash",
                                title: String(localized: "None"),
                                subtitle: String(localized: "Designs keep the copy they have.")
                            ) { choose(nil) }
                        }
                        ForEach(sections) { section in
                            DesignMenuHeader(title: section.title)
                            ForEach(section.categories) { category in
                                ForEach(category.systems) { system in
                                    ComposerPickerRow(
                                        selected: Self.isCurrent(system, folder),
                                        icon: "swatchpalette",
                                        title: system.title,
                                        subtitle: category.title.isEmpty ? nil : category.title
                                    ) { choose(system.id) }
                                }
                            }
                        }
                    }
                }
                .frame(maxHeight: 360)
            }
        }
    }

    /// A pack system is named by id; a library system the folder uses by its title.
    static func isCurrent(_ system: DesignSystemEntry, _ folder: DesignFolder) -> Bool {
        if let id = folder.designSystem { return system.id == id }
        return system.imported && system.title == folder.importedDesignSystem
    }

    private func choose(_ id: String?) {
        onDone()
        runtimeManager.runReporting(String(localized: "Could not change the design system")) {
            try await chatProjects.setDesignFolderSystem(folder, id)
        }
    }
}

/// "Move to…" of a design: the projects, or none. The same move a drag onto a
/// folder row makes, for the keyboard and for the overview's cards.
struct DesignMovePanel: View {
    let design: ChatProject
    let onDone: () -> Void

    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(DesignTabStore.self) private var store
    @Environment(RuntimeManager.self) private var runtimeManager

    var body: some View {
        let current = design.design?.folderId
        ComposerPopoverScaffold(title: String(localized: "Move “\(design.name)” to"), width: 280) {
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(DesignFolderMoveTarget.targets(folders: chatProjects.designFolders, currentFolderId: current)) { target in
                        ComposerPickerRow(
                            selected: target.isCurrent,
                            icon: target.folderId == nil ? "tray" : "folder",
                            title: target.folder?.name ?? String(localized: "No project"),
                            subtitle: target.folderId == nil ? String(localized: "A loose design") : nil
                        ) { move(to: target.folderId) }
                    }
                }
            }
            .frame(maxHeight: 320)
        }
    }

    private func move(to folderId: String?) {
        onDone()
        runtimeManager.runReporting(String(localized: "Could not move the design")) {
            try await chatProjects.moveDesign(design, toFolder: folderId)
            if let folderId { store.folderView.setExpanded(folderId, true) }
        }
    }
}

/// Where a design can go: "No project" first, then the folders in sidebar order.
struct DesignFolderMoveTarget: Identifiable, Equatable {
    let folder: DesignFolder?
    let isCurrent: Bool
    var folderId: String? { folder?.id }
    var id: String { folder?.id ?? "none" }

    static func targets(folders: [DesignFolder], currentFolderId: String?) -> [DesignFolderMoveTarget] {
        let known = Set(folders.map(\.id))
        let current = currentFolderId.flatMap { known.contains($0) ? $0 : nil }
        let ordered = DesignSidebarModel.ordered(folders)
        return [DesignFolderMoveTarget(folder: nil, isCurrent: current == nil)]
            + ordered.map { DesignFolderMoveTarget(folder: $0, isCurrent: $0.id == current) }
    }
}
