import Foundation

/// The editor never writes files itself — it asks the runtime, which owns the
/// sandbox check and the `/rewind` checkpoint. Injected so tests can drive the
/// store without a live runtime.
@MainActor
protocol WorkspaceFileWriting {
    func writeWorkspaceFile(
        path: String,
        in folder: String,
        content: String,
        expectedModifiedAtMs: Double?,
        expectedContent: String?,
        force: Bool
    ) async throws -> MokunAPIService.WorkspaceFileWriteResult
}

extension MokunAPIService: WorkspaceFileWriting {}
