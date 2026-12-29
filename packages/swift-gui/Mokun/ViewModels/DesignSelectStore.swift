// DesignSelectStore.swift
// The Design tab's one selection: an element picked in the preview gets the selection bar over it (the
// grips of its kind, one sentence, Comment). The Design tab keeps the page agent in its sticky
// edit mode (`arm`), so a plain click always picks; the chat Canvas starts one one-shot pick (`start`)
// because its pages are live and may be apps. The page agent answers a pick with the element, its
// selector and its text and computed style; one pick serves the bar, the edit session
// (`DesignEditStore.begin`), the comment composer and the chat's reference chip (`chatReference`, admitted
// by `admitDesignElementReference` when a message is sent). The agent keeps the selection outlined while the page scrolls.
// The Design preview has one page mode per open design (`DesignPageMode`): Edit is the sticky pick, Comment
// opens the comment form for the clicked element and nothing else, Operate hands the page its pointer and
// keys. Changing it sends nothing to Mokun and keeps a note being written.
// Mirrors Tauri `app/use-design-select.ts`.
//
// A Shift-, Cmd- or Ctrl-click collects instead (`collected`): the agent keeps the mode on and outlines
// every element; the bar shows their count and the sentence field (one reference, `elements`), its x or
// Esc drops the selection.

import Foundation
import Observation

/// What a click on the Design preview's page does (`design.mode.*` in `contracts/ui-actions.json`).
enum DesignPageMode: CaseIterable, Sendable {
    case edit, comment, operate

    var action: MokunAction {
        switch self {
        case .edit: .designModeEdit
        case .comment: .designModeComment
        case .operate: .designModeOperate
        }
    }

    var shortcut: MokunFixedShortcut {
        switch self {
        case .edit: .designModeEdit
        case .comment: .designModeComment
        case .operate: .designModeOperate
        }
    }

    /// The mode a bare key (no modifier) names.
    static func pressed(_ key: String, hasModifiers: Bool) -> DesignPageMode? {
        guard !hasModifiers else { return nil }
        return allCases.first { $0.shortcut.spec.hasPrefix("\(key.lowercased())|") }
    }
}

@MainActor
@Observable
final class DesignSelectStore {
    /// Waiting for the user's click in the preview (a one-shot pick).
    private(set) var isPicking = false
    /// The surface wants the page's pointer for picking (a page is shown and nothing locks it); what a click
    /// then does is `pageMode`.
    private(set) var isArmed = false
    /// What a click on the page does; one per open design, Edit when another page is shown.
    private(set) var pageMode: DesignPageMode = .edit
    /// The comment composer of the picked element is open.
    private(set) var isCommenting = false
    /// The picked element; the bar sits over it.
    private(set) var picked: DesignEditTarget?
    /// The agent's description of it.
    private(set) var pick: DesignPreviewPick?
    /// The selection a Shift-/Cmd-/Ctrl-click is collecting (the latest `picked`, which names every element).
    private(set) var collected: DesignPreviewPick?
    /// Where in a motion page's film the element was picked: a comment on it pins that moment.
    private var pickedMoment: DesignMotionMoment?
    /// Why the last pick failed — shown in the preview bar, not in a closed bar.
    private(set) var error: String?
    /// The pick whose reference chip the user removed (`chatReference`).
    private var dismissedChatReference: DesignPreviewPick?

    @ObservationIgnored weak var comments: DesignCommentsStore?
    @ObservationIgnored weak var edits: DesignEditStore?
    /// Its "Changed by Mokun" tag goes with the user's next click on the page or pick.
    @ObservationIgnored weak var quickEdit: DesignQuickEditStore?
    @ObservationIgnored weak var preview: DesignPreviewHost?
    @ObservationIgnored weak var client: (any DesignTabClient)?
    /// What the preview shows now, sent with a reference (set by the tab store; empty by default).
    @ObservationIgnored var viewState: () -> DesignViewState = { DesignViewState() }

    /// Whether the picked element can be changed by hand.
    let reach = DesignElementReach()

    var hasSelection: Bool { picked != nil }
    var isPickedUnreachable: Bool { reach.isUnreachable(picked?.anchor.selector) }
    var acceptsPicks: Bool { isPicking || (isArmed && pageMode != .operate) }
    /// A comment form is open on an element a Comment-mode click named: no selection, no bar.
    var isCommentOnly: Bool { isCommenting && picked == nil }
    /// Elements collected so far; 0 outside collecting.
    var collectedCount: Int { collected?.selection.count ?? 0 }
    var isCollecting: Bool { collected != nil }

    /// Starts one pick (the Canvas's Select); a pick is one-shot.
    func start() {
        close()
        error = nil
        isPicking = true
        preview?.setMode(.edit)
    }

    /// Turns the page's picking on or off; off also takes the selection away.
    func setArmed(_ armed: Bool) {
        guard armed != isArmed else { return }
        isArmed = armed
        if armed {
            applyPageMode()
        } else {
            close()
            preview?.setMode(.none)
        }
    }

