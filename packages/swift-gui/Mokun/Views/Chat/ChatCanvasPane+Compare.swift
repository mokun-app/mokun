import SwiftUI

// "Compare with the running app" in the Canvas: the "…" menu's row and the panel that takes the page's
// place while it is open. The page's kind decides who has it (`pageKinds`: a code mockup); the comparison
// itself is the runtime's (`compareMockupWithApp`, `CanvasCompareModel`).
extension ChatCanvasPane {
    /// The pinned page has the comparison and shows as a page.
    var offersCompare: Bool {
        showsPage && !showingSource && !showingChanges && MokunPageKind.has(pageKind, .compare)
    }

    func openCompare(for artifact: InspectorArtifact) {
        compare.open(
            page: artifact.path, workspaceRoot: apiService.scope?.workspaceRoot, sessionId: sessionId, recents: apiService)
    }

    /// The "…" menu's row.
    func compareRow(for artifact: InspectorArtifact) -> some View {
        Button {
            openCompare(for: artifact)
        } label: {
            Label(MokunAction.designCompareWithApp.label, systemImage: MokunAction.designCompareWithApp.symbol)
        }
    }

    /// The panel over the page, at the device the Canvas shows the page at.
    func comparePanel() -> some View {
        CanvasCompareView(
            model: compare,
            onCompare: { confirmedHost in
                guard let sessionId, let ref = pageFacts?.ref else { return }
                let device = canvasStore.device(for: sessionId)
                Task {
                    await compare.compare(
                        ref: ref, device: device, confirmedHost: confirmedHost, sessionId: sessionId,
                        client: apiService)
                }
            },
            onClose: { compare.close() })
    }
}
