import Foundation

/// One address-bar suggestion (`browserPaneSuggest`).
struct BrowserSuggestion: Equatable, Sendable, Identifiable {
    let url: String
    let title: String
    var id: String { url }
}

/// `browserPaneFindInPage` answer: hits, and the current one counted from 1 (0 = none).
struct BrowserFindResult: Equatable, Sendable {
    let success: Bool
    let count: Int
    let current: Int
}

/// Stop / find / zoom / suggest / marked-area calls and the sign-in answer of
/// the browser pane — `MokunAPIService` conforms; tests substitute a recorder.
@MainActor
protocol BrowserPageToolsClient: AnyObject {
    func browserPaneStop(sessionId: String?) async -> WorkbenchActionResult
    func browserPaneFind(query: String, direction: String, sessionId: String?) async -> BrowserFindResult
    func browserPaneZoom(level: Double, sessionId: String?) async -> WorkbenchActionResult
    func browserPaneSuggest(query: String, sessionId: String?) async -> [BrowserSuggestion]
    /// The reference chip, then the cropped image, both admitted as attachments.
    func browserPanePickRegion(_ rect: CGRect, sessionId: String?) async -> [AttachActionOutcome]
    func browserPaneAnswerAuth(
        id: String, accept: Bool, username: String, password: String, sessionId: String?
    ) async -> WorkbenchActionResult
}

extension MokunAPIService: BrowserPageToolsClient {
    func browserPaneStop(sessionId: String?) async -> WorkbenchActionResult {
        await browserToolAction("browserPaneStop", params: [:], sessionId: sessionId)
    }

    func browserPaneFind(query: String, direction: String, sessionId: String?) async -> BrowserFindResult {
        let raw = try? await performActionRaw(
            method: "browserPaneFindInPage", params: ["query": query, "direction": direction], sessionId: sessionId)
        let dict = raw as? [String: Any]
        return BrowserFindResult(
            success: dict?["success"] as? Bool ?? false,
            count: dict?["count"] as? Int ?? 0,
            current: dict?["current"] as? Int ?? 0
        )
    }

    func browserPaneZoom(level: Double, sessionId: String?) async -> WorkbenchActionResult {
        await browserToolAction("browserPaneZoom", params: ["level": level], sessionId: sessionId)
    }

    func browserPaneSuggest(query: String, sessionId: String?) async -> [BrowserSuggestion] {
        let raw = try? await performActionRaw(
            method: "browserPaneSuggest", params: ["query": query], sessionId: sessionId)
        let list = (raw as? [String: Any])?["suggestions"] as? [[String: Any]] ?? []
        return list.compactMap { entry in
            guard let url = entry["url"] as? String, !url.isEmpty else { return nil }
            return BrowserSuggestion(url: url, title: entry["title"] as? String ?? "")
        }
    }

    func browserPanePickRegion(_ rect: CGRect, sessionId: String?) async -> [AttachActionOutcome] {
        let params: [String: Any] = [
            "action": "region", "x": rect.minX, "y": rect.minY, "width": rect.width, "height": rect.height
        ]
        do {
            let raw = try await performActionRaw(method: "browserPanePick", params: params, sessionId: sessionId)
            var outcomes = [AttachActionOutcome.parse(raw, decoder: decoder)]
            if case .attached = outcomes[0], let image = (raw as? [String: Any])?["image"] {
                outcomes.append(AttachActionOutcome.parse(image, decoder: decoder))
            }
            return outcomes
        } catch {
            return [.rejected(code: nil, reason: error.localizedDescription)]
        }
    }

    /// The password travels only in this request body; nothing here logs it.
    func browserPaneAnswerAuth(
        id: String, accept: Bool, username: String, password: String, sessionId: String?
    ) async -> WorkbenchActionResult {
        await browserToolAction(
            "browserPanePrompt",
            params: ["id": id, "accept": accept, "username": username, "password": password],
            sessionId: sessionId
        )
    }

    private func browserToolAction(_ method: String, params: [String: Any], sessionId: String?) async -> WorkbenchActionResult {
        do {
            let raw = try await performActionRaw(method: method, params: params, sessionId: sessionId)
            var result = WorkbenchActionResult.parse(raw)
            result.zoom = (raw as? [String: Any])?["zoom"] as? Double
            return result
        } catch {
            return .failure(error)
        }
    }
}
