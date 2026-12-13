// Models/MokunModels+SkillRegistry.swift
// Skill state and skill registry models, split out of MokunModels+Settings.swift.

import Foundation

struct SkillState: Codable, Identifiable {
    let id: String
    let name: String
    let description: String
    let slashCommand: String?
    let source: String?
    let mode: String?
    let priority: String?
}

struct InstalledSkillSummary: Codable, Hashable {
    let skillId: String
    let skillName: String
    let installPath: String
}

struct SkippedSkill: Codable, Hashable {
    let path: String
    let error: String
}

/// An installed skill whose id an already-discovered skill also claims.
struct SkillIdCollision: Codable, Hashable {
    let skillId: String
    let installPath: String
    let existingPath: String
}

struct SkillInstallResult: Codable {
    let success: Bool
    let skillId: String?
    let skillName: String?
    let installPath: String?
    let scope: String?
    let installedSkills: [InstalledSkillSummary]?
    let skippedSkills: [SkippedSkill]?
    let idCollisions: [SkillIdCollision]?
    let error: String?

    var installNotice: String? {
        SkillInstallNotice.text(installed: installedSkills, skipped: skippedSkills, collisions: idCollisions)
    }
}

/// The part of an install result a plain "installed" toast would hide:
/// skills the runtime left out of a multi-skill package and ids that now
/// shadow (or are shadowed by) an already-discovered skill.
enum SkillInstallNotice {
    static func text(
        installed: [InstalledSkillSummary]?,
        skipped: [SkippedSkill]?,
        collisions: [SkillIdCollision]?
    ) -> String? {
        var parts: [String] = []
        if let skipped, !skipped.isEmpty {
            let count = installed?.count ?? 0
            let detail = skipped.map { "\($0.path): \($0.error)" }.joined(separator: "; ")
            parts.append(String(localized: "\(count) installed, \(skipped.count) skipped — \(detail)"))
        }
        if let collisions, !collisions.isEmpty {
            let ids = collisions.map(\.skillId).joined(separator: ", ")
            parts.append(String(localized: "Id already provided by another skill: \(ids). Only one of them is used."))
        }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }
}

struct SkillDetail: Codable {
    let id: String
    let name: String
    let description: String
    let content: String
    let slashCommand: String?
    let source: String?
    let mode: String?
    let priority: String?
    let sourceDir: String?
    let filePath: String?
    let references: [String]?
}

struct SkillFileNode: Codable, Identifiable {
    let name: String
    let relativePath: String
    let isDirectory: Bool
    let size: Int?
    let children: [SkillFileNode]?
    var id: String { relativePath }
}

struct SkillFileContent: Codable {
    let relativePath: String
    let content: String?
    let isBinary: Bool
    let size: Int
    let truncated: Bool
}

struct SkillExportResult: Codable {
    let success: Bool
    let outputPath: String?
    let fileName: String?
    let error: String?
}

struct RegistrySkillSummary: Codable, Identifiable {
    let provider: String
    let id: String
    let namespace: String
    let slug: String
    let qualifiedName: String
    let displayName: String
    let description: String
    let categories: [String]
    let servers: [String]
    let gitUrl: String?
    let verified: Bool
    let externalStars: Int?
    let totalActivations: Int?
    let qualityScore: Double?
    let webUrl: String
}

struct RegistrySkillDetail: Codable {
    let provider: String
    let id: String
    let namespace: String
    let slug: String
    let qualifiedName: String
    let displayName: String
    let description: String
    let categories: [String]
    let servers: [String]
    let gitUrl: String?
    let verified: Bool
    let externalStars: Int?
    let totalActivations: Int?
    let qualityScore: Double?
    let webUrl: String
    let prompt: String?
    let uniqueUsers: Int?
    let createdAt: String
}

struct RegistrySearchResult: Codable {
    let skills: [RegistrySkillSummary]
    let pagination: RegistryPagination

    private enum CodingKeys: String, CodingKey { case skills, pagination }

    /// A third-party record the client cannot read drops out; the other results stay.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        skills = c.decodeLossy(RegistrySkillSummary.self, forKey: .skills)
        pagination = try c.decode(RegistryPagination.self, forKey: .pagination)
    }
}

struct RegistryPagination: Codable {
    let currentPage: Int
    let pageSize: Int
    let totalPages: Int
    let totalCount: Int
}

struct SkillInstallReviewFinding: Codable, Identifiable {
    let severity: String
    let code: String
    let message: String
    let path: String?
    var id: String { "\(code)-\(path ?? message)" }
}

struct SkillInstallReview: Codable {
    let findings: [SkillInstallReviewFinding]
    let hasScripts: Bool
    let hasDangerousPatterns: Bool
    let fileCount: Int
}

struct RegistryInstallResult: Codable {
    let success: Bool
    let skillId: String?
    let skillName: String?
    let installPath: String?
    let scope: String?
    let installedSkills: [InstalledSkillSummary]?
    let idCollisions: [SkillIdCollision]?
    let review: SkillInstallReview?
    let error: String?

    var installNotice: String? {
        SkillInstallNotice.text(installed: installedSkills, skipped: nil, collisions: idCollisions)
    }
}
