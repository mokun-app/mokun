import Foundation

/// An answer to one `user_config` question of an `.mcpb` bundle.
enum McpBundleValue: Equatable {
    case text(String)
    case number(Double)
    case flag(Bool)
    case list([String])

    var wireValue: Any {
        switch self {
        case .text(let value): return value
        case .number(let value): return value
        case .flag(let value): return value
        case .list(let value): return value
        }
    }
}

extension McpBundleValue: Decodable {
    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let flag = try? container.decode(Bool.self) {
            self = .flag(flag)
        } else if let number = try? container.decode(Double.self) {
            self = .number(number)
        } else if let list = try? container.decode([String].self) {
            self = .list(list)
        } else {
            self = .text(try container.decode(String.self))
        }
    }
}

/// One question the bundle asks before it can run (runtime `McpbPreviewField`).
struct McpBundleField: Decodable, Equatable, Identifiable {
    let key: String
    /// "string" | "number" | "boolean" | "directory" | "file"
    let type: String
    let title: String
    let description: String?
    let required: Bool
    let sensitive: Bool
    let multiple: Bool
    let `default`: McpBundleValue?
    let min: Double?
    let max: Double?

    var id: String { key }
    var isPath: Bool { type == "directory" || type == "file" }
}

struct McpBundleTool: Decodable, Equatable {
    let name: String
    let description: String?
}

/// `previewMcpBundle`: what the bundle is and what it asks, pinned to the archive digest.
struct McpBundlePreview: Decodable, Equatable {
    let digest: String
    let name: String
    let displayName: String
    let version: String
    let description: String
    let author: String?
    let serverType: String
    let userConfig: [McpBundleField]
    let tools: [McpBundleTool]
    let signed: Bool
    let incompatibility: String?
    let installed: Bool
}
