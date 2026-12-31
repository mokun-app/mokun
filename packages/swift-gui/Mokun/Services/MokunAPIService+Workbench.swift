import MokunGUIKit
import Foundation
import ImageIO

// Workbench IPC: git strip actions, side tasks and the browser pane. All of
// these are session-scoped (`contracts/ipc-session-scoped-methods.json`); the
// envelope carries the displayed chat unless a caller names another one.

/// `{ success, reason? / error? }` — the runtime's own words for a refusal.
struct WorkbenchActionResult: Equatable, Sendable {
    let success: Bool
    let reason: String?
    var sessionId: String? = nil
    /// `updateEmailDraft`: the runtime-built `mailto:` URL for the saved fields.
    var mailtoUrl: String? = nil
    /// `browserPaneInput` copy / cut: the page's selection for the clipboard.
    var text: String? = nil
    /// `browserPaneZoom`: the factor now in force.
    var zoom: Double? = nil

    static func parse(_ raw: Any?) -> WorkbenchActionResult {
        guard let dict = raw as? [String: Any] else {
            return WorkbenchActionResult(success: false, reason: String(localized: "The runtime sent no result."))
        }
        return WorkbenchActionResult(
            success: dict["success"] as? Bool ?? false,
            reason: (dict["reason"] as? String) ?? (dict["error"] as? String),
            sessionId: dict["sessionId"] as? String,
            mailtoUrl: dict["mailtoUrl"] as? String,
            text: dict["text"] as? String
        )
    }

    static func failure(_ error: Error) -> WorkbenchActionResult {
        WorkbenchActionResult(success: false, reason: error.localizedDescription)
    }
}

/// One answer of the frame long poll `GET /api/browser-pane/frame`: the next
/// frame (nil when nothing newer than `afterSeq` arrived in time) as a fully
/// decoded image, and the pane state (nil when no page is open).
///
/// Body: UInt32 big-endian N · N bytes UTF-8 JSON `{ frame, state }` · image
/// bytes (runtime `ipc/browser-pane-frame-route.ts`).
struct BrowserPaneFrameRead: Sendable {
    let frame: BrowserPaneFrame?
    let image: CGImage?
    let state: BrowserPaneState?

    private struct Head: Decodable {
        let frame: BrowserPaneFrame?
        let state: BrowserPaneState?
    }

    /// Nil for a malformed body. Runs off the main actor: the image is
    /// decompressed here, so drawing never decodes it.
    nonisolated static func decode(body: Data) -> BrowserPaneFrameRead? {
        let bytes = [UInt8](body.prefix(4))
        guard bytes.count == 4 else { return nil }
        let headLength = bytes.reduce(0) { ($0 << 8) | Int($1) }
        let headStart = body.startIndex + 4
        guard body.count >= 4 + headLength,
              let head = try? JSONDecoder().decode(Head.self, from: body[headStart..<headStart + headLength])
        else { return nil }
        let image = head.frame == nil ? nil : decodedImage(Data(body[(headStart + headLength)...]))
        return BrowserPaneFrameRead(frame: head.frame, image: image, state: head.state)
    }

    /// JPEG or PNG — ImageIO reads either.
    nonisolated static func decodedImage(_ data: Data) -> CGImage? {
        guard !data.isEmpty, let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
        return CGImageSourceCreateImageAtIndex(source, 0, options)
    }
}

/// What the browser pane store needs from the runtime — `MokunAPIService`
/// conforms; tests substitute a recorder.
@MainActor
protocol BrowserPaneClient: AnyObject {
    /// Navigation bar and tab strip: `back` / `forward` / `reload` / `close`,
    /// `newTab` (opens `url` when given), `selectTab` / `closeTab` (`tabId`).
    func browserPaneNavigate(url: String?, action: String?, tabId: String?, sessionId: String?) async -> WorkbenchActionResult
    func browserPaneInput(_ input: BrowserPaneUserInput, sessionId: String?) async -> WorkbenchActionResult
    func browserPaneResize(width: Int, height: Int, deviceScaleFactor: Double, sessionId: String?) async -> Bool
    /// Element picker on/off (`browserPanePick` start / cancel).
    func browserPaneSetPicking(_ picking: Bool, sessionId: String?) async -> WorkbenchActionResult
    /// Picks the element at a viewport point; the runtime admits it as a
    /// composer attachment (same answer as `attach`).
    func browserPanePickElement(x: Double, y: Double, sessionId: String?) async -> AttachActionOutcome
    /// Long poll: answers on the next frame or after `waitMs` with no frame.
    func readBrowserPaneFrame(afterSeq: Int?, waitMs: Int, sessionId: String?) async -> BrowserPaneFrameRead?
}

