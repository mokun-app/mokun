import Foundation

enum ChatCanvasPin: Equatable {
    case idle
    case missing(path: String)
    case ready(InspectorArtifact)
}

/// Canvas column of a chat or a code session. Mirrors `WorkspaceEditorStore`: session-scoped, in-app
/// only (survives session switch, not relaunch). Views stay thin.
@MainActor
@Observable
final class ChatCanvasStore {
    // Per-session state holds only non-default values, so a closed or untouched session keeps no entry.
    private var pinPathBySession: [String: String] = [:]
    private var openBySession: [String: Bool] = [:]
    private var expandedBySession: [String: Bool] = [:]
    /// The page's device view and zoom (`DesignPreviewDevice` ids, `DesignCanvasZoom`).
    private var deviceBySession: [String: String] = [:]
    private var zoomBySession: [String: DesignCanvasZoom] = [:]
    private var showingSourceBySession: [String: Bool] = [:]
    private var reloadTokenBySession: [String: Int] = [:]
    /// Sessions whose Canvas the user opened and whose page has not taken the keyboard yet.
    private var focusWaitingSessions: Set<String> = []

    func pinPath(for sessionId: String?) -> String? {
        guard let sessionId, !sessionId.isEmpty else { return nil }
        return pinPathBySession[sessionId]
    }

    func isOpen(for sessionId: String?) -> Bool {
        guard let sessionId, !sessionId.isEmpty else { return false }
        return openBySession[sessionId] == true
    }

    func isExpanded(for sessionId: String?) -> Bool {
        guard isOpen(for: sessionId), let sessionId else { return false }
        return expandedBySession[sessionId] == true
    }

    func device(for sessionId: String?) -> String {
        guard let sessionId else { return DesignPreviewDevice.fit.id }
        return deviceBySession[sessionId] ?? DesignPreviewDevice.fit.id
    }

    func zoom(for sessionId: String?) -> DesignCanvasZoom {
        guard let sessionId else { return .fit }
        return zoomBySession[sessionId] ?? .fit
    }

    func isShowingSource(for sessionId: String?) -> Bool {
        guard let sessionId else { return false }
        return showingSourceBySession[sessionId] == true
    }

    func reloadToken(for sessionId: String?) -> Int {
        guard let sessionId else { return 0 }
        return reloadTokenBySession[sessionId] ?? 0
    }

    /// Pin an HTML artifact and show the column (keep expanded if already). `takesFocus` is false for a
    /// page that opens on its own (a turn wrote it): the user may be typing then.
    func open(path: String, sessionId: String?, takesFocus: Bool = true) {
        setPinPath(path, sessionId: sessionId)
        guard let sessionId, !sessionId.isEmpty else { return }
        openBySession[sessionId] = true
        showingSourceBySession.removeValue(forKey: sessionId)
        if takesFocus { focusWaitingSessions.insert(sessionId) } else { focusWaitingSessions.remove(sessionId) }
    }

    /// The user opened this session's Canvas and its page should get the keyboard.
    func wantsFocus(for sessionId: String?) -> Bool {
        guard let sessionId else { return false }
        return focusWaitingSessions.contains(sessionId)
    }

    /// The page view took the request (`DesignPreviewHost.requestFocus`).
    func takeFocusRequest(sessionId: String?) {
        guard let sessionId else { return }
        focusWaitingSessions.remove(sessionId)
    }

    func close(sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        openBySession.removeValue(forKey: sessionId)
        focusWaitingSessions.remove(sessionId)
        expandedBySession.removeValue(forKey: sessionId)
        showingSourceBySession.removeValue(forKey: sessionId)
    }

    func setExpanded(_ expanded: Bool, sessionId: String?) {
        guard isOpen(for: sessionId), let sessionId else { return }
        expandedBySession[sessionId] = expanded ? true : nil
    }

    /// Esc in the Canvas, one layer at a time: the select mode or its comment card, the card over the page, the
    /// expanded state, then the Canvas itself. Typed into the page (`closesCanvas` false) the page may use the key.
    func escape(sessionId: String?, design: ChatCanvasDesign, closesCanvas: Bool) {
        if design.isPicking || design.picked != nil {
            design.endPicking()
        } else if design.panel != nil {
            design.panel = nil
        } else if isExpanded(for: sessionId) {
            setExpanded(false, sessionId: sessionId)
        } else if closesCanvas {
            close(sessionId: sessionId)
        }
    }

    func toggleExpanded(sessionId: String?) {
        setExpanded(!isExpanded(for: sessionId), sessionId: sessionId)
    }

    func setDevice(_ device: String, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty, device != self.device(for: sessionId) else { return }
        deviceBySession[sessionId] = device == DesignPreviewDevice.fit.id ? nil : device
    }

    func setZoom(_ zoom: DesignCanvasZoom, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty, zoom != self.zoom(for: sessionId) else { return }
        zoomBySession[sessionId] = zoom == .fit ? nil : zoom
    }

    func setShowingSource(_ showing: Bool, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        showingSourceBySession[sessionId] = showing ? true : nil
    }

    func toggleSource(sessionId: String?) {
        setShowingSource(!isShowingSource(for: sessionId), sessionId: sessionId)
    }

    func reload(sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        reloadTokenBySession[sessionId, default: 0] += 1
    }

    func setPinPath(_ path: String?, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        let trimmed = path?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if trimmed.isEmpty {
            pinPathBySession.removeValue(forKey: sessionId)
            openBySession.removeValue(forKey: sessionId)
            expandedBySession.removeValue(forKey: sessionId)
            deviceBySession.removeValue(forKey: sessionId)
            zoomBySession.removeValue(forKey: sessionId)
            showingSourceBySession.removeValue(forKey: sessionId)
            reloadTokenBySession.removeValue(forKey: sessionId)
        } else {
            pinPathBySession[sessionId] = trimmed
        }
    }

    /// Never falls back to a different file — a missing pin is an empty state.
    func resolvePin(sessionId: String?, artifacts: [InspectorArtifact]) -> ChatCanvasPin {
        guard let pin = pinPath(for: sessionId) else { return .idle }
        let key = URL(fileURLWithPath: pin).standardizedFileURL.path
        if let match = artifacts.first(where: {
            URL(fileURLWithPath: $0.path).standardizedFileURL.path == key
        }) {
            return .ready(match)
        }
        if FileManager.default.fileExists(atPath: key) {
            return .ready(InspectorArtifact(id: key, path: key, source: String(localized: "Canvas pin"), origin: .generated))
        }
        return .missing(path: pin)
    }
}