    /// The page agent's mode for `pageMode`: Edit is sticky, Comment picks once per click (`adopt` arms it
    /// again), Operate leaves the page alone.
    private func applyPageMode() {
        switch pageMode {
        case .edit: preview?.setMode(.edit, sticky: true)
        case .comment: preview?.setMode(.comment)
        case .operate: preview?.setMode(.none)
        }
    }

    /// The mode switch and its keys. A selection ends with the change, unless a note is being written: the
    /// form and its text stay until the note is saved or closed.
    func setPageMode(_ next: DesignPageMode) {
        guard next != pageMode else { return }
        pageMode = next
        guard isArmed else { return }
        if !isCommenting { close() }
        applyPageMode()
    }

    /// Esc while picking (in the page, which already left the mode, or in the chrome).
    func cancelPicking() {
        guard isPicking else { return }
        isPicking = false
        dropCollected()
        if preview?.mode != DesignPreviewMode.none { preview?.setMode(.none) }
    }

    /// Esc in the page ended the agent's mode; Comment mode is the user's choice until they leave it, so it is armed again.
    func pageEscaped() {
        cancelPicking()
        if isArmed, pageMode == .comment { applyPageMode() }
    }

    /// A Shift-/Cmd-/Ctrl-click added or took out an element: the mode stays on, the bar shows the count.
    func collect(_ answer: DesignPreviewPick) {
        guard acceptsPicks else { return }
        quickEdit?.dismissChanged()
        error = nil
        if answer != dismissedChatReference { dismissedChatReference = nil }
        collected = answer
    }

    /// The collected selection shrank to nothing; picking goes on.
    func collectionEmptied() {
        collected = nil
    }

    /// A click on empty page area: the selection goes, and with it the last "Changed by Mokun" tag.
    func deselect() {
        quickEdit?.dismissChanged()
        close()
    }

    /// `pick` is still what the bar shows (a sentence sent from it may end the selection only then).
    func isShowing(_ answer: DesignPreviewPick) -> Bool {
        pick == answer || collected == answer
    }

    /// The bar's x: the selection goes (a one-shot mode ends, the sticky one stays).
    func cancelCollecting() {
        guard isCollecting else { return }
        if isPicking { cancelPicking() } else { close() }
    }

    private func dropCollected() {
        guard collected != nil else { return }
        collected = nil
        preview?.setSelection(nil)
    }

    /// The page took no pick: the element lies in a shadow root or an embedded
    /// frame, which no selector of the page source reaches. Picking goes on.
    func refusePick(_ reason: DesignPreviewPickRefusal) {
        guard acceptsPicks else { return }
        error = reason.message
    }

    /// The page agent's answer to the pick.
    func adopt(_ answer: DesignPreviewPick) {
        guard acceptsPicks else { return }
        // A one-shot pick ends the agent's mode by itself.
        let oneShot = isPicking
        isPicking = false
        guard pageMode == .comment, isArmed, !oneShot else { return take(answer) }
        takeForComment(answer)
        applyPageMode()
    }

    /// A Comment-mode click: the element is outlined and its comment form opens. A note being written moves
    /// to the new element with its text (the form keeps it).
    private func takeForComment(_ answer: DesignPreviewPick) {
        // The bar's own note is still open: its text is not given to another element.
        guard picked == nil else { return }
        quickEdit?.dismissChanged()
        collected = nil
        guard let anchor = answer.anchor else {
            error = String(localized: "That element cannot be selected.")
            return
        }
        error = nil
        pick = answer
        pickedMoment = preview?.motionMoment
        preview?.setSelection(answer.selector)
        isCommenting = true
        comments?.begin(anchor, moment: pickedMoment)
    }

    /// A pick whose mode its host already ended (the chat Canvas owns its picking state): the bar takes it,
    /// with the comment composer open when the tool that picked it was Comment.
    func take(_ answer: DesignPreviewPick, opensComment: Bool = false) {
        quickEdit?.dismissChanged()
        // A plain click replaces what was collected.
        collected = nil
        guard let anchor = answer.anchor else {
            picked = nil
            error = String(localized: "That element cannot be selected.")
            return
        }
        error = nil
        if answer != dismissedChatReference { dismissedChatReference = nil }
        isCommenting = false
        comments?.cancelPending()
        picked = DesignEditTarget(anchor: anchor, text: answer.text, style: answer.style, runs: answer.runs, image: answer.image)
        pick = answer
        pickedMoment = preview?.motionMoment
        preview?.setSelection(answer.selector)
        if let picked {
            edits?.begin(picked)
            // What the runtime cannot write offers neither grips on the page nor typing into it.
            reach.check(picked, page: edits?.page, client: client) { [weak self] in
                self?.preview?.setDirectEdit(false)
                self?.preview?.setTextEditing(nil)
            }
        }
        if opensComment { beginComment() }
    }

