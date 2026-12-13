// CodeDesignHandoff.swift
// "Open in Design" from any entry (a chat page, the Canvas, a file card, the code workspace,
// its explorer): one request names the source, one dialog (`OpenInDesignPanel`) asks where the
// design goes, `OpenInDesignFlow` calls the runtime (`openInDesign` for a chat's page,
// `openRepoInDesign` for the workspace the runtime serves, optionally seeded with one HTML page
// or PowerPoint file of it), reads the design back from the shared project list and `showOpenedDesign` shows it in
// the Design tab. A design that already came from the same source is offered, never duplicated.

import Foundation

enum CodeDesignSeed {
    /// A workspace file the runtime can copy into a design as its first page; the same
    /// rule as the runtime's `seedDesignFromWorkspacePage` (an `.html` / `.htm` file).
    static func isPage(_ relativePath: String) -> Bool {
        let ext = (relativePath as NSString).pathExtension.lowercased()
        return ext == "html" || ext == "htm"
    }

    /// A PowerPoint file the runtime turns into a deck (`isPresentationRef`: `.pptx`, not a template).
    static func isPresentation(_ relativePath: String) -> Bool {
        (relativePath as NSString).pathExtension.lowercased() == "pptx"
    }

    /// A workspace file Open in Design takes: an HTML page, or a PowerPoint file that becomes a deck.
    static func isSeedable(_ relativePath: String) -> Bool {
        isPage(relativePath) || isPresentation(relativePath)
    }

    /// The seed page for a file the Canvas pins by its absolute path: the page's (or the PowerPoint file's)
    /// `/`-separated path inside `workspaceRoot`; nil for any other file or one outside the workspace.
    static func page(forAbsolutePath path: String, workspaceRoot: String?) -> String? {
        guard let workspaceRoot, !workspaceRoot.isEmpty else { return nil }
        let root = workspaceRoot.hasSuffix("/") ? workspaceRoot : workspaceRoot + "/"
        guard path.hasPrefix(root) else { return nil }
        let relative = String(path.dropFirst(root.count))
        let parts = relative.split(separator: "/", omittingEmptySubsequences: false)
        guard isSeedable(relative), !parts.contains(".."), !parts.contains("") else { return nil }
        return relative
    }
}

/// What one "Open in Design" asks about: a page of a chat, or the code workspace (with or without one of its pages).
struct OpenInDesignRequest: Identifiable, Equatable {
    enum Source: Equatable {
        case chatPage(sessionId: String, ref: String)
        case workspace(seedPage: String?)
    }

    let id = UUID()
    /// What the dialog's title names: the page, or the workspace folder.
    let name: String
    let source: Source

    /// What to show when the runtime gave no reason of its own.
    static func failureText(seedPage: String?) -> String {
        seedPage == nil
            ? String(localized: "The folder could not be opened in Design.")
            : String(localized: "The page could not be opened in Design.")
    }

    var failureText: String {
        switch source {
        case .chatPage: return String(localized: "The page could not be opened in Design.")
        case .workspace(let seedPage): return Self.failureText(seedPage: seedPage)
        }
    }
}

/// One "Open in Design" at a time: the chosen project, the call, and what came of it.
@MainActor
@Observable
final class OpenInDesignFlow {
    /// The Design project the design goes into; nil: a loose design.
    var folderId: String?
    private(set) var isOpening = false
    private(set) var error: String?
    /// The design a first try found for the same source; the dialog then offers it.
    private(set) var existing: ChatProject?

    /// The design to show, once the runtime made one (read back from the shared project list through
    /// `readBack`). Nil while another call is in flight, when a design from the same source exists
    /// (`existing`; `duplicate` asks for another anyway) and on a refusal (`error`).
    func open(
        _ request: OpenInDesignRequest,
        duplicate: Bool,
        using api: any DesignFolderHandoffProviding & CodeDesignOpening,
        readBack: (String) async throws -> ChatProject
    ) async -> ChatProject? {
        guard !isOpening else { return nil }
        isOpening = true
        error = nil
        defer { isOpening = false }
        do {
            let opened: OpenedDesign
            switch request.source {
            case .chatPage(let sessionId, let ref):
                opened = try await api.openInDesign(sessionId: sessionId, ref: ref, folderId: folderId, duplicate: duplicate)
            case .workspace(let seedPage):
                opened = try await api.openRepoInDesign(
                    seedPage: seedPage, outputType: nil, folderId: folderId, duplicate: duplicate)
            }
            let design = try await readBack(opened.id)
            if opened.isExisting {
                existing = design
                return nil
            }
            return design
        } catch {
            self.error = DesignFailure.text(error)
            return nil
        }
    }

    /// The design a failed try for the same source found.
    func clearExisting() { existing = nil }
}

extension ChatProjectStore {
    /// A design a runtime call just created: the shared index reloaded, then the project by
    /// id. A design the list does not hold after a reload was not really opened.
    func reloadedDesign(id: String, failure: String) async throws -> ChatProject {
        if let api = runtimeAPI { try await reload(from: api) }
        guard let design = project(with: id), design.design != nil else {
            throw APIError.serverError(failure)
        }
        return design
    }
}

extension DesignTabStore {
    /// Shows a design the runtime just created: its folder opened in the sidebar tree, the
    /// project open in the Design tab and the chat runtime serving it. From Chat and Code
    /// this is the mode switch (the code workspace is remembered there); on the Design tab
    /// itself it only opens the project.
    func showOpenedDesign(
        _ design: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore,
        chatProjects: ChatProjectStore
    ) {
        if let folderId = design.design?.folderId { folderView.setExpanded(folderId, true) }
        open(design.id)
        if clientSurface(for: appState.surfaceMode) == .design {
            openDesignProject(design, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
        } else {
            ModeSwitchCoordinator.switchClientSurface(
                to: .design,
                design: self,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects,
                chatProjects: chatProjects
            )
        }
    }
}
