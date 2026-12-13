import Foundation

/// A page the project visited, as the runtime keeps it (`browserPaneRecentPages`, `browserPaneLaunchpad`).
struct BrowserRecentPage: Codable, Equatable, Sendable, Identifiable {
    let url: String
    var title = ""
    /// Milliseconds since 1970 of the latest visit.
    var at: Double = 0
    /// A `data:` URL of the page's icon (`BrowserFavicon`).
    var favicon: String?
    var id: String { url }

    init(url: String, title: String = "", at: Double = 0, favicon: String? = nil) {
        self.url = url
        self.title = title
        self.at = at
        self.favicon = favicon
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        url = try container.decode(String.self, forKey: .url)
        title = try container.decodeIfPresent(String.self, forKey: .title) ?? ""
        at = try container.decodeIfPresent(Double.self, forKey: .at) ?? 0
        favicon = try? container.decodeIfPresent(String.self, forKey: .favicon)
    }
}

/// The pane's start page (`browserPaneLaunchpad`): what this chat's tasks serve, what the project
/// can start, and where it has been. The runtime builds it; the clients only draw it.
struct BrowserLaunchpad: Codable, Equatable, Sendable {
    struct Server: Codable, Equatable, Sendable, Identifiable {
        let url: String
        let port: Int
        let taskId: String
        let command: String
        let startedAt: Double
        var scriptName: String?
        var favicon: String?
        var id: String { url }
    }

    struct Script: Codable, Equatable, Sendable, Identifiable {
        let name: String
        let command: String
        let script: String
        var port: Int?
        var taskId: String?
        var id: String { name }

        /// This chat runs it already.
        var isRunning: Bool { taskId != nil }
    }

    var servers: [Server] = []
    var scripts: [Script] = []
    var recent: [BrowserRecentPage] = []

    static let empty = BrowserLaunchpad()

    var isEmpty: Bool { servers.isEmpty && scripts.isEmpty && recent.isEmpty }

    init(servers: [Server] = [], scripts: [Script] = [], recent: [BrowserRecentPage] = []) {
        self.servers = servers
        self.scripts = scripts
        self.recent = recent
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        servers = try container.decodeIfPresent([Server].self, forKey: .servers) ?? []
        scripts = try container.decodeIfPresent([Script].self, forKey: .scripts) ?? []
        recent = try container.decodeIfPresent([BrowserRecentPage].self, forKey: .recent) ?? []
    }

    /// The answer of `browserPaneLaunchpad`; nil for a failed or malformed one.
    static func parse(_ raw: Any?) -> BrowserLaunchpad? {
        guard let dict = raw as? [String: Any], dict["success"] as? Bool == true else { return nil }
        return BrowserWireDecoding.decode(BrowserLaunchpad.self, from: dict)
    }
}

/// What `browserPaneStartScript` answered.
struct BrowserScriptStart: Equatable, Sendable {
    let success: Bool
    var taskId: String?
    var alreadyRunning = false
    var error: String?

    static func parse(_ raw: Any?) -> BrowserScriptStart {
        guard let dict = raw as? [String: Any] else { return BrowserScriptStart(success: false) }
        return BrowserScriptStart(
            success: dict["success"] as? Bool == true,
            taskId: dict["taskId"] as? String,
            alreadyRunning: dict["alreadyRunning"] as? Bool ?? false,
            error: (dict["error"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        )
    }
}

/// What `browserPaneRecentPages` answered; `persisted` is false in an incognito chat.
struct BrowserRecentPagesResult: Equatable, Sendable {
    let persisted: Bool
    let pages: [BrowserRecentPage]

    static func parse(_ raw: Any?) -> BrowserRecentPagesResult? {
        guard let dict = raw as? [String: Any], dict["success"] as? Bool == true else { return nil }
        let pages = (dict["pages"] as? [[String: Any]] ?? []).compactMap {
            BrowserWireDecoding.decode(BrowserRecentPage.self, from: $0)
        }
        return BrowserRecentPagesResult(persisted: dict["persisted"] as? Bool ?? false, pages: pages)
    }
}

enum BrowserWireDecoding {
    static func decode<T: Decodable>(_ type: T.Type, from raw: Any) -> T? {
        guard JSONSerialization.isValidJSONObject(raw), let data = try? JSONSerialization.data(withJSONObject: raw) else {
            return nil
        }
        return try? JSONDecoder().decode(type, from: data)
    }
}

/// The project's recent pages (`browserPaneRecentPages`), which the Canvas compare also reads and appends to.
@MainActor
protocol BrowserRecentPagesClient: AnyObject {
    /// `add` appends addresses first (oldest first); nil is a call that got no answer.
    func browserPaneRecentPages(limit: Int?, add: [BrowserRecentPage], sessionId: String?) async -> BrowserRecentPagesResult?
}

/// Start page and project scripts — `MokunAPIService` conforms; tests substitute a recorder.
@MainActor
protocol BrowserLaunchpadClient: BrowserRecentPagesClient {
    /// Probes the OS for listening ports (up to ~1.5 s): ask when the pane appears, never per state push.
    func browserPaneLaunchpad(sessionId: String?) async -> BrowserLaunchpad?
    func browserPaneStartScript(name: String, sessionId: String?) async -> BrowserScriptStart
}

extension MokunAPIService: BrowserLaunchpadClient {
    func browserPaneLaunchpad(sessionId: String?) async -> BrowserLaunchpad? {
        BrowserLaunchpad.parse(try? await performActionRaw(method: "browserPaneLaunchpad", params: [:], sessionId: sessionId))
    }

    func browserPaneStartScript(name: String, sessionId: String?) async -> BrowserScriptStart {
        do {
            return BrowserScriptStart.parse(
                try await performActionRaw(method: "browserPaneStartScript", params: ["name": name], sessionId: sessionId))
        } catch {
            return BrowserScriptStart(success: false, error: error.localizedDescription)
        }
    }

    func browserPaneRecentPages(limit: Int?, add: [BrowserRecentPage], sessionId: String?) async -> BrowserRecentPagesResult? {
        var params: [String: Any] = [:]
        if let limit { params["limit"] = limit }
        if !add.isEmpty {
            params["add"] = add.map { page -> [String: Any] in
                page.title.isEmpty ? ["url": page.url] : ["url": page.url, "title": page.title]
            }
        }
        return BrowserRecentPagesResult.parse(
            try? await performActionRaw(method: "browserPaneRecentPages", params: params, sessionId: sessionId))
    }
}
