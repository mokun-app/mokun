// DesignCommentsStore.swift
// Comment pins of the page the Design tab previews. The element comes from the one select mode
// (`DesignSelectStore`, the page agent's pick); pins live in the runtime
// (`updateArtifactComments`, a revisioned store) and a Send is the runtime's own
// request (`sendArtifactComments`): it words the chat message and marks the
// pins sent. The page agent draws the open pins as
// numbered markers (`DesignPreviewHost.setMarkers`); every comment write
// bumps `workspaceFilesRevision`, which reads them again. Nothing is stored
// or decided client-side. Mirrors Tauri `app/use-design-comments.ts`.

import Foundation
import Observation

/// A pin's element (runtime `DomCommentAnchor`), viewport CSS px.
struct DesignPinAnchor: Equatable {
    let selector: String
    let label: String
    let rect: DesignPreviewRect
    let viewportWidth: Double
    let viewportHeight: Double

    static func decode(_ value: Any?) -> DesignPinAnchor? {
        guard let record = value as? [String: Any],
              let selector = record["selector"] as? String, !selector.isEmpty else { return nil }
        let rect = record["rect"] as? [String: Any] ?? [:]
        let viewport = record["viewport"] as? [String: Any] ?? [:]
        func num(_ dict: [String: Any], _ key: String) -> Double {
            guard let value = (dict[key] as? NSNumber)?.doubleValue, value.isFinite else { return 0 }
            return value
        }
        let label = record["label"] as? String ?? ""
        return DesignPinAnchor(
            selector: selector,
            label: label.isEmpty ? selector : label,
            rect: DesignPreviewRect(x: num(rect, "x"), y: num(rect, "y"), width: max(0, num(rect, "width")), height: max(0, num(rect, "height"))),
            viewportWidth: num(viewport, "width"),
            viewportHeight: num(viewport, "height")
        )
    }

    var wireValue: [String: Any] {
        [
            "selector": selector,
            "label": label,
            "rect": rect.wireValue,
            "viewport": ["width": viewportWidth, "height": viewportHeight]
        ]
    }
}

struct DesignPin: Equatable, Identifiable {
    let id: String
    let anchor: DesignPinAnchor
    let text: String
    /// `user` or `mokun`.
    let author: String
    let resolved: Bool
    let sentAt: String?
    /// The runtime could not find the pin's element in the page any more.
    let detached: Bool
    /// Where in a motion page's film the pin was placed; nil on any other page.
    var moment: DesignMotionMoment? = nil
}

struct DesignPinSend: Equatable {
    let ids: [String]
}

struct DesignPins: Equatable {
    var revision = 0
    var pins: [DesignPin] = []
    /// The open pins a "Send all" would carry; nil when nothing is open.
    var send: DesignPinSend?
    /// A send answered that its message waits behind the turn that is running.
    var queued = false

    static let empty = DesignPins()

    var openPins: [DesignPin] { pins.filter { !$0.resolved } }

    /// Open pins whose element is still in the page: the ones the agent draws
    /// and numbers. A detached pin is listed, never marked at a stale box.
    var attachedOpenPins: [DesignPin] { openPins.filter { !$0.detached } }

    /// The number each marker on the page shows, by pin id. A repeated id keeps its first number.
    var markerNumbers: [String: Int] {
        Dictionary(attachedOpenPins.enumerated().map { ($1.id, $0 + 1) }, uniquingKeysWith: { first, _ in first })
    }

    /// Reads a `listArtifactComments` / `updateArtifactComments` result.
    static func decode(_ value: Any?) -> DesignPins {
        guard let record = value as? [String: Any] else { return .empty }
        let pins = (record["comments"] as? [[String: Any]] ?? []).compactMap { entry -> DesignPin? in
            guard let id = entry["id"] as? String, !id.isEmpty,
                  let anchor = DesignPinAnchor.decode(entry["anchor"]) else { return nil }
            let sentAt = entry["sentAt"] as? String
            return DesignPin(
                id: id,
                anchor: anchor,
                text: entry["text"] as? String ?? "",
                author: entry["author"] as? String == "mokun" ? "mokun" : "user",
                resolved: entry["resolved"] as? Bool == true,
                sentAt: sentAt?.isEmpty == false ? sentAt : nil,
                detached: entry["detached"] as? Bool == true,
                moment: DesignMotionMoment.decode(at: entry["at"], scene: entry["scene"])
            )
        }
        var send: DesignPinSend?
        if let raw = record["send"] as? [String: Any], let ids = raw["ids"] as? [Any] {
            send = DesignPinSend(ids: ids.compactMap { $0 as? String })
        }
        let revision = (record["revision"] as? NSNumber)?.intValue ?? 0
        return DesignPins(revision: revision, pins: pins, send: send, queued: record["queued"] as? Bool == true)
    }
}

