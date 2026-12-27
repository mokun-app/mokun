import MokunGUIKit
import Foundation

// Design tab IPC (docs/tracker/Design-Tab-Plan.md): pack catalog, project
// covers, the session's preview list, and artifact export over the runtime's
// authenticated `/api/artifacts` route. The runtime owns every rule.

/// A design method's failure (`{success: false, code, error}`): `message` is
/// already in the user's language, so it is shown as is; callers branch on `code`.
struct DesignFailure: LocalizedError, Equatable {
    let code: String?
    let message: String

    init(_ result: Any?, fallback: String) {
        let record = result as? [String: Any]
        code = (record?["code"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        message = (record?["error"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? fallback
    }

    var errorDescription: String? { message }

    /// The page changed since the client last saw it (`editDesignPage` `stale`).
    var isStale: Bool { code == "stale" }

    /// What to show for any error a design call threw: the runtime's own
    /// words without the transport prefix `APIError` puts in front of them.
    static func text(_ error: Error) -> String {
        if case APIError.serverError(let message) = error { return message }
        return error.localizedDescription
    }
}

/// An `editDesignPage` answer: the preview stylesheet (preview calls), the
/// `<html>` attribute an attribute tweak previews (`nil` = removed), or the
/// page's new modification time (a write — the next change's baseline).
struct DesignEditAnswer: Equatable {
    var css: String?
    var attributes: [String: String?]?
    var modifiedAtMs: Double?

    static func decode(_ result: [String: Any]) -> DesignEditAnswer {
        let attributes = (result["attributes"] as? [String: Any]).map { raw in
            var map: [String: String?] = [:]
            for (name, value) in raw {
                if value is NSNull { map.updateValue(nil, forKey: name) } else if let text = value as? String { map.updateValue(text, forKey: name) }
            }
            return map
        }
        return DesignEditAnswer(
            css: result["css"] as? String, attributes: attributes, modifiedAtMs: (result["modifiedAtMs"] as? NSNumber)?.doubleValue
        )
    }
}

/// A finished export: the file and the runtime's report-only note about it (`X-Mokun-Export-Note`).
struct DesignExportFile: Equatable {
    var data: Data
    var note: DesignExportNote? = nil
}

/// The runtime port of `DesignTabStore`; injected so the store is testable.
@MainActor
protocol DesignTabClient: DesignRefineClient {
    func designPack() async throws -> DesignPack
    func designProjectCover(projectId: String) async throws -> DesignCover?
    /// Every chat's pages of the session's project.
    func designPreviews(sessionId: String) async throws -> [DesignPreviewUnit]
    /// Focus a chat of the open project (a page of another chat was picked).
    func focusDesignChat(sessionId: String) async throws
    /// Imports a folder, `.zip`, Markdown, Figma or PowerPoint file into the
    /// design-system library and returns the new system's id with the notes on
    /// what the source could not carry over; throws the runtime's reason on
    /// failure. Its phases arrive as `designSystemImportProgress`.
    func importDesignSystem(path: String) async throws -> DesignSystemImportResult
    /// Removes an imported system from the library (projects keep their copy).
    func removeDesignSystem(id: String) async throws
    /// Gives an imported system another title (its id stays) and returns the
    /// title the runtime stored — it trims and caps what was typed.
    func renameDesignSystem(id: String, title: String) async throws -> String
    /// A critique (with the rendered page), an improvement, three alternatives or a
    /// blend with `other` (any page of the project), worded by the runtime and sent into the chat that owns the page.
    /// `clientMessageId` names the user's action: a repeat with it renders and sends nothing again.
    /// `medium` (a Design output type) is the target of a `derive`; `view` is what the preview shows.
    func requestDesignAction(
        _ kind: DesignActionKind, ref: String, other: DesignPreviewPage?, changed: DesignPageDrift?,
        view: DesignViewState, sessionId: String, clientMessageId: String
    ) async throws
    /// A runtime-rendered preview (JPEG) of a pack template or a design system's
    /// specimen card (C4); nil when the runtime has none or predates it. `system`
    /// (a pack or library system id) draws a template in that design system.
    func designCatalogPreview(kind: DesignCatalogPreviewKind, id: String, system: String?) async throws -> Data?
    /// The page's earlier versions in its chat, newest first.
    func designPageVersions(ref: String, sessionId: String) async throws -> [DesignPageVersion]
    /// Write an earlier version back (a checkpointed change of its own).
    func restoreDesignPageVersion(ref: String, runId: String, sessionId: String) async throws
    /// The page's design tokens (`:root` custom properties) and the controls it declares, for Tweaks.
    func designPageTokens(sessionId: String, ref: String) async throws -> DesignPageTokens
    /// The design's board file, laid out or brought up to date with the pages (`getDesignBoard`).
    func designBoard(sessionId: String, title: String) async throws -> DesignBoardInfo
    /// A page's picture for the board (JPEG, base64), nil without Chromium; `device` is the page element's preset.
    func designPageThumbnail(sessionId: String, ref: String, device: String?) async throws -> String?
    /// Keeps a page (`ref` of chat `sessionId`) off the board without deleting it, or puts it back.
    func setDesignPageBoardHidden(sessionId: String, ref: String, hidden: Bool) async throws
    /// Puts every page kept off the board back.
    func showHiddenDesignPages(sessionId: String) async throws
    /// A file sent with a new project's brief (kept in the project until its runtime sends the brief).
    func addBriefFile(projectId: String, path: String) async throws
    /// A pack or imported system's preview (entry + DESIGN.md), nil when unknown.
    func designSystemPreview(id: String) async throws -> DesignSystemPreview?
    /// Gathers the project's designs and design system into the code folder
    /// `target` (`<target>/.mokun/design-handoff/<project>/`) and returns the
    /// prompt for the Code tab.
    func prepareDesignHandoff(projectId: String, target: String) async throws -> DesignHandoff
    /// A design-system project's page folder into the library; returns the system's title.
    func addDesignSystemToLibrary(ref: String, sessionId: String) async throws -> String
    /// `duration` (seconds) and `device` (the preview's device view) apply to recordings; nil lets the runtime decide.
    func exportDesignArtifact(
        sessionId: String, ref: String, format: DesignExportFormat, duration: Int?, device: String?
    ) async throws -> DesignExportFile
    /// The elements the preview's page agent picked (one, or a collected selection), admitted as
    /// one composer reference of `sessionId` (`admitDesignElementReference`, N3) with what the preview shows.
    func admitDesignElementReference(ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String) async -> AttachActionOutcome
    /// The page's pins.
    func listArtifactComments(sessionId: String, path: String) async throws -> DesignPins
    /// Sends the page's open pins (all, or `pinIds`) into the chat `chatSessionId` (nil: the focused one):
    /// the runtime words the message, marks the pins sent and answers with the pins left.
    func sendArtifactComments(
        sessionId: String, path: String, pinIds: [String]?, chatSessionId: String?, clientMessageId: String
    ) async throws -> DesignPins
    /// "Set up your design system" (R6): clones, `.fig` drafts and the brief.
    func prepareDesignSystemSetup(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupPrepared
    /// The setup in one step (`createDesignSystemSetupProject`): the host prepares the
    /// sources, creates the design_system project and attaches its brief files and folders.
    func createDesignSystemSetupProject(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupCreated
    /// The slides of a deck page with their speaker notes, for a presenter view; empty for any other page.
    func designDeckNotes(sessionId: String, ref: String) async throws -> [DeckSlideNotes]
    /// One slide's picture for the slide strip (JPEG, base64), nil when the runtime cannot render it; `hash` is the slide's content hash.
    func designDeckThumbnail(sessionId: String, ref: String, index: Int, hash: String?) async throws -> String?
    /// A repository (shallow, the user's git) or a website (captured once) fetched into a folder a project may read; returns its path.
    func fetchDesignSource(url: String) async throws -> String
    func updateArtifactComments(
        sessionId: String, path: String, baseRevision: Int, ops: [DesignPinOp]
    ) async throws -> DesignPinsUpdate
}

extension DesignTabClient {
    /// A client without deck support presents every page as a plain page.
    func designDeckNotes(sessionId: String, ref: String) async throws -> [DeckSlideNotes] { [] }
    func designDeckThumbnail(sessionId: String, ref: String, index: Int, hash: String?) async throws -> String? { nil }
}

extension MokunAPIService: DesignTabClient {
    func designPack() async throws -> DesignPack {
        let raw = try await performActionRaw(method: "getDesignPack", params: [:])
        guard let record = raw as? [String: Any] else { throw APIError.decodingError }
        if record["success"] as? Bool == false {
            throw DesignFailure(record, fallback: String(localized: "The design catalog could not be loaded."))
        }
        return DesignPack.decode(record)
    }

    func designProjectCover(projectId: String) async throws -> DesignCover? {
        DesignCover.decode(try await performActionRaw(method: "getDesignProjectCover", params: ["id": projectId]))
    }

    func designPreviews(sessionId: String) async throws -> [DesignPreviewUnit] {
        let raw = try await performActionRaw(
            method: "listChatArtifactPreviews", params: ["sessionId": sessionId, "scope": "project"]
        )
        if let result = raw as? [String: Any], result["success"] as? Bool == false {
            throw DesignFailure(result, fallback: String(localized: "The pages of this design could not be read."))
        }
        return DesignPreviewUnit.decodeList(raw)
    }

    func focusDesignChat(sessionId: String) async throws {
        guard try await switchSession(id: sessionId) else {
            throw APIError.serverError(String(localized: "That chat could not be opened."))
        }
    }

    func importDesignSystem(path: String) async throws -> DesignSystemImportResult {
        // The locale words the catalog picture the runtime draws as the import's last step.
        // A deck renders twice through the Office chain (Quick Look, then LibreOffice), which
        // can outlast the lane's 120 s; the dialog shows live progress meanwhile.
        let raw = try await performActionRaw(
            method: "importDesignSystem", params: ["path": path, "locale": UiLocaleHeader.value()],
            timeout: Self.designSystemImportTimeout
        )
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The design system could not be imported."))
        }
        guard let id = (result["system"] as? [String: Any])?["id"] as? String, !id.isEmpty else {
            throw APIError.decodingError
        }
        return DesignSystemImportResult(id: id, warnings: DesignImportWarning.parse(result["warnings"]))
    }

    func requestDesignAction(
        _ kind: DesignActionKind, ref: String, other: DesignPreviewPage?, changed: DesignPageDrift?,
        view: DesignViewState, sessionId: String, clientMessageId: String
    ) async throws {
        var params: [String: Any] = [
            "kind": kind.rawValue, "ref": ref, "locale": UiLocaleHeader.value(), "clientMessageId": clientMessageId,
            "view": view.wireValue
        ]
        // A restyle names what changed in the design system (the page's drift).
        if let changed { params["changed"] = ["components": changed.components, "tokens": changed.tokens] }
        if let other {
            params["otherRef"] = other.ref
            // The chat that wrote the other page, when it is not this one.
            if other.sessionId != sessionId, !other.sessionId.isEmpty { params["otherSessionId"] = other.sessionId }
        }
        let result = try await performActionRaw(method: "requestDesignAction", params: params, sessionId: sessionId) as? [String: Any]
        guard let result else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The request could not be sent."))
        }
    }

    func designCatalogPreview(kind: DesignCatalogPreviewKind, id: String, system: String?) async throws -> Data? {
        var params: [String: Any] = ["kind": kind.rawValue, "id": id, "locale": UiLocaleHeader.value()]
        if let system { params["system"] = system }
        let raw = try await performActionRaw(method: "getDesignCatalogPreview", params: params)
        guard let record = raw as? [String: Any], record["success"] as? Bool == true,
              let base64 = record["jpeg"] as? String, !base64.isEmpty else { return nil }
        return Data(base64Encoded: base64)
    }

    @discardableResult
    func editDesignPage(
        ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String
    ) async throws -> DesignEditAnswer {
        var params: [String: Any] = ["ref": ref, "edit": edit.wireValue, "preview": preview]
        if let expectedModifiedAtMs, !preview { params["expectedModifiedAtMs"] = expectedModifiedAtMs }
        let raw = try await performActionRaw(method: "editDesignPage", params: params, sessionId: sessionId)
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The change could not be saved."))
        }
        return DesignEditAnswer.decode(result)
    }

    /// A paint moment for the chat's trace; a report that cannot be sent is not the user's concern.
    func reportDesignTiming(_ report: DesignMomentReport, sessionId: String) async {
        _ = try? await performActionRaw(method: "reportDesignTiming", params: report.wireParams, sessionId: sessionId)
    }

    func admitDesignElementReference(ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String) async -> AttachActionOutcome {
        await admitElementReference(ref: ref, pick: pick, view: view, sessionId: sessionId, surface: "design")
    }

    /// An element picked in a chat page of the Canvas (`ArtifactPageView`), by the page's path.
    func admitCanvasElementReference(path: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String) async -> AttachActionOutcome {
        await admitElementReference(ref: DesignPreviewRoute.fileRef(path: path), pick: pick, view: view, sessionId: sessionId, surface: "canvas")
    }

    private func admitElementReference(
        ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String, surface: String
    ) async -> AttachActionOutcome {
        do {
            return AttachActionOutcome.parse(
                try await performActionRaw(
                    method: "admitDesignElementReference",
                    // The runtime validates the elements and derives selector and label itself;
                    // `element` (the primary) stays for a runtime that predates `elements`.
                    params: [
                        "ref": ref, "element": pick.element, "elements": pick.selection, "selector": pick.selector,
                        "label": pick.label, "surface": surface, "view": view.wireValue,
                    ],
                    sessionId: sessionId
                ),
                decoder: decoder
            )
        } catch {
            let unknown = APIError.isUnknownAction(error)
            return .rejected(
                code: unknown ? "unsupported" : nil,
                reason: unknown ? String(localized: "This version of the runtime cannot reference design elements yet.") : error.localizedDescription
            )
        }
    }

    func designPageVersions(ref: String, sessionId: String) async throws -> [DesignPageVersion] {
        let raw = try await performActionRaw(method: "listDesignPageVersions", params: ["ref": ref], sessionId: sessionId)
        if let result = raw as? [String: Any], result["success"] as? Bool == false {
            throw DesignFailure(result, fallback: String(localized: "The versions could not be read."))
        }
        return DesignPageVersion.decodeList(raw)
    }

    func restoreDesignPageVersion(ref: String, runId: String, sessionId: String) async throws {
        let raw = try await performActionRaw(
            method: "restoreDesignPageVersion", params: ["ref": ref, "runId": runId], sessionId: sessionId
        )
        guard let result = raw as? [String: Any], result["success"] as? Bool == true else {
            throw DesignFailure(raw, fallback: String(localized: "The version could not be restored."))
        }
    }

    func designPageTokens(sessionId: String, ref: String) async throws -> DesignPageTokens {
        DesignPageTokens.decode(
            try await performActionRaw(method: "getDesignPageTokens", params: ["sessionId": sessionId, "path": ref])
        )
    }

    func designDeckNotes(sessionId: String, ref: String) async throws -> [DeckSlideNotes] {
        let raw = try await performActionRaw(method: "getDesignDeckNotes", params: ["sessionId": sessionId, "path": ref])
        if let result = raw as? [String: Any], result["success"] as? Bool == false {
            throw DesignFailure(result, fallback: String(localized: "The slides could not be read."))
        }
        return DeckSlideNotes.decodeList(raw)
    }

    func addBriefFile(projectId: String, path: String) async throws {
        let raw = try await performActionRaw(method: "addChatProjectBriefFile", params: ["id": projectId, "path": path])
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The file could not be attached."))
        }
    }

    func designSystemPreview(id: String) async throws -> DesignSystemPreview? {
        DesignSystemPreview.decode(try await performActionRaw(method: "getDesignSystemPreview", params: ["id": id]))
    }

    func prepareDesignHandoff(projectId: String, target: String) async throws -> DesignHandoff {
        let raw = try await performActionRaw(method: "prepareDesignHandoff", params: ["id": projectId, "target": target])
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true, let handoff = DesignHandoff.decode(result, requestedTarget: target) else {
            throw DesignFailure(result, fallback: String(localized: "The files for the app could not be prepared."))
        }
        return handoff
    }

    func addDesignSystemToLibrary(ref: String, sessionId: String) async throws -> String {
        let raw = try await performActionRaw(method: "addDesignSystemToLibrary", params: ["ref": ref], sessionId: sessionId)
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The design system could not be added."))
        }
        return result["title"] as? String ?? ""
    }

    func removeDesignSystem(id: String) async throws {
        let raw = try await performActionRaw(method: "removeDesignSystem", params: ["id": id])
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The design system could not be removed."))
        }
    }

