// Models/MokunModels+IPC.swift
// IPC request/response envelope models, split out of MokunModels.swift.

import Foundation

// MARK: - IPC Models

// Helper for encoding any codable
struct AnyCodable: Codable {
    let value: Any
    
    init(_ value: Any) {
        self.value = value
    }
    
    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let boolValue = try? container.decode(Bool.self) {
            value = boolValue
        } else if let intValue = try? container.decode(Int.self) {
            // NSNumber, like JSONSerialization: a reader's `as? Int` and `as? Double` both work on a whole number.
            value = NSNumber(value: intValue)
        } else if let doubleValue = try? container.decode(Double.self) {
            value = NSNumber(value: doubleValue)
        } else if let stringValue = try? container.decode(String.self) {
            value = stringValue
        } else if let arrayValue = try? container.decode([AnyCodable].self) {
            value = arrayValue.map { $0.value }
        } else if let dictValue = try? container.decode([String: AnyCodable].self) {
            value = dictValue.mapValues { $0.value }
        } else if container.decodeNil() {
            value = NSNull()
        } else {
            value = NSNull()
        }
    }
    
    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch value {
        case let number as NSNumber:
            if CFGetTypeID(number) == CFBooleanGetTypeID() {
                try container.encode(number.boolValue)
            } else if Double(number.int64Value) == number.doubleValue {
                try container.encode(number.int64Value)
            } else {
                try container.encode(number.doubleValue)
            }
        case let stringValue as String:
            try container.encode(stringValue)
        case let arrayValue as [Any]:
            try container.encode(arrayValue.map { AnyCodable($0) })
        case let dictValue as [String: Any]:
            try container.encode(dictValue.mapValues { AnyCodable($0) })
        case is NSNull:
            try container.encodeNil()
        default:
            throw EncodingError.invalidValue(value, .init(codingPath: encoder.codingPath, debugDescription: "Not a JSON value"))
        }
    }
}

struct IpcResponse: Codable {
    let id: String
    let result: AnyCodable?
    let error: IpcError?
}

/// Decode Codable values from an AnyCodable-unwrapped IPC payload.
/// Arrays arrive as `[Any]` and do **not** cast to `[[String: Any]]` — that
/// silent miss is why `fetchOlderMessages` never prepended (MCP `decodeList`
/// is the same class). Round-trip through JSONSerialization instead.
enum IpcJSON {
    static func decode<T: Decodable>(_ value: Any, decoder: JSONDecoder = JSONDecoder()) throws -> T {
        guard JSONSerialization.isValidJSONObject(value)
                || value is [Any]
                || value is [String: Any] else {
            throw DecodingError.dataCorrupted(
                .init(codingPath: [], debugDescription: "IPC value is not a JSON object or array")
            )
        }
        let data = try JSONSerialization.data(withJSONObject: value)
        return try decoder.decode(T.self, from: data)
    }
}

struct IpcError: Codable {
    let code: Int
    let message: String
    /// Machine-readable cause (`unknown_action`, `session_not_open`); absent from an older runtime.
    var reason: String? = nil
}

/// Folder index progress — the runtime-owned scalar (`folderIndexProgress`)
/// the composer chip and popover render as-is (never re-derived client-side).
struct FolderIndexProgress: Codable, Hashable {
    struct StageCount: Codable, Hashable {
        let done: Int
        let total: Int
    }
    struct Stages: Codable, Hashable {
        let scanning: StageCount
        let extracting: StageCount
        let ocr: StageCount
        let embedding: StageCount
    }
    /// Structured "why is this slow" facts; copy is built client-side.
    struct Reason: Codable, Hashable {
        let kind: String
        let files: Int?
        let pages: Int?
        let secPerPage: Double?
        let bytes: Int?
    }
    struct Errors: Codable, Hashable {
        let count: Int
        let first: [String]
    }
    /// Measured time per stage (ms); absent from older runtimes.
    struct Durations: Codable, Hashable {
        let scanning: Double
        let extracting: Double
        let ocr: Double
        let embedding: Double
        /// Embedding model start, measured apart from `embedding`; absent from older runtimes.
        let modelLoad: Double?
    }
    /// What the pass left out on purpose; absent from older runtimes.
    struct Skipped: Codable, Hashable {
        /// Online-only placeholders: never downloaded, so never indexed.
        var cloudOnlyFiles: Int = 0
        var cloudOnlyBytes: Int = 0
        /// More admissible files than the index takes (`maxFiles`).
        var limitReached: Bool = false
        var maxFiles: Int = 0