/// One pin op of `updateArtifactComments`.
enum DesignPinOp: Equatable {
    /// `moment`: the film time and scene of a pin placed on a motion page.
    case add(anchor: DesignPinAnchor, text: String, moment: DesignMotionMoment? = nil)
    case update(id: String, resolved: Bool)
    case remove(id: String)

    var wireValue: [String: Any] {
        switch self {
        case .add(let anchor, let text, let moment):
            let pin: [String: Any] = ["op": "add", "anchor": anchor.wireValue, "text": text]
            return pin.merging(moment?.wireValue ?? [:]) { first, _ in first }
        case .update(let id, let resolved): return ["op": "update", "id": id, "resolved": resolved]
        case .remove(let id): return ["op": "remove", "id": id]
        }
    }
}

/// An `updateArtifactComments` answer: the pins now, and whether the ops hit a stale revision.
struct DesignPinsUpdate: Equatable {
    let pins: DesignPins
    let conflict: Bool

    static func decode(_ value: Any?) -> DesignPinsUpdate {
        DesignPinsUpdate(
            pins: DesignPins.decode(value),
            conflict: (value as? [String: Any])?["conflict"] as? Bool == true
        )
    }
}

@MainActor
@Observable
final class DesignCommentsStore {
    private(set) var pins: DesignPins = .empty {
        didSet { preview?.setMarkers(DesignPreviewMarker.openPins(pins)) }
    }
    /// A just-selected element waiting for its comment text (the select card).
    private(set) var pending: DesignPinAnchor?
    /// Where in the film the pending element was picked (a motion page only).
    private(set) var pendingMoment: DesignMotionMoment?
    /// The note just filed on the pending element: its card says so until it is dismissed or acted on.
    private(set) var filedNoteId: String?
    private(set) var error: String?
    /// A send is on its way: a second click never sends the comments twice, whichever page is shown
    /// again meanwhile (a send outlives a change of target).
    var isSending: Bool { sendsInFlight > 0 }
    private var sendsInFlight = 0
    /// The pins a handed-over turn is working on: their cards read "Mokun is working on this" until that turn ends.
    private(set) var workingPinIds: Set<String> = []
    /// Pins whose message waits behind the running turn.
    private(set) var queuedPinIds: Set<String> = []
    /// The turn that was running when they were queued has not ended yet.
    @ObservationIgnored private var queuedBehindTurn = false
    @ObservationIgnored private var turn = DesignTurnWatch()
    @ObservationIgnored private var chatRunning = false

    @ObservationIgnored weak var client: (any DesignTabClient)?
    /// Where the pins show as markers.
    @ObservationIgnored weak var preview: DesignPreviewHost?
    @ObservationIgnored private var target: DesignActionTarget?
    @ObservationIgnored private var loadTask: Task<Void, Never>?
    @ObservationIgnored private let submissions = SerialTaskQueue()

    /// Open pins not sent to Mokun yet.
    var unsentCount: Int { pins.openPins.filter { $0.sentAt == nil }.count }

    /// The previewed page (nil while no design preview shows): reloads its pins.
    func setTarget(sessionId: String?, path: String?) {
        let next = sessionId.flatMap { sid in path.map { DesignActionTarget(sessionId: sid, ref: $0) } }
        guard next != target else { return }
        target = next
        pins = .empty
        workingPinIds = []
        queuedPinIds = []
        turn.disarm()
        cancelPending()
        error = nil
        refresh()
    }

    func clearError() { error = nil }

    /// The chat started or stopped generating: when the turn the notes went on as is over, the cards go back to "Sent".
    func turnRunning(_ running: Bool) {
        chatRunning = running
        if !queuedPinIds.isEmpty {
            if !running {
                queuedBehindTurn = false
            } else if !queuedBehindTurn {
                workingPinIds.formUnion(queuedPinIds)
                queuedPinIds = []
                turn.arm(chatRunning: true)
            }
        }
        if turn.observe(running) {
            workingPinIds = []
            // The turn may have carried notes out: the runtime says which.
            refresh()
        }
    }

    /// Reads the pins again (a comment write anywhere bumps the files revision).
    func refresh() {
        loadTask?.cancel()
        guard let started = target, let client else { return }
        loadTask = Task { [weak self] in
            guard let loaded = try? await client.listArtifactComments(sessionId: started.sessionId, path: started.ref),
                  !Task.isCancelled, let self, self.isCurrent(started) else { return }
            // An older revision never replaces a newer one an update already brought.
            if loaded.revision >= self.pins.revision { self.pins = loaded }
        }
    }

