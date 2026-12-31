import Foundation

/// Where an in-app local file link goes. Pure so the routing is testable; the
/// app shell applies it with its stores. The runtime only links files inside
/// the workspace and the chat's granted folders.
enum LocalFileLinkRoute: Equatable {
    /// Code mode: a file under the workspace opens in the editor (it shows
    /// images, binaries and previews itself).
    case editor(workspaceRoot: String, relativePath: String, lines: ClosedRange<Int>?)
    /// An HTML page opens in the Canvas: any in chat mode, a design mockup
    /// (`.mokun/mockups/`) of the workspace in code mode.
    case canvas(path: String)
    /// Everything else keeps the default handling.
    case system

    static let canvasExtensions: Set<String> = ["html", "htm"]

    static func decide(
        file: URL,
        lines: ClosedRange<Int>?,
        surfaceMode: MokunSurfaceMode,
        workspaceRoot: String?
    ) -> LocalFileLinkRoute {
        let path = file.standardizedFileURL.path
        switch surfaceMode {
        case .code:
            guard let root = workspaceRoot?.trimmingCharacters(in: .whitespacesAndNewlines), !root.isEmpty,
                  let relative = DiffApplyPlane.relativePathForEditor(filePath: path, workspaceRoot: root),
                  !relative.hasPrefix("/"), !relative.hasPrefix("..")
            else { return .system }
            if CodeCanvasPage.isMockup(path: path) { return .canvas(path: path) }
            return .editor(workspaceRoot: root, relativePath: relative, lines: lines)
        case .chat:
            return canvasExtensions.contains(file.pathExtension.lowercased()) ? .canvas(path: path) : .system
        }
    }
}