    /// A reorder gave the picked element another selector: the bar, Edit and the chat reference follow it.
    func follow(movedTo selector: String) {
        guard let current = picked, current.anchor.selector != selector else { return }
        let moved = pick?.moved(to: selector)
        if dismissedChatReference == pick { dismissedChatReference = moved }
        picked = current.moved(to: selector)
        pick = moved
        edits?.follow(movedTo: selector)
    }

    /// The bar's Comment: the element waits for its text.
    func beginComment() {
        guard let picked else { return }
        isCommenting = true
        comments?.begin(picked.anchor, moment: pickedMoment)
    }

    /// The comment composer closed without a comment being sent on; the draft text stays with the bar.
    func endComment() {
        guard isCommenting else { return }
        isCommenting = false
        comments?.cancelPending()
        // A note open while the mode changed takes its selection with it once it is done.
        if picked == nil || pageMode != .edit { close() }
    }

    /// The element the page's chat carries as context without a step of the user's: the collected selection, else
    /// the pick, in Edit mode. It is provisional — nothing reaches the runtime until a message is sent — and it
    /// goes with the pick, or when the user took its chip away.
    var chatReference: DesignPreviewPick? {
        guard pageMode == .edit, let current = collected ?? pick, current != dismissedChatReference else { return nil }
        return current
    }

    /// The chip's x: the reference stays away for this pick.
    func dismissChatReference() {
        dismissedChatReference = chatReference
    }

    /// A message is being sent: the reference is admitted to the runtime as one attachment of `sessionId`, and
    /// travels with that message only. Nil when nothing is referenced.
    func admitChatReference(page: DesignPreviewPage, sessionId: String) async -> AttachActionOutcome? {
        guard let client, let asked = chatReference else { return nil }
        // What the viewer shows when the user sends, not when the answer arrives.
        let view = viewState()
        let outcome = await client.admitDesignElementReference(ref: page.ref, pick: asked, view: view, sessionId: sessionId)
        if case .attached = outcome { dismissedChatReference = asked }
        return outcome
    }

    /// The selection's work is done or it is closed: its edit session writes what is pending, a one-shot
    /// mode ends; the sticky mode stays on.
    func close() {
        if isPicking { preview?.setMode(.none) }
        if edits?.mode == .editing { edits?.end() }
        comments?.cancelPending()
        if picked != nil || collected != nil || pick != nil { preview?.setSelection(nil) }
        isPicking = false
        isCommenting = false
        picked = nil
        pick = nil
        collected = nil
        pickedMoment = nil
        dismissedChatReference = nil
        reach.clear()
    }

    /// A page change: no bar stays on a page it was not picked on.
    func reset() {
        isPicking = false
        isArmed = false
        pageMode = .edit
        isCommenting = false
        picked = nil
        pick = nil
        collected = nil
        pickedMoment = nil
        dismissedChatReference = nil
        error = nil
        reach.clear()
    }

    func clearError() { error = nil }
}

/// What the selection card calls a picked element. The preview agent labels a pick `tag · shown text`
/// (the model's heading); the user reads the tag as a plain word ("Heading · Welcome"). The table is
/// `contracts/design-element-names.json` (pinned by `DesignPreviewLogicTests`, mirrored in Tauri
/// `design-element-name.ts`); a label that does not start with a tag stays as it is.
enum DesignElementName {
    static let kinds: [String: String] = [
        "h1": "heading", "h2": "heading", "h3": "heading", "h4": "heading", "h5": "heading", "h6": "heading",
        "p": "text", "blockquote": "text", "button": "button",
        "img": "image", "picture": "image", "svg": "image", "a": "link",
    ]

    /// The tag, an optional `#id`, then the end, the ` · ` before the shown text, or a ` +N` count.
    private static let tagPrefix = try? NSRegularExpression(pattern: #"^([a-z][a-z0-9]*)(?:#[^\s·]+)?(?=$| · | \+\d+$)"#)

    static func kind(ofTag tag: String) -> String { kinds[tag] ?? "element" }

    static func word(forKind kind: String) -> String {
        switch kind {
        case "heading": return String(localized: "Heading")
        case "text": return String(localized: "Text")
        case "button": return String(localized: "Button")
        case "image": return String(localized: "Image")
        case "link": return String(localized: "Web link")
        default: return String(localized: "Element")
        }
    }

    /// `h1 · Welcome` reads "Heading · Welcome", `button#buy` "Button"; any other label is returned unchanged.
    static func plain(_ label: String) -> String {
        let whole = NSRange(label.startIndex..., in: label)
        guard let match = tagPrefix?.firstMatch(in: label, range: whole),
              let tag = Range(match.range(at: 1), in: label),
              let end = Range(match.range, in: label) else { return label }
        return word(forKind: kind(ofTag: String(label[tag]))) + label[end.upperBound...]
    }
}
