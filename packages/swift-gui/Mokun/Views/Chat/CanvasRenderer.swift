import MokunGUIKit
import Foundation

extension CanvasRenderer {
    /// Header subtitle for a pinned file.
    static func kindLabel(path: String) -> String {
        switch resolve(path: path) {
        case .html: return String(localized: "HTML page")
        case .markdown: return "Markdown"
        case .table: return String(localized: "Table")
        case .notebook: return String(localized: "Notebook")
        default: return InspectorArtifact.Kind.forExtension(URL(fileURLWithPath: path).pathExtension).label
        }
    }
}