/// One saved browser workflow (`.mokun/workflows/`) for the pane's menu.
struct BrowserWorkflowSummary: Equatable, Sendable, Identifiable {
    let name: String
    let stepCount: Int
    let updatedAt: Int
    var id: String { name }

    /// The `workflows` list of a `browserPaneWorkflows` answer.
    static func parseList(_ raw: Any?) -> [BrowserWorkflowSummary] {
        guard let dict = raw as? [String: Any], let list = dict["workflows"] as? [[String: Any]] else {
            return []
        }
        return list.compactMap { entry in
            guard let name = entry["name"] as? String, !name.isEmpty else { return nil }
            return BrowserWorkflowSummary(
                name: name,
                stepCount: entry["stepCount"] as? Int ?? 0,
                updatedAt: entry["updatedAt"] as? Int ?? 0
            )
        }
    }
}

/// The pane's saved-workflow menu (`browserPaneWorkflows` / `browserPaneRunWorkflow`
/// / `browserPaneRecord`) — `MokunAPIService` conforms; tests substitute a recorder.
@MainActor
protocol BrowserPaneWorkflowClient: AnyObject {
    func browserPaneListWorkflows(sessionId: String?) async -> [BrowserWorkflowSummary]
    func browserPaneRunWorkflow(name: String, sessionId: String?) async -> WorkbenchActionResult
    func browserPaneRecord(action: String, name: String?, sessionId: String?) async -> WorkbenchActionResult
}

/// Answers to page prompts (`browserPanePrompt`) — `MokunAPIService`
/// conforms; tests substitute a recorder.
@MainActor
protocol BrowserPanePromptClient: AnyObject {
    func browserPaneAnswerPrompt(
        id: String, accept: Bool, value: String?, index: Int?, files: [String]?, sessionId: String?
    ) async -> WorkbenchActionResult
}

extension MokunAPIService: BrowserPanePromptClient {
    func browserPaneAnswerPrompt(
        id: String, accept: Bool, value: String?, index: Int?, files: [String]?, sessionId: String?
    ) async -> WorkbenchActionResult {
        var params: [String: Any] = ["id": id, "accept": accept]
        if let value { params["value"] = value }
        if let index { params["index"] = index }
        if let files { params["files"] = files }
        return await workbenchAction("browserPanePrompt", params: params, sessionId: sessionId)
    }
}

/// The pane's cookie import (`browserPaneCookies`) — `MokunAPIService`
/// conforms; tests substitute a recorder.
@MainActor
protocol BrowserCookieImportClient: AnyObject {
    /// `sources` / `scan` (`sourceId`) / `import` (`token`, `sites`, `persist`) / `dismiss` / `clear`.
    func browserPaneCookies(_ params: [String: Any], sessionId: String?) async -> BrowserCookieAnswer
}

extension MokunAPIService: BrowserCookieImportClient {
    func browserPaneCookies(_ params: [String: Any], sessionId: String?) async -> BrowserCookieAnswer {
        do {
            return BrowserCookieAnswer.parse(
                try await performActionRaw(method: "browserPaneCookies", params: params, sessionId: sessionId)
            )
        } catch {
            return .failure(error.localizedDescription)
        }
    }
}

extension MokunAPIService: BrowserPaneWorkflowClient {
    func browserPaneListWorkflows(sessionId: String?) async -> [BrowserWorkflowSummary] {
        BrowserWorkflowSummary.parseList(
            try? await performActionRaw(method: "browserPaneWorkflows", params: [:], sessionId: sessionId)
        )
    }

    func browserPaneRunWorkflow(name: String, sessionId: String?) async -> WorkbenchActionResult {
        await workbenchAction("browserPaneRunWorkflow", params: ["name": name], sessionId: sessionId)
    }

    func browserPaneRecord(action: String, name: String?, sessionId: String?) async -> WorkbenchActionResult {
        var params: [String: Any] = ["action": action]
        if let name { params["name"] = name }
        return await workbenchAction("browserPaneRecord", params: params, sessionId: sessionId)
    }
}

extension MokunAPIService: BrowserPaneClient {
    fileprivate func workbenchAction(
        _ method: String,
        params: [String: Any],
        sessionId: String? = nil
    ) async -> WorkbenchActionResult {
        do {
            return WorkbenchActionResult.parse(
                try await performActionRaw(method: method, params: params, sessionId: sessionId)
            )
        } catch {
            return .failure(error)
        }
    }

