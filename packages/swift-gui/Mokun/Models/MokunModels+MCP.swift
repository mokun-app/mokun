// Models/MokunModels+MCP.swift
// MCP server models (list, tools, pending project-trust gate), split out of MokunModels+Settings.swift.

import Foundation

// MARK: - MCP Servers (returned by listMcpServers / listPendingMcpServers IPC calls)

struct McpServerToolInfo: Codable, Identifiable, Hashable {
    let name: String
    let description: String
    var enabled: Bool
    var id: String { name }

    init(name: String, description: String, enabled: Bool) {
        self.name = name
        self.description = description
        self.enabled = enabled
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decode(String.self, forKey: .name)
        description = try container.decodeIfPresent(String.self, forKey: .description) ?? ""
        if let flag = try container.decodeIfPresent(Bool.self, forKey: .enabled) {
            enabled = flag
        } else if let flag = try container.decodeIfPresent(Int.self, forKey: .enabled) {
            enabled = flag != 0
        } else {
            enabled = true
        }
    }
}

struct McpServerListResult: Decodable {
    let servers: [McpServerInfo]

    private enum CodingKeys: String, CodingKey { case servers }

    init(from decoder: Decoder) throws {
        servers = try decoder.container(keyedBy: CodingKeys.self).decodeLossy(McpServerInfo.self, forKey: .servers)
    }
}

/// Presentation scalars of a `probeMcpServer` report (runtime `mcp-preflight-summary.ts`).
/// Rendered verbatim — the client never re-derives copy from the structured report.
struct McpProbeSummary: Decodable, Equatable {
    let headline: String
    /// "ok" | "attention" | "error"
    let tone: String
    let lines: [String]

    static func decode(fromIpcResult result: [String: Any]) throws -> McpProbeSummary {
        guard let summary = result["summary"],
              JSONSerialization.isValidJSONObject(["summary": summary]) else {
            throw APIError.decodingError
        }
        let data = try JSONSerialization.data(withJSONObject: summary)
        return try JSONDecoder().decode(McpProbeSummary.self, from: data)
    }
}

struct McpConnectorCatalogResult: Decodable {
    let connectors: [McpConnectorCatalogEntry]
}

/// Curated MCP recipe from `listMcpConnectorCatalog`. Connect writes mcp.json;
/// it does not pin tools on a chat prefix.
struct McpConnectorCatalogEntry: Codable, Identifiable, Equatable, Hashable {
    let id: String
    let name: String
    let title: String
    let subtitle: String
    let vendor: String
    let kind: String
    let auth: String
    let systemImage: String
    let docsUrl: String
    let defaultScope: String
    let json: String
    let iconSvg: String

    var isOAuthRemote: Bool { kind == "remote" && auth == "oauth" }
    var savesGlobally: Bool { defaultScope == "global" }

    var mcpServerNames: [String] {
        guard let data = json.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let servers = root["mcpServers"] as? [String: Any] else {
            return []
        }
        return Array(servers.keys).sorted()
    }

    var httpUrl: String? {
        guard let data = json.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let servers = root["mcpServers"] as? [String: Any],
              let key = servers[name] != nil ? name : servers.keys.sorted().first,
              let server = servers[key] as? [String: Any],
              let url = server["url"] as? String else {
            return nil
        }
        return url
    }

    static func decodeList(fromIpcResult result: [String: Any]) throws -> [McpConnectorCatalogEntry] {
        let payload: Any
        if JSONSerialization.isValidJSONObject(result) {
            payload = result
        } else if let connectors = result["connectors"],
                  JSONSerialization.isValidJSONObject(["connectors": connectors]) {
            payload = ["connectors": connectors]
        } else {
            return []
        }
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try JSONDecoder().decode(McpConnectorCatalogResult.self, from: data).connectors
    }

    static func normalizeMcpUrl(_ raw: String?) -> String? {
        guard var value = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              !value.isEmpty else { return nil }
        if value.hasSuffix("/") { value.removeLast() }
        return value.lowercased()
    }

    static func isInstalled(
        _ entry: McpConnectorCatalogEntry,
        among servers: [McpServerInfo]
    ) -> Bool {
        let want = normalizeMcpUrl(entry.httpUrl)
        return servers.contains {
            $0.name == entry.name && normalizeMcpUrl($0.url) == want
        }
    }

