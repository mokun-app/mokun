// DesignTabShell.swift
// How the Design tab sits in the shell:
// its own space next to Chat over the same chat runtime. Each tab remembers its
// own project (Chat: `ChatProjectStore.activeProject`, never a design; Design:
// `DesignTabStore.openProjectId`), the Design tab feeds its own column defaults
// into the one shell resolver (`MainShellLayout`), and its titlebar has no
// incognito or browser toggle — the canvas is always there. Pure decisions
// here; `ModeSwitchCoordinator.switchClientSurface` carries them out.
// Mirrors Tauri `application/design-shell.ts`.

import Foundation

/// The resolver's column inputs (`MainShellLayout.resolve` `sidebarMode` /
/// `inspectorMode`): "auto" / "hidden" for the sidebar, "auto" / "shown" /
/// "hidden" for the inspector.
struct ShellColumnModes: Equatable {
    var sidebar: String
    var inspector: String

    /// The Design tab starts with the design tree open (the way between designs) and the
    /// inspector closed; the user's own choice is remembered after that.
    static let designDefault = ShellColumnModes(sidebar: "auto", inspector: "hidden")
}

/// What a click on the mode switch does to the runtime.
enum ClientSurfaceSwitch: Equatable {
    /// Same runtime; only what the window shows changes.
    case stay
    /// Serve this design project's folder (the Design tab's remembered project).
    case openDesignProject(String)
    /// Serve the Chat tab's own project — never a design project — with no design preview.
    case chatTabProject
    /// An ordinary runtime-mode switch (`ModeSwitchCoordinator.switchSurfaceMode`).
    case runtime(MokunSurfaceMode)
}

extension ClientSurface {
    /// Incognito chats start and end in the Chat tab only.
    var offersIncognito: Bool { self == .chat }
    /// The Design tab's canvas is always there: no browser toggle.
    var showsBrowserToggle: Bool { self != .design }

    /// Chat ↔ Design share one runtime but not one project: each tab comes back
    /// to its own. `openDesignProjectId` is the Design tab's remembered project
    /// (nil shows the overview, which needs no particular folder).
    static func plan(from current: ClientSurface, to next: ClientSurface, openDesignProjectId: String?) -> ClientSurfaceSwitch {
        guard current != next else { return .stay }
        switch next {
        case .code:
            return .runtime(.code)
        case .design:
            if let openDesignProjectId { return .openDesignProject(openDesignProjectId) }
            return current == .code ? .runtime(.chat) : .stay
        case .chat:
            return current == .design ? .chatTabProject : .runtime(.chat)
        }
    }
}

extension ShellCompanion {
    /// What the companion slot shows. An open design's preview is the floor of
    /// the slot (in the browser's place — the Design tab has no browser): the
    /// Canvas may open in front of it and closing it returns to the preview,
    /// never to a chat-only layout. Elsewhere the browser, then the Canvas,
    /// then the code editor. A turn's changes stand in front of all of them
    /// while they are open, and closing them returns to what was there.
    static func resolve(
        changesOpen: Bool = false,
        designPreviewOpen: Bool,
        browserOpen: Bool,
        canvasVisible: Bool,
        editorVisible: Bool
    ) -> ShellCompanion {
        if changesOpen { return .changes }
        if designPreviewOpen { return canvasVisible ? .canvas : .browser }
        if browserOpen { return .browser }
        if canvasVisible { return .canvas }
        if editorVisible { return .editor }
        return .none
    }
}

extension DesignTabStore {

    /// The shell resolver's column inputs on `surface`: the Design tab keeps its
    /// own (tree open, inspector closed by default); Chat and Code keep the app's.
    func columnModes(surface: ClientSurface, app: ShellColumnModes) -> ShellColumnModes {
        surface == .design ? designColumns : app
    }

    /// A design project open in the Design tab whose folder the runtime does not
    /// serve (a relaunch started the Chat tab's project): it should serve it.
    nonisolated static func needsServing(projectRoot: String?, served: String?, connected: Bool) -> Bool {
        guard connected, let projectRoot else { return false }
        return served.map { URL(fileURLWithPath: $0).standardizedFileURL.path }
            != URL(fileURLWithPath: projectRoot).standardizedFileURL.path
    }
}
