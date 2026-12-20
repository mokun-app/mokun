import Foundation

extension MokunAPIService {
    /// Read a `.mcpb` bundle on this Mac without installing anything.
    func previewMcpBundle(archivePath: String) async throws -> McpBundlePreview {
        guard let result = try await performActionRaw(
            method: "previewMcpBundle",
            params: ["archivePath": archivePath]
        ) else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as McpBundlePreview
    }

    /// Install the previewed bundle (same digest) and add its server; `saveGlobal`
    /// mirrors the add panel's scope switch.
    func installMcpBundle(
        archivePath: String,
        expectedDigest: String,
        userConfig: [String: Any],
        saveGlobal: Bool
    ) async throws {
        let (root, appLevel) = await MainActor.run { (projectScopeRoot, projectScopeIsApp) }
        var params: [String: Any] = [
            "archivePath": archivePath,
            "expectedDigest": expectedDigest,
            "userConfig": userConfig,
            "waitForAttach": false
        ]
        if saveGlobal {
            params["scope"] = "global"
        } else {
            params = Self.scoped(params, root: root, appLevel: appLevel, write: true)
        }
        _ = try await performActionRaw(method: "installMcpBundle", params: params)
    }
}
