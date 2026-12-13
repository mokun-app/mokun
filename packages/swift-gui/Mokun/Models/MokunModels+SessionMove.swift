// Models/MokunModels+SessionMove.swift
// What `moveSessionToProject` answers (runtime `MoveSessionToProjectResult`) and the plain words for a refusal.

import Foundation

/// Why the runtime moved nothing. The wire code is kept open: a newer runtime may add one.
enum SessionMoveRefusal: Equatable {
    case unavailable, sessionNotFound, notAChat, projectNotFound, sessionRunning, sessionWaiting
    case sessionIncognito, designProject, sameProject, targetExists, moveFailed
    case other(String)

    init(code: String) {
        switch code {
        case "unavailable": self = .unavailable
        case "session_not_found": self = .sessionNotFound
        case "not_a_chat": self = .notAChat
        case "project_not_found": self = .projectNotFound
        case "session_running": self = .sessionRunning
        case "session_waiting": self = .sessionWaiting
        case "session_incognito": self = .sessionIncognito
        case "design_project": self = .designProject
        case "same_project": self = .sameProject
        case "target_exists": self = .targetExists
        case "move_failed": self = .moveFailed
        default: self = .other(code)
        }
    }

    /// The reason in the UI language; an unknown code shows the runtime's own sentence.
    func text(runtimeError: String) -> String {
        switch self {
        case .unavailable: return String(localized: "The runtime cannot move chats right now.")
        case .sessionNotFound: return String(localized: "This chat no longer exists.")
        case .notAChat: return String(localized: "Only chats can be moved to a project.")
        case .projectNotFound: return String(localized: "That project no longer exists.")
        case .sessionRunning:
            return String(localized: "This chat is still running. Stop it or wait until it finishes, then move it.")
        case .sessionWaiting:
            return String(localized: "This chat is waiting for your answer or approval. Answer it first, then move it.")
        case .sessionIncognito: return String(localized: "Incognito chats are never saved, so they cannot be moved.")
        case .designProject: return String(localized: "Designs belong to the Design tab and cannot be moved here.")
        case .sameProject: return String(localized: "The chat is already in this project.")
        case .targetExists:
            return String(localized: "That project already holds a folder for this chat, so nothing was moved.")
        case .moveFailed: return String(localized: "The chat could not be moved. Nothing was changed.")
        case .other: return runtimeError.isEmpty ? String(localized: "The chat could not be moved.") : runtimeError
        }
    }
}

struct SessionMoveResult: Equatable {
    let sessionId: String
    let projectId: String
    /// The target project's folder, the chat's new `workspaceRoot`.
    let projectRoot: String
    /// Folder grants of the chat that pointed into the source project; the runtime dropped them.
    let droppedFolders: [String]
    let memoriesCopied: Int?
    /// Files the chat kept in the project (`library/<name>`) that stayed in the source project.
    var keptFilesLeft: [String] = []
}

enum SessionMoveOutcome: Equatable {
    case moved(SessionMoveResult)
    case refused(SessionMoveRefusal, runtimeError: String)

    init(wire: [String: Any]) {
        guard wire["success"] as? Bool == true else {
            self = .refused(
                SessionMoveRefusal(code: wire["code"] as? String ?? ""),
                runtimeError: wire["error"] as? String ?? ""
            )
            return
        }
        self = .moved(SessionMoveResult(
            sessionId: wire["sessionId"] as? String ?? "",
            projectId: wire["projectId"] as? String ?? "",
            projectRoot: wire["projectRoot"] as? String ?? "",
            droppedFolders: wire["droppedFolders"] as? [String] ?? [],
            memoriesCopied: wire["memoriesCopied"] as? Int,
            keptFilesLeft: wire["keptFilesLeft"] as? [String] ?? []
        ))
    }
}

/// The runtime port of a chat move. Injected so the flow is testable without IPC.
@MainActor
protocol SessionMoving {
    func moveSessionToProject(sessionId: String, projectId: String, copyMemories: Bool) async throws -> SessionMoveOutcome
}

extension MokunAPIService: SessionMoving {}
