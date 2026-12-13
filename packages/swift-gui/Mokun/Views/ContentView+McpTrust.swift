import SwiftUI

/// The project-trust sheet for an MCP server the open project declares: trust, block or decide later.
extension ContentView {
    @ViewBuilder
    func mcpTrustSheet(for server: PendingMcpServerInfo) -> some View {
        McpProjectTrustDialogView(
            server: server,
            isMutating: mcpProjectTrust.isMutating,
            mutationError: mcpProjectTrust.mutationError,
            onTrust: {
                mcpProjectTrust.trust(
                    server: server,
                    apiService: apiService,
                    appState: appState,
                    workspaceRoot: apiService.scope?.workspaceRoot
                )
            },
            onBlock: {
                mcpProjectTrust.block(
                    server: server,
                    apiService: apiService,
                    appState: appState,
                    workspaceRoot: apiService.scope?.workspaceRoot
                )
            },
            onNotNow: {
                mcpProjectTrust.dismissPresented(workspaceRoot: apiService.scope?.workspaceRoot)
            }
        )
    }

    var mcpTrustSheetBinding: Binding<PendingMcpServerInfo?> {
        Binding(
            get: { mcpProjectTrust.presentedServer },
            set: { newValue in
                if newValue == nil {
                    mcpProjectTrust.dismissPresented(workspaceRoot: apiService.scope?.workspaceRoot)
                } else if let newValue {
                    mcpProjectTrust.present(newValue)
                }
            }
        )
    }

    func refreshMcpProjectTrust() {
        mcpProjectTrust.refresh(
            apiService: apiService,
            workspaceRoot: apiService.scope?.workspaceRoot,
            autoPresent: true
        )
    }
}