    // MARK: Git strip

    /// `commit` / `commit_push` / `create_pr` / `create_draft_pr` / `fix_ci`.
    func runGitStripAction(_ action: GitStripAction) async -> WorkbenchActionResult {
        await workbenchAction("runGitStripAction", params: ["action": action.rawValue])
    }

    /// The chat looks after its strip's pull request from now on; nil ends that.
    func setPullRequestCare(_ options: PullRequestCareOptions?) async -> WorkbenchActionResult {
        let wire: Any = options.map {
            ["fixChecks": $0.fixChecks, "answerComments": $0.answerComments, "pushWithoutAsking": $0.pushWithoutAsking]
        } ?? NSNull()
        return await workbenchAction("setPullRequestCare", params: ["options": wire])
    }

    // MARK: Side tasks

    func startSideTask(messageId: String) async -> WorkbenchActionResult {
        await workbenchAction("startSideTask", params: ["messageId": messageId])
    }

    func dismissSideTask(messageId: String) async -> WorkbenchActionResult {
        await workbenchAction("dismissSideTask", params: ["messageId": messageId])
    }

    // MARK: Email drafts

    /// Stores the edited fields on the `draft_email` row; the result carries the new `mailtoUrl`.
    /// `sessionId`: the card's own chat, which may have left the screen by now.
    func updateEmailDraft(messageId: String, draft: EmailDraftFields, sessionId: String?) async -> EmailDraftSaveResult {
        let result = await workbenchAction(
            "updateEmailDraft", params: ["messageId": messageId, "draft": draft.wireParams], sessionId: sessionId)
        return EmailDraftSaveResult(success: result.success, reason: result.reason, mailtoUrl: result.mailtoUrl)
    }

    // MARK: Browser pane

    func browserPaneNavigate(url: String?, action: String?, tabId: String?, sessionId: String?) async -> WorkbenchActionResult {
        var params: [String: Any] = [:]
        if let url { params["url"] = url }
        if let action { params["action"] = action }
        if let tabId { params["tabId"] = tabId }
        return await workbenchAction("browserPaneNavigate", params: params, sessionId: sessionId)
    }

    func browserPaneInput(_ input: BrowserPaneUserInput, sessionId: String?) async -> WorkbenchActionResult {
        await workbenchAction("browserPaneInput", params: ["event": input.payload], sessionId: sessionId)
    }

    func browserPaneResize(width: Int, height: Int, deviceScaleFactor: Double, sessionId: String?) async -> Bool {
        await workbenchAction(
            "browserPaneResize",
            params: ["width": width, "height": height, "deviceScaleFactor": deviceScaleFactor],
            sessionId: sessionId
        ).success
    }

    func browserPaneSetPicking(_ picking: Bool, sessionId: String?) async -> WorkbenchActionResult {
        await workbenchAction(
            "browserPanePick", params: ["action": picking ? "start" : "cancel"], sessionId: sessionId)
    }

    func browserPanePickElement(x: Double, y: Double, sessionId: String?) async -> AttachActionOutcome {
        do {
            return AttachActionOutcome.parse(
                try await performActionRaw(
                    method: "browserPanePick",
                    params: ["action": "select", "x": x, "y": y],
                    sessionId: sessionId
                ),
                decoder: decoder
            )
        } catch {
            return .rejected(code: nil, reason: error.localizedDescription)
        }
    }

    /// Frames are raw JPEG/PNG bytes at the page's frame rate on the live-view
    /// pool; the image is decompressed off the main actor.
    func readBrowserPaneFrame(afterSeq: Int?, waitMs: Int, sessionId: String?) async -> BrowserPaneFrameRead? {
        guard var components = URLComponents(string: "\(baseURL)/api/browser-pane/frame") else { return nil }
        components.queryItems = [
            URLQueryItem(name: "afterSeq", value: String(afterSeq ?? 0)),
            URLQueryItem(name: "waitMs", value: String(waitMs)),
            URLQueryItem(name: "sessionId", value: sessionId ?? displayedSessionId ?? "")
        ]
        guard !baseURL.isEmpty, let url = components.url else { return nil }
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        guard let (data, response) = try? await liveViewSession.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return await Task.detached(priority: .userInitiated) {
            BrowserPaneFrameRead.decode(body: data)
        }.value
    }
}
