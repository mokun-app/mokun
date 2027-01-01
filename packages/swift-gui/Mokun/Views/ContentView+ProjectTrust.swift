import SwiftUI

/// The sheet about what the open project wants to start: allow some, block some or decide later.
extension ContentView {
    var projectTrustSheet: some View {
        ProjectTrustDialogView(
            projectName: appState.surfaceMode == .code ? apiService.scope.map { URL(filePath: $0.workspaceRoot).lastPathComponent } : nil,
            waiting: projectTrust.waiting,
            found: projectTrust.found,
            isMutating: projectTrust.isMutating,
            mutationError: projectTrust.mutationError,
            onStart: { decideProjectTrust(.start, for: $0) },
            onBlock: { decideProjectTrust(.block, for: $0) },
            onLater: { projectTrust.dismiss(workspaceRoot: apiService.scope?.workspaceRoot) }
        )
    }

    private func decideProjectTrust(_ decision: ProjectTrustViewModel.Decision, for choice: ProjectTrustChoice) {
        projectTrust.decide(
            decision,
            for: choice,
            apiService: apiService,
            workspaceRoot: apiService.scope?.workspaceRoot
        )
    }

    var projectTrustSheetBinding: Binding<Bool> {
        Binding(
            get: { projectTrust.isPresented },
            set: { if !$0 { projectTrust.dismiss(workspaceRoot: apiService.scope?.workspaceRoot) } }
        )
    }

    func refreshProjectTrust() {
        projectTrust.refresh(apiService: apiService, workspaceRoot: apiService.scope?.workspaceRoot)
    }
}
