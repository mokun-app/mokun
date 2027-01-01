import SwiftUI

/// The sheet about the connectors the open project declares: start some, block some or decide later.
extension ContentView {
    var mcpTrustSheet: some View {
        McpProjectTrustDialogView(
            servers: mcpProjectTrust.pendingServers,
            isMutating: mcpProjectTrust.isMutating,
            mutationError: mcpProjectTrust.mutationError,
            onStart: { decideMcpTrust(.start, for: $0) },
            onBlock: { decideMcpTrust(.block, for: $0) },
            onNotNow: { mcpProjectTrust.dismiss(workspaceRoot: apiService.scope?.workspaceRoot) }
        )
    }

    private func decideMcpTrust(_ decision: McpProjectTrustViewModel.Decision, for servers: [PendingMcpServerInfo]) {
        mcpProjectTrust.decide(
            decision,
            for: servers,
            apiService: apiService,
            workspaceRoot: apiService.scope?.workspaceRoot
        )
    }

    var mcpTrustSheetBinding: Binding<Bool> {
        Binding(
            get: { mcpProjectTrust.isPresented },
            set: { if !$0 { mcpProjectTrust.dismiss(workspaceRoot: apiService.scope?.workspaceRoot) } }
        )
    }

    func refreshMcpProjectTrust() {
        mcpProjectTrust.refresh(apiService: apiService, workspaceRoot: apiService.scope?.workspaceRoot)
    }
}
