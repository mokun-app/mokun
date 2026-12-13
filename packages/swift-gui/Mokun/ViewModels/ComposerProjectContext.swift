import Foundation

/// What the composer's project chip shows and where its popover rows lead: the facts of the project the open chat
/// belongs to, from the records the client already holds (the project, its scoped settings, the memory count the
/// Memory view cached). Nothing here asks the runtime.
enum ComposerProjectContext {
    /// The project the chip names: the open chat of the Chat tab sits in a real chat project (not the shared space,
    /// not an incognito chat, never a design); a Code chat names its workspace folder. `workspaceRoot` is the chat's
    /// own folder as the runtime states it.
    static func project(
        mode: MokunSurfaceMode,
        isDesignComposer: Bool,
        isIncognito: Bool,
        workspaceRoot: String?,
        projects: [ChatProject]
    ) -> ChatProject? {
        guard !isDesignComposer, !isIncognito, let workspaceRoot = workspaceRoot?.nilIfEmpty else { return nil }
        if mode == .code { return codeWorkspace(root: workspaceRoot) }
        let root = SessionListCatalog.standardizedRoot(workspaceRoot)
        return projects.first {
            $0.design == nil && !$0.isSharedChatSpace && SessionListCatalog.standardizedRoot($0.rootPath) == root
        }
    }

    /// A Code workspace is a folder, not a stored project: the chip only names it.
    private static func codeWorkspace(root: String) -> ChatProject {
        ChatProject(
            id: "code:\(SessionListCatalog.standardizedRoot(root))",
            name: (root as NSString).lastPathComponent,
            summary: "",
            instructions: nil,
            pinned: nil,
            rootPath: root,
            createdAt: 0,
            updatedAt: 0,
            documents: [],
            readOnlyPaths: []
        )
    }

    struct Row: Identifiable, Equatable {
        enum Kind: String { case instructions, files, workingFolder, memory, designSystem }

        let kind: Kind
        let title: String
        let value: String

        var id: String { kind.rawValue }

        /// The home section that edits it.
        var section: ProjectHomeSection {
            switch kind {
            case .instructions: return .instructions
            case .files: return .sources
            case .workingFolder: return .general
            case .memory: return .memorySearch
            case .designSystem: return .design
            }
        }

        var systemImage: String {
            switch kind {
            case .instructions: return "text.alignleft"
            case .files: return "doc.on.doc"
            case .workingFolder: return "folder"
            case .memory: return "brain"
            case .designSystem: return "swatchpalette"
            }
        }
    }

    /// `settings` are the project-scoped ones (nil until loaded); `memoryCount` the cached count of this project's
    /// memories (nil when the client holds none); `designSystemTitle` the system's name where the catalog is loaded.
    static func rows(
        project: ChatProject,
        settings: AppSettings?,
        memoryCount: Int?,
        designSystemTitle: String?
    ) -> [Row] {
        var rows = [
            Row(kind: .instructions, title: String(localized: "Instructions"), value: instructionsLine(project.instructions)),
            Row(kind: .files, title: String(localized: "Files in context"), value: filesLine(project))
        ]
        if let folder = project.workingFolder {
            rows.append(Row(kind: .workingFolder, title: String(localized: "Working folder"), value: folder.name))
        }
        rows.append(Row(kind: .memory, title: String(localized: "Memory"), value: memoryLine(settings: settings, count: memoryCount)))
        if let system = designSystemTitle?.nilIfEmpty ?? project.importedDesignSystem?.nilIfEmpty ?? project.designSystem?.nilIfEmpty {
            rows.append(Row(kind: .designSystem, title: String(localized: "Design system"), value: system))
        }
        return rows
    }

    /// The first line that says something, or nothing.
    static func instructionsLine(_ instructions: String?) -> String {
        let line = instructions?
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .first { !$0.isEmpty }
        return line ?? ""
    }

    static func filesLine(_ project: ChatProject) -> String {
        let documents = project.documentCount
        let paths = project.readOnlyPathCount
        guard documents + paths > 0 else { return "" }
        return String(localized: "\(documents) files, \(paths) paths")
    }

    static func memoryLine(settings: AppSettings?, count: Int?) -> String {
        let state = settings.map { $0.autoMemoryEnabled ? String(localized: "On") : String(localized: "Off") }
        switch (state, count) {
        case (let state?, let count?): return "\(state) · \(count.formatted())"
        case (let state?, nil): return state
        case (nil, let count?): return count.formatted()
        case (nil, nil): return "—"
        }
    }
}
