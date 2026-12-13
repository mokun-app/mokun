import Foundation

// Whiteboard host IPC. The editor itself is the shared TypeScript core; these
// calls are its host side (runtime `IPC_CANVAS_METHODS`). Board files are only
// ever written by the runtime.

extension MokunAPIService {
    /// The editor page for a board: static board + spec + editor bundle, with
    /// the revision the editor starts from.
    func renderWhiteboardEditor(path: String, sessionId: String?) async -> (html: String, revision: String?)? {
        let raw = await whiteboardAction("renderWhiteboardEditor", params: ["path": path], sessionId: sessionId)
        guard raw["success"] as? Bool == true, let html = raw["html"] as? String else { return nil }
        return (html, raw["revision"] as? String)
    }

    /// Pass-through for the page's host requests (load / save / export). The
    /// result dictionary goes back to the page as-is.
    func whiteboardAction(_ method: String, params: [String: Any], sessionId: String?) async -> [String: Any] {
        var params = params
        if let sessionId, !sessionId.isEmpty {
            params["sessionId"] = sessionId
        }
        do {
            return (try await performActionRaw(method: method, params: params, sessionId: sessionId) as? [String: Any]) ?? ["success": false]
        } catch {
            return ["success": false, "error": error.localizedDescription]
        }
    }
}
