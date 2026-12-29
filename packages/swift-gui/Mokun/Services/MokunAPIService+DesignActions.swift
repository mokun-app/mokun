// MokunAPIService+DesignActions.swift
// `requestDesignAction`: the runtime words the request and sends it into the page's chat.
// `listAlikeDesignElements`: which elements a style change of one can reach.

import Foundation
import MokunGUIKit

extension MokunAPIService {
    func requestDesignAction(
        _ kind: DesignActionKind, ref: String, other: DesignPreviewPage?, changed: DesignPageDrift?,
        view: DesignViewState, sessionId: String, clientMessageId: String, second: DesignSecondVersion?
    ) async throws {
        var params: [String: Any] = [
            "kind": kind.rawValue, "ref": ref, "locale": UiLocaleHeader.value(), "clientMessageId": clientMessageId,
            "view": view.wireValue
        ]
        // A restyle names what changed in the design system (the page's drift).
        if let changed { params["changed"] = ["components": changed.components, "tokens": changed.tokens] }
        if let second {
            params["differ"] = second.differ.rawValue
            if let message = second.message { params["message"] = message }
        }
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

    func listAlikeDesignElements(
        ref: String, selector: String, props: [String: String]?, previous: [String: String]?, sessionId: String
    ) async throws -> DesignAlikeElements {
        var params: [String: Any] = ["ref": ref, "selector": selector]
        if let props { params["props"] = props }
        if let previous { params["previous"] = previous }
        let result = try await performActionRaw(method: "listAlikeDesignElements", params: params, sessionId: sessionId) as? [String: Any]
        guard let result else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw DesignFailure(result, fallback: String(localized: "The change could not be saved."))
        }
        return DesignAlikeElements(
            selectors: result["selectors"] as? [String] ?? [],
            kept: (result["kept"] as? [Any])?.count ?? 0,
            own: result["own"] as? [String: String] ?? [:]
        )
    }
}