    static func isInstalled(
        _ entry: McpConnectorCatalogEntry,
        among names: [String]
    ) -> Bool {
        names.contains(entry.name)
    }
}

struct McpServerInfo: Codable, Identifiable {
    let name: String
    let transport: String
    var enabled: Bool
    let command: String?
    let args: [String]?
    let url: String?
    let env: [String: String]?
    let headers: [String: String]?
    let timeoutMs: Int?
    /// "global" = lives in ~/Library/Application Support/mokun/mcp.json
    /// "project" = lives in <workspace>/.mokun/mcp.json
    let scope: String?
    /// Mokun-shipped server: toggleable, not removable or editable.
    let bundled: Bool?
    /// Bundled servers may be limited to "code" and/or "chat".
    let surfaces: [String]?
    /// Live tools from the connected server, with the user's per-tool enable flag.
    var tools: [McpServerToolInfo]? = nil
    /// Raw tool names hidden from the model.
    var disabledTools: [String]? = nil
    /// True when the live bridge listed at least one tool for this server.
    var connected: Bool? = nil
    /// Stdio server starts in the project folder (`startInProject` in the user's mcp.json).
    var startInProject: Bool? = nil
    /// A stored sign-in cannot be used and nobody asked for a new one; only the user's reconnect opens the browser.
    var needsSignIn: Bool? = nil
    /// Why: `not_signed_in`, `token_rejected` or `key_store_locked`.
    var signInReason: String? = nil
    /// Why an enabled server is not connected (runtime health record); runtime output, shown verbatim.
    var connectError: String? = nil
    /// Inside a project: false iff this project switched the server off. Absent at app scope (on).
    var projectEnabled: Bool? = nil
    /// A project server read from another tool's file (`sourcePath`, relative to the project): switchable, not editable.
    var readOnly: Bool? = nil
    var sourcePath: String? = nil
    /// A project server that launches what a switched-off app server launches: the app's switch holds it off.
    var offInApp: Bool? = nil

    /// Enabled, but the live bridge lists nothing and no sign-in is pending — the one state a reconnect can fix.
    var needsReconnect: Bool { enabled && connected == false && needsSignIn != true }

    /// The reason a row that needs a reconnect gives for being down; nil when the runtime named none.
    var connectFailure: String? { needsReconnect ? connectError : nil }

    /// The one quiet status of a connector that needs a sign-in; nil for every other row.
    var signInStatus: String? {
        guard needsSignIn == true else { return nil }
        return signInReason == "key_store_locked"
            ? String(localized: "Saved sign-in unavailable")
            : String(localized: "Needs sign-in")
    }

    var id: String { name }
    var isGlobal: Bool { scope == "global" }
    var isBundled: Bool { bundled == true }
    var isCodeOnlyBundled: Bool {
        guard isBundled, let surfaces, !surfaces.isEmpty else { return false }
        return surfaces == ["code"]
    }

    enum CodingKeys: String, CodingKey {
        case name, transport, enabled, command, args, url, env, headers, timeoutMs, scope, bundled, surfaces, tools, disabledTools, connected, startInProject, needsSignIn, signInReason, connectError, projectEnabled, readOnly, sourcePath, offInApp
    }

    /// Decode `listMcpServers` through JSONSerialization so nested `tools`
    /// survive the AnyCodable IPC envelope (`[Any]` does not cast to `[[String: Any]]`).
    static func decodeList(fromIpcResult result: [String: Any]) throws -> [McpServerInfo] {
        let payload: Any
        if JSONSerialization.isValidJSONObject(result) {
            payload = result
        } else if let servers = result["servers"], JSONSerialization.isValidJSONObject(["servers": servers]) {
            payload = ["servers": servers]
        } else {
            return []
        }
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try JSONDecoder().decode(McpServerListResult.self, from: data).servers
    }

