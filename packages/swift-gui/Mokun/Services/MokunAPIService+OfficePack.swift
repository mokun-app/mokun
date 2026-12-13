import Foundation

/// The optional Office rendering pack (LibreOffice, runtime-managed download).
struct OfficePackStatus: Decodable, Equatable, Sendable {
    let supported: Bool
    let installed: Bool
    let version: String
    let downloadBytes: Int
    let diskBytes: Int
    let installing: Bool
    /// A LibreOffice outside the pack that rendering uses.
    let systemSoffice: String?
    let received: Int?
    let total: Int?
    let error: String?
}

/// The settings port. Injected so the model is testable without IPC.
@MainActor
protocol OfficePackManaging: AnyObject {
    func officeRenderingPack() async throws -> OfficePackStatus
    func installOfficeRenderingPack() async throws -> OfficePackStatus
    func removeOfficeRenderingPack() async throws -> OfficePackStatus
}

extension MokunAPIService: OfficePackManaging {
    private func officePackCall(_ method: String) async throws -> OfficePackStatus {
        let raw = try await performActionRaw(method: method, params: [:])
        return try IpcJSON.decode(raw ?? [:], decoder: decoder) as OfficePackStatus
    }

    func officeRenderingPack() async throws -> OfficePackStatus { try await officePackCall("getOfficeRenderingPack") }
    func installOfficeRenderingPack() async throws -> OfficePackStatus { try await officePackCall("installOfficeRenderingPack") }
    func removeOfficeRenderingPack() async throws -> OfficePackStatus { try await officePackCall("removeOfficeRenderingPack") }
}
