import Foundation

// The design board's runtime calls (`getDesignBoard`, `getDesignPageThumbnail`,
// `setDesignPageBoardHidden`, `showHiddenDesignPages`). The board itself is an
// ordinary whiteboard file edited through the whiteboard IPC
// (`MokunAPIService+Canvas.swift`); these only lay it out, draw its page
// elements and keep pages off it.

/// What `getDesignBoard` answered: where the board lives and how the design's
/// pages stand on it.
struct DesignBoardInfo: Equatable {
    /// The board's ref for the whiteboard IPC (`library/.design-board/board.html`).
    let path: String
    let revision: String?
    /// This call made the board file.
    let created: Bool
    /// Page refs this call placed.
    let added: [String]
    /// Ids of the page elements whose page is gone (kept as markers).
    let missing: [String]
    /// Pages the board had no room for.
    let omitted: Int
    /// Pages kept off the board on purpose (`<chatId>/<ref>`); they stay in the design.
    var hidden: [String] = []
    /// The board's tiles and the arrows between them: what a presentation follows (`DesignFlowOrder`).
    var flows = DesignBoardFlows()

    static func decode(_ raw: Any?) -> DesignBoardInfo? {
        guard let record = raw as? [String: Any], record["success"] as? Bool == true,
              let path = record["path"] as? String, !path.isEmpty else { return nil }
        return DesignBoardInfo(
            path: path,
            revision: record["revision"] as? String,
            created: record["created"] as? Bool ?? false,
            added: record["added"] as? [String] ?? [],
            missing: record["missing"] as? [String] ?? [],
            omitted: record["omitted"] as? Int ?? 0,
            hidden: record["hidden"] as? [String] ?? [],
            flows: DesignBoardFlows.decode(record["flows"])
        )
    }

    /// Whether the runtime rewrote the board since `previous` (the editor then pulls it).
    func changedBoard(since previous: DesignBoardInfo?) -> Bool {
        guard let previous else { return created || !added.isEmpty }
        return created || !added.isEmpty || missing != previous.missing || hidden != previous.hidden
    }
}

extension MokunAPIService {
    func designBoard(sessionId: String, title: String) async throws -> DesignBoardInfo {
        let raw = try await performActionRaw(method: "getDesignBoard", params: ["sessionId": sessionId, "title": title])
        guard let info = DesignBoardInfo.decode(raw) else {
            throw DesignFailure(raw, fallback: String(localized: "The board could not be opened."))
        }
        return info
    }

    /// Keeps `ref` (a page of chat `sessionId`) off the board, or puts it back.
    func setDesignPageBoardHidden(sessionId: String, ref: String, hidden: Bool) async throws {
        let raw = try await performActionRaw(
            method: "setDesignPageBoardHidden", params: ["sessionId": sessionId, "path": ref, "hidden": hidden]
        )
        if (raw as? [String: Any])?["success"] as? Bool != true {
            throw DesignFailure(raw, fallback: String(localized: "The page could not be hidden from the board."))
        }
    }

    /// Puts every page kept off the board back.
    func showHiddenDesignPages(sessionId: String) async throws {
        let raw = try await performActionRaw(method: "showHiddenDesignPages", params: ["sessionId": sessionId])
        if (raw as? [String: Any])?["success"] as? Bool != true {
            throw DesignFailure(raw, fallback: String(localized: "The hidden pages could not be shown."))
        }
    }

    func designPageThumbnail(sessionId: String, ref: String, device: String?) async throws -> String? {
        var params: [String: Any] = ["sessionId": sessionId, "path": ref]
        if let device, !device.isEmpty { params["device"] = device }
        let raw = try await performActionRaw(method: "getDesignPageThumbnail", params: params)
        return (raw as? [String: Any])?["jpegBase64"] as? String
    }

    func designDeckThumbnail(sessionId: String, ref: String, index: Int, hash: String?) async throws -> String? {
        var params: [String: Any] = ["sessionId": sessionId, "path": ref, "index": index]
        if let hash, !hash.isEmpty { params["hash"] = hash }
        let raw = try await performActionRaw(method: "getDesignDeckThumbnail", params: params)
        return (raw as? [String: Any])?["jpegBase64"] as? String
    }
}