    private func isCurrent(_ started: DesignActionTarget) -> Bool { started.samePage(as: target) }

    /// The select card's Comment: the element waits for its text.
    func begin(_ anchor: DesignPinAnchor, moment: DesignMotionMoment? = nil) {
        error = nil
        filedNoteId = nil
        pending = anchor
        pendingMoment = moment
    }

    func cancelPending() {
        pending = nil
        pendingMoment = nil
        filedNoteId = nil
    }

    /// Saves the pending pin; the element and the text stay until the runtime
    /// took them, so a refused save (with its reason in `error`) loses nothing.
    /// Filing changes nothing on the page, so the card stays on the element (`filedNoteId`) until the note goes
    /// to Mokun or is dismissed; an answer that names no new pin closes it.
    @discardableResult
    func add(text: String) async -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let anchor = pending, !trimmed.isEmpty, let started = target else { return false }
        error = nil
        let moment = pendingMoment
        let known = Set(pins.pins.map(\.id))
        guard let now = await apply([.add(anchor: anchor, text: trimmed, moment: moment)], baseRevision: pins.revision, on: started) else { return false }
        guard isCurrent(started), pending == anchor else { return true }
        if let added = now.pins.last(where: { !known.contains($0.id) }) {
            filedNoteId = added.id
        } else {
            cancelPending()
        }
        return true
    }

    /// Hands the filed note to Mokun; true once it went out.
    func sendFiledNote() async -> Bool {
        guard let id = filedNoteId, let chat = target?.sessionId else { return false }
        error = nil
        await send(chatSessionId: chat, pinIds: [id])
        return error == nil
    }

    func resolve(_ id: String) { submit([.update(id: id, resolved: true)]) }

    func reopen(_ id: String) { submit([.update(id: id, resolved: false)]) }

    func remove(_ id: String) { submit([.remove(id: id)]) }

    /// Sends the pins through the runtime into the chat that owns the page (shown
    /// first, so the answer appears where the user looks); the runtime marks them
    /// sent and answers with the pins left. One send at a time. `pinIds` sends
    /// only those pins; nil sends every open pin.
    func send(chatSessionId: String?, pinIds: [String]? = nil) async {
        guard pinIds != nil || pins.send != nil, let client, let started = target, !isSending else { return }
        let carried = pinIds ?? pins.send?.ids ?? []
        sendsInFlight += 1
        error = nil
        defer { sendsInFlight -= 1 }
        do {
            if let chatSessionId { try await client.focusDesignChat(sessionId: chatSessionId) }
            let left = try await client.sendArtifactComments(
                sessionId: started.sessionId, path: started.ref, pinIds: pinIds,
                chatSessionId: chatSessionId, clientMessageId: UUID().uuidString
            )
            // The pins show only while their page is still the one on screen.
            if isCurrent(started) {
                loadTask?.cancel()
                pins = left
                if left.queued {
                    queuedPinIds.formUnion(carried)
                    queuedBehindTurn = chatRunning
                } else {
                    workingPinIds.formUnion(carried)
                    turn.arm(chatRunning: chatRunning)
                }
            }
        } catch {
            if isCurrent(started) { self.error = DesignFailure.text(error) }
        }
    }

    private func submit(_ ops: [DesignPinOp]) {
        guard let started = target else { return }
        let base = pins.revision
        submissions.enqueue { [weak self] in _ = await self?.apply(ops, baseRevision: base, on: started) }
    }

    /// Ops apply on the revision the client saw; a conflict re-applies them
    /// once on the returned revision, a second one is a failure. The answer
    /// shows only while `started` is still the page on screen.
    @discardableResult
    func apply(_ ops: [DesignPinOp], baseRevision: Int, on started: DesignActionTarget? = nil) async -> DesignPins? {
        guard let started = started ?? target, let client else { return nil }
        // An update answer supersedes a listing still in flight.
        if isCurrent(started) { loadTask?.cancel() }
        var revision = baseRevision
        do {
            for attempt in 0..<2 {
                let update = try await client.updateArtifactComments(
                    sessionId: started.sessionId, path: started.ref, baseRevision: revision, ops: ops
                )
                if isCurrent(started) { pins = update.pins }
                guard update.conflict else { return update.pins }
                if attempt == 0 {
                    revision = update.pins.revision
                } else if isCurrent(started) {
                    error = String(localized: "The comments changed at the same time. Try again.")
                }
            }
            return nil
        } catch {
            if isCurrent(started) { self.error = DesignFailure.text(error) }
            return nil
        }
    }
}