    var editableJSON: String {
        var payload: [String: Any] = [
            "name": name,
            "transport": transport,
            "enabled": enabled,
            "timeoutMs": timeoutMs ?? 30000
        ]
        if let command { payload["command"] = command }
        if let args, !args.isEmpty { payload["args"] = args }
        if let url { payload["url"] = url }
        if let env, !env.isEmpty { payload["env"] = env }
        if let headers, !headers.isEmpty { payload["headers"] = headers }
        if let disabledTools, !disabledTools.isEmpty { payload["disabledTools"] = disabledTools }
        if startInProject == true { payload["startInProject"] = true }

        guard JSONSerialization.isValidJSONObject(payload),
              let data = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]),
              let json = String(data: data, encoding: .utf8) else {
            return "{\n  \"name\": \"\(name)\"\n}"
        }
        return json
    }
}

struct PendingMcpServerListResult: Decodable {
    let pending: [PendingMcpServerInfo]
}

/// Repo-sourced MCP server withheld until the user trusts it (runtime project-trust gate).
struct PendingMcpServerInfo: Codable, Identifiable, Hashable {
    let name: String
    let transport: String
    let commandSummary: String
    let sourceKind: String
    let sourcePath: String
    let command: String?
    let args: [String]?
    let url: String?
    /// A global server of this name launches differently; it keeps running until this one is trusted.
    let replacesGlobal: Bool
    /// Named like a built-in server: it can only be blocked, never trusted.
    let reservedName: Bool
    /// Echoed on trust so the runtime approves only the launch this dialog showed.
    let launchDigest: String?

    var id: String { name }

    var isFragmentSource: Bool { sourceKind == "fragment" }

    var sourceKindLabel: String {
        isFragmentSource ? String(localized: "Config fragment") : String(localized: "Project config")
    }

    var transportLabel: String {
        switch transport {
        case "stdio":
            return String(localized: "Local (stdio)")
        case "streamable-http", "sse":
            return String(localized: "Remote (HTTP)")
        default:
            return String(localized: "Unknown transport")
        }
    }

    private enum CodingKeys: String, CodingKey {
        case server, sourceKind, sourcePath, commandSummary, replacesGlobal, reservedName, launchDigest
    }

    private struct ServerPayload: Codable {
        let name: String
        let transport: String
        let command: String?
        let args: [String]?
        let url: String?
    }

    init(
        name: String,
        transport: String,
        commandSummary: String,
        sourceKind: String,
        sourcePath: String,
        command: String?,
        args: [String]?,
        url: String?,
        replacesGlobal: Bool = false,
        reservedName: Bool = false,
        launchDigest: String? = nil
    ) {
        self.name = name
        self.transport = transport
        self.commandSummary = commandSummary
        self.sourceKind = sourceKind
        self.sourcePath = sourcePath
        self.command = command
        self.args = args
        self.url = url
        self.replacesGlobal = replacesGlobal
        self.reservedName = reservedName
        self.launchDigest = launchDigest
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        sourceKind = try container.decode(String.self, forKey: .sourceKind)
        sourcePath = try container.decode(String.self, forKey: .sourcePath)
        commandSummary = try container.decode(String.self, forKey: .commandSummary)
        replacesGlobal = try container.decodeIfPresent(Bool.self, forKey: .replacesGlobal) ?? false
        reservedName = try container.decodeIfPresent(Bool.self, forKey: .reservedName) ?? false
        launchDigest = try container.decodeIfPresent(String.self, forKey: .launchDigest)
        let server = try container.decode(ServerPayload.self, forKey: .server)
        name = server.name
        transport = server.transport
        command = server.command
        args = server.args
        url = server.url
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(sourceKind, forKey: .sourceKind)
        try container.encode(sourcePath, forKey: .sourcePath)
        try container.encode(commandSummary, forKey: .commandSummary)
        try container.encode(replacesGlobal, forKey: .replacesGlobal)
        try container.encode(reservedName, forKey: .reservedName)
        try container.encodeIfPresent(launchDigest, forKey: .launchDigest)
        try container.encode(
            ServerPayload(
                name: name,
                transport: transport,
                command: command,
                args: args,
                url: url
            ),
            forKey: .server
        )
    }

    static func decodeList(fromIpcResult result: [String: Any]) throws -> [PendingMcpServerInfo] {
        let payload: Any
        if JSONSerialization.isValidJSONObject(result) {
            payload = result
        } else if let pending = result["pending"], JSONSerialization.isValidJSONObject(["pending": pending]) {
            payload = ["pending": pending]
        } else {
            return []
        }
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try JSONDecoder().decode(PendingMcpServerListResult.self, from: data).pending
    }
}
