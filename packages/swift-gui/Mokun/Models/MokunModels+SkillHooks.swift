import Foundation

/// One skill-hook approval from `listSkillHookTrust` (runtime `SkillHookApproval`):
/// the user allowed this skill's hooks in the open project for exactly the
/// package version `trustHash` names.
struct SkillHookApproval: Codable, Identifiable, Equatable {
    let skillId: String
    /// `sha256:<hex>` over the package path, hooks block and content digest.
    let trustHash: String
    /// Package path recorded with the snapshot; absent before a snapshot exists.
    let sourceDir: String?

    var id: String { skillId }

    /// First 12 hex digits — enough to tell two approved versions apart.
    var shortHash: String {
        let hex = trustHash.hasPrefix("sha256:") ? String(trustHash.dropFirst("sha256:".count)) : trustHash
        return String(hex.prefix(12))
    }

    /// `listSkillHookTrust` returns a bare array; tolerate an `{ approvals: [...] }` envelope.
    static func decodeList(from result: Any?) throws -> [SkillHookApproval] {
        let rows: Any
        if let array = result as? [Any] {
            rows = array
        } else if let object = result as? [String: Any], let approvals = object["approvals"] as? [Any] {
            rows = approvals
        } else if result == nil {
            return []
        } else {
            throw APIError.decodingError
        }
        let data = try JSONSerialization.data(withJSONObject: rows)
        return try JSONDecoder().decode([SkillHookApproval].self, from: data)
    }
}

/// The two skill-hook trust routes the Settings pane needs — a seam so the
/// revoke flow is testable without a live runtime.
@MainActor
protocol SkillHookTrustClient: AnyObject {
    var isConnected: Bool { get }
    func listSkillHookTrust() async throws -> [SkillHookApproval]
    func revokeSkillHookTrust(skillId: String) async throws -> Bool
}

extension MokunAPIService: SkillHookTrustClient {}