    func renameDesignSystem(id: String, title: String) async throws -> String {
        let raw = try await performActionRaw(method: "renameDesignSystem", params: ["id": id, "title": title])
        guard let result = raw as? [String: Any], result["success"] as? Bool == true,
              let stored = (result["system"] as? [String: Any])?["title"] as? String, !stored.isEmpty else {
            throw DesignFailure(raw, fallback: String(localized: "The design system could not be renamed."))
        }
        return stored
    }

    func listArtifactComments(sessionId: String, path: String) async throws -> DesignPins {
        let params: [String: Any] = ["sessionId": sessionId, "path": path]
        return DesignPins.decode(try await performActionRaw(method: "listArtifactComments", params: params))
    }

    func sendArtifactComments(
        sessionId: String, path: String, pinIds: [String]?, chatSessionId: String?, clientMessageId: String
    ) async throws -> DesignPins {
        var params: [String: Any] = ["sessionId": sessionId, "path": path, "clientMessageId": clientMessageId]
        if let pinIds { params["pinIds"] = pinIds }
        let raw = try await performActionRaw(method: "sendArtifactComments", params: params, sessionId: chatSessionId)
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The message could not be sent."))
        }
        return DesignPins.decode(result)
    }

    func createDesignSystemSetupProject(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupCreated {
        let raw = try await performActionRaw(method: "createDesignSystemSetupProject", params: form.wireValue)
        guard let created = DesignSystemSetupCreated.decode(raw) else {
            throw DesignFailure(raw, fallback: String(localized: "The design system could not be created."))
        }
        return created
    }

    func fetchDesignSource(url: String) async throws -> String {
        let raw = try await performActionRaw(method: "fetchDesignSource", params: ["url": url])
        guard let result = raw as? [String: Any], result["success"] as? Bool == true,
              let path = result["path"] as? String, !path.isEmpty else {
            throw DesignFailure(raw, fallback: String(localized: "The repository could not be fetched."))
        }
        return path
    }

    func prepareDesignSystemSetup(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupPrepared {
        let raw = try await performActionRaw(method: "prepareDesignSystemSetup", params: form.wireValue)
        guard let prepared = DesignSystemSetupPrepared.decode(raw) else {
            throw DesignFailure(raw, fallback: String(localized: "The design system sources could not be prepared."))
        }
        return prepared
    }

    func updateArtifactComments(
        sessionId: String, path: String, baseRevision: Int, ops: [DesignPinOp]
    ) async throws -> DesignPinsUpdate {
        let raw = try await performActionRaw(
            method: "updateArtifactComments",
            params: ["sessionId": sessionId, "path": path, "baseRevision": baseRevision, "ops": ops.map(\.wireValue)]
        )
        if let record = raw as? [String: Any], record["success"] as? Bool != true, record["conflict"] as? Bool != true {
            throw DesignFailure(record, fallback: String(localized: "The comment could not be saved."))
        }
        return DesignPinsUpdate.decode(raw)
    }

    /// `GET /api/artifacts/<sessionId>/<ref>?export=…` — the bytes go to the
    /// client, never into the chat folder.
    func exportDesignArtifact(
        sessionId: String, ref: String, format: DesignExportFormat, duration: Int?, device: String?
    ) async throws -> DesignExportFile {
        let segmentAllowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))
        let segments = ([sessionId] + ref.split(separator: "/").map(String.init)).map { segment in
            segment.addingPercentEncoding(withAllowedCharacters: segmentAllowed) ?? segment
        }
        guard !baseURL.isEmpty,
              var components = URLComponents(string: "\(baseURL)/api/artifacts/\(segments.joined(separator: "/"))")
        else { throw APIError.serverError(String(localized: "The runtime is not connected.")) }
        components.queryItems = [URLQueryItem(name: "export", value: format.rawValue)]
            + Self.recordingQuery(format: format, duration: duration, device: device)
        guard let url = components.url else { throw APIError.serverError(String(localized: "Invalid file path.")) }
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        // A recording films, then encodes, before its first byte: the runtime's `LONG_RENDER_DEADLINE_MS` (30 min) each.
        request.timeoutInterval = format.isRecording ? 2 * 30 * 60 : 120
        let (data, response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            throw DesignFailure(body, fallback: String(localized: "The export failed."))
        }
        let note = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "X-Mokun-Export-Note")
        return DesignExportFile(data: data, note: DesignExportNote.parse(note))
    }
}

extension MokunAPIService {
    /// The end of the source the model has streamed so far for a page it is writing; nil when the
    /// runtime has no draft of it (a read that fails leaves the text already shown).
    func designDraftSource(sessionId: String, ref: String) async -> String? {
        guard let url = DesignPreviewRoute.draftSourceURL(baseURL: baseURL, sessionId: sessionId, ref: ref) else { return nil }
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return String(decoding: data, as: UTF8.self)
    }
}

extension MokunAPIService {
    /// A runaway bound on one design-system import, above the runtime's own worst case
    /// (two deck renders, each Quick Look ≤ 180 s then LibreOffice ≤ 540 s, plus icon sheets).
    static let designSystemImportTimeout: TimeInterval = 30 * 60

    /// The video options of an export: only recordings take them; `fit` is the runtime's default view.
    static func recordingQuery(format: DesignExportFormat, duration: Int?, device: String?) -> [URLQueryItem] {
        guard format.isRecording else { return [] }
        var items: [URLQueryItem] = []
        if let duration { items.append(URLQueryItem(name: "duration", value: String(duration))) }
        if let device, device != DesignPreviewDevice.fit.id { items.append(URLQueryItem(name: "device", value: device)) }
        return items
    }
}

