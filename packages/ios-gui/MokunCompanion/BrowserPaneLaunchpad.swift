import MokunGUIKit
import Foundation
import SwiftUI

/// The start page of the pane as a companion reads it (runtime
/// `browserPaneLaunchpad`, projected for remote callers): this chat's dev
/// servers and the project's recent pages. Scripts stay on the Mac.
struct BrowserPaneLaunchpad: Decodable, Equatable, Sendable {
    struct Server: Decodable, Equatable, Sendable, Identifiable {
        let url: String
        let port: Int
        let startedAt: Date?
        let scriptName: String?
        /// A `data:` URL of the page's icon, when the runtime sends one; see `BrowserPaneFavicon`.
        let favicon: String?
        var id: String { url }

        private enum CodingKeys: String, CodingKey { case url, port, startedAt, scriptName, favicon }

        init(url: String, port: Int, startedAt: Date? = nil, scriptName: String? = nil, favicon: String? = nil) {
            self.url = url
            self.port = port
            self.startedAt = startedAt
            self.scriptName = scriptName
            self.favicon = favicon
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            url = try c.decode(String.self, forKey: .url)
            port = (try? c.decode(Int.self, forKey: .port)) ?? 0
            startedAt = (try? c.decodeIfPresent(Double.self, forKey: .startedAt)).map { Date(timeIntervalSince1970: $0 / 1000) }
            scriptName = try? c.decodeIfPresent(String.self, forKey: .scriptName)
            favicon = try? c.decodeIfPresent(String.self, forKey: .favicon)
        }
    }

    struct Recent: Decodable, Equatable, Sendable, Identifiable {
        let url: String
        let title: String
        let favicon: String?
        var id: String { url }

        private enum CodingKeys: String, CodingKey { case url, title, favicon }

        init(url: String, title: String, favicon: String? = nil) {
            self.url = url
            self.title = title
            self.favicon = favicon
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            url = try c.decode(String.self, forKey: .url)
            title = (try? c.decode(String.self, forKey: .title)) ?? ""
            favicon = try? c.decodeIfPresent(String.self, forKey: .favicon)
        }
    }

    let servers: [Server]
    let recent: [Recent]

    var isEmpty: Bool { servers.isEmpty && recent.isEmpty }

    private enum CodingKeys: String, CodingKey { case servers, recent }

    init(servers: [Server] = [], recent: [Recent] = []) {
        self.servers = servers
        self.recent = recent
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        servers = (try? c.decodeIfPresent([Server].self, forKey: .servers)) ?? []
        recent = (try? c.decodeIfPresent([Recent].self, forKey: .recent)) ?? []
    }

    nonisolated static func parse(_ data: Data) -> BrowserPaneLaunchpad? {
        struct Reply: Decodable { let result: BrowserPaneLaunchpad? }
        return (try? JSONDecoder().decode(Reply.self, from: data))?.result
    }
}

extension CompanionAPI {
    func browserPaneLaunchpad(sessionId: String) async -> BrowserPaneLaunchpad? {
        guard let reply = await rawAction("browserPaneLaunchpad", params: [:], sessionId: sessionId) else { return nil }
        return BrowserPaneLaunchpad.parse(reply.data)
    }
}
