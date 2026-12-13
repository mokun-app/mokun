import SwiftUI

/// A file of the chat Overview as one panel list row (`MokunListRow`): a neutral kind tile, the name over
/// "kind · size", and the file's state as a quiet tag on the trailing edge. Every action of the tile stays:
/// open, the context menu, Save to project / Delete.
struct ArtifactFileRow: View {
    let artifact: InspectorArtifact
    let badge: String?
    var keepAction: ArtifactKeepAction? = nil
    /// The chat the file belongs to; with the runtime's `canOpenInDesign` it adds "Open in Design".
    var designSessionId: String? = nil
    let action: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var sizeLabel = ""

    var body: some View {
        MokunListRow(tile: .listRow(systemImage: artifact.kind.icon), title: artifact.displayName, detail: detail, action: action) {
            if let badge {
                MokunChip(size: .compact) { Text(verbatim: badge) }.fixedSize()
            } else if artifact.isKept {
                MokunChip(size: .compact) { Text(verbatim: (keepAction?.target ?? .project).stateTitle) }.fixedSize()
            } else if artifact.inContext {
                MokunChip(size: .compact) { Text("In context") }.fixedSize()
            }
        }
        .help(artifact.friendlyPath)
        .accessibilityLabel("\(artifact.displayName), \(artifact.kind.label)")
        .mokunContextMenu {
            ArtifactFileMenu(artifact: artifact, designSessionId: designSessionId, keepAction: keepAction)
        }
        .task(id: "\(artifact.id)|\(apiService.workspace.filesRevision)") {
            let url = artifact.url
            sizeLabel = await Task.detached { InspectorArtifact.sizeLabel(of: url) }.value
        }
    }

    private var detail: String {
        sizeLabel.isEmpty ? artifact.kind.label : "\(artifact.kind.label) · \(sizeLabel)"
    }
}
