import MokunGUIKit
import Foundation

// The refine loop's runtime calls (`designPageHistory`, `undoDesignPage`,
// `redoDesignPage`, `requestDesignAction` with `kind: "quickEdit"`) and the take-over
// of a copied page's newer version (`previewTakeOver`, `takeOver`). All of
// them are session-scoped: they act on the chat the page belongs to.

/// A design method's failure (`{success: false, code, error}`): `message` is
/// already in the user's language, so it is shown as is; callers branch on `code`.
struct DesignFailure: LocalizedError, Equatable {
    let code: String?
    let message: String
    /// A `stale` refusal's answer: the page's write time now.
    let modifiedAtMs: Double?

    init(_ result: Any?, fallback: String) {
        let record = result as? [String: Any]
        modifiedAtMs = (record?["modifiedAtMs"] as? NSNumber)?.doubleValue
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

extension MokunAPIService {
    func designPageHistory(ref: String, sessionId: String) async throws -> DesignPageHistory {
        let raw: Any?
        do {
            raw = try await performActionRaw(method: "designPageHistory", params: ["ref": ref], sessionId: sessionId)
        } catch {
            // A runtime before the history has none to offer: the steps stay unavailable.
            if APIError.isUnknownAction(error) { return DesignPageHistory() }
            throw error
        }
        if let result = raw as? [String: Any], result["success"] as? Bool != true {
            throw DesignFailure(result, fallback: String(localized: "The history could not be read."))
        }
        return DesignPageHistory.decode(raw)
    }

    func stepDesignPage(
        _ step: DesignHistoryStep, ref: String, expectedId: String?, sessionId: String
    ) async throws -> DesignPageStepAnswer {
        var params: [String: Any] = ["ref": ref]
        if let expectedId { params["expectedId"] = expectedId }
        let raw = try await performActionRaw(method: step.wireMethod, params: params, sessionId: sessionId)
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(
                result,
                fallback: step == .undo
                    ? String(localized: "The change could not be undone.")
                    : String(localized: "The change could not be redone.")
            )
        }
        return DesignPageStepAnswer.decode(result)
    }

    func requestQuickEdit(_ request: DesignQuickEditRequest) async throws -> DesignQuickEditOutcome {
        let raw = try await performActionRaw(
            method: "requestDesignAction",
            params: [
                "kind": "quickEdit", "ref": request.ref, "elements": request.elements, "message": request.message,
                "surface": request.surface, "locale": UiLocaleHeader.value(),
                "clientMessageId": request.clientMessageId, "view": request.view.wireValue
            ],
            sessionId: request.sessionId
        )
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The change could not be made."))
        }
        return DesignQuickEditOutcome.decode(result)
    }

    func attachDesignImage(path: String, sessionId: String) async throws -> AttachActionOutcome {
        try await attach(path: path, sessionId: sessionId)
    }

    /// What the runtime says the Canvas's pinned page is (`canvasPageKind`); nil for a file that is no page of
    /// this session, or from a runtime that does not name kinds yet (the page then has no tools).
    func canvasPageFacts(ref: String, sessionId: String) async -> CanvasPageFacts? {
        let raw = try? await performActionRaw(method: "canvasPageKind", params: ["ref": ref], sessionId: sessionId)
        return CanvasPageFacts.decode(ref: ref, raw)
    }

    func previewTakeOver(ref: String, sessionId: String) async throws -> TakeOverPreview {
        let raw = try await performActionRaw(method: "previewTakeOver", params: ["ref": ref], sessionId: sessionId)
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard let preview = TakeOverPreview.decode(result) else {
            throw DesignFailure(result, fallback: String(localized: "The differences could not be read."))
        }
        return preview
    }

    func takeOver(_ request: TakeOverRequest, ref: String, sessionId: String) async throws -> TakeOverAnswer {
        var params: [String: Any] = ["ref": ref, "choice": request.choice]
        if !request.resolutions.isEmpty { params["resolutions"] = request.resolutions }
        if let at = request.expectedModifiedAtMs { params["expectedModifiedAtMs"] = at }
        let raw = try await performActionRaw(method: "takeOver", params: params, sessionId: sessionId)
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard let answer = TakeOverAnswer.decode(result) else {
            throw DesignFailure(result, fallback: String(localized: "The newer version could not be taken over."))
        }
        return answer
    }
}

extension MokunAPIService: TakeOverProviding {}

extension MokunAPIService: CanvasCompareClient {
    /// A code mockup against the running route at the Canvas's device (`compareMockupWithApp`); a call that
    /// never got an answer reads as a failure, never throws.
    func compareMockupWithApp(
        ref: String, address: String, device: String, confirmedHost: String?, sessionId: String
    ) async -> CanvasCompareOutcome {
        var params: [String: Any] = ["ref": ref, "url": address]
        if let device = CanvasCompareModel.wireDevice(device) { params["device"] = device }
        if let confirmedHost { params["confirmedHost"] = confirmedHost }
        do {
            return .decode(try await performActionRaw(method: "compareMockupWithApp", params: params, sessionId: sessionId))
        } catch {
            return .failed(DesignFailure.text(error))
        }
    }
}
