import Foundation

extension MokunAPIService {
    /// The same params as `listMcpServers`: `installed` answers for that scope.
    func listMcpConnectorCatalog() async throws -> [McpConnectorCatalogEntry] {
        let (root, appLevel) = await MainActor.run { (projectScopeRoot, projectScopeIsApp) }
        guard let result = try await performActionRaw(
            method: "listMcpConnectorCatalog", params: Self.scoped([:], root: root, appLevel: appLevel, write: false)
        ) as? [String: Any] else {
            return []
        }
        return try McpConnectorCatalogEntry.decodeList(fromIpcResult: result)
    }
}