        init() {}

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            cloudOnlyFiles = try c.decodeIfPresent(Int.self, forKey: .cloudOnlyFiles) ?? 0
            cloudOnlyBytes = try c.decodeIfPresent(Int.self, forKey: .cloudOnlyBytes) ?? 0
            limitReached = try c.decodeIfPresent(Bool.self, forKey: .limitReached) ?? false
            maxFiles = try c.decodeIfPresent(Int.self, forKey: .maxFiles) ?? 0
        }
    }
    /// idle | scanning | extracting | embedding | ready | paused | error
    let stage: String
    let stages: Stages
    let currentFile: String?
    let searchableFiles: Int
    let totalFiles: Int
    let etaSeconds: Int?
    let reason: Reason?
    let errors: Errors
    /// Files read with a limitation (embedded objects not opened); absent from older runtimes.
    var partial: Errors? = nil
    var durationsMs: Durations? = nil
    var skipped: Skipped? = nil
    let startedAt: Double?
    let updatedAt: Double

    var isIndexing: Bool { stage == "scanning" || stage == "extracting" || stage == "embedding" }
    var fraction: Double {
        totalFiles > 0 ? min(1, Double(stages.extracting.done) / Double(totalFiles)) : (stage == "ready" ? 1 : 0)
    }
}

/// A checked model a live provider listing proves gone — the runtime-owned
/// entry of `unavailableModels` (full state snapshots only; no patch key). The
/// model pickers omit it; the checked setting itself is untouched.
struct UnavailableModelRef: Codable, Hashable {
    let provider: String
    let model: String
}

/// One entry of the runtime's chat-picker list (`modelChoices` of the state snapshot): a checked model with the
/// display name of its provider. The runtime owns order and hiding; the picker renders it as sent.
struct WireModelChoice: Codable, Hashable {
    let provider: String
    let providerLabel: String
    let model: String
    /// Optional facts the runtime knows (absent from older runtimes): a readable name when it differs from the id,
    /// the context window actually served, "local" | "hosted", and whether the provider's listing says it is loaded.
    var displayName: String? = nil
    var contextTokens: Int? = nil
    var hosting: String? = nil
    var loaded: Bool? = nil
    /// Why the provider's credential keeps this checked model out of use (`needsKey`, `keyRejected`, `signInExpired`); nil = usable.
    var paused: String? = nil
}

/// Model-catalog reachability of one provider — the runtime-owned row of
/// `providerCatalogStatus` (a state snapshot field and a patch key). The
/// Providers pane and the composer's model pill render it as-is.
struct ProviderCatalogStatusRow: Codable, Hashable, Identifiable {
    /// An unknown future state reads as `unchecked` instead of dropping the row.
    enum State: String, Codable, Hashable {
        case ok, stale, unreachable, unchecked

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = State(rawValue: raw) ?? .unchecked
        }
    }

    let provider: String
    let isDefault: Bool
    let state: State
    let modelCount: Int
    /// Epoch ms of the last successful live listing.
    let catalogFetchedAt: Double?
    /// Epoch ms of the last attempt, successful or not.
    let lastCheckedAt: Double?
    let lastError: String?
    /// Epoch ms before which no automatic retry runs.
    let nextRetryAt: Double?

    var id: String { provider }

    var catalogFetchedDate: Date? {
        catalogFetchedAt.map { Date(timeIntervalSince1970: $0 / 1_000) }
    }
}
