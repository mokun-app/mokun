// DesignEditStore.swift
// Edit mode and Tweaks of the Design tab: change a selected element's text or style (the selection bar,
// `DesignSelectStore`), or tune the page's design tokens — previewed live (the
// runtime answers `editDesignPage {preview: true}` with the preview
// stylesheet, the page agent shows it), written into the page by the runtime
// (`editDesignPage`, checkpointed). Every rule — which properties, where the
// change lands, what is refused — lives in the runtime
// (`design/design-edits.ts`); this holds the drafts, and `DesignEditStore+Flush.swift`
// writes them as the user goes (no save step).
// Mirrors Tauri `app/use-design-edit.ts`.

import AppKit
import Foundation
import Observation
import SwiftUI

/// A design token of the page (`getDesignPageTokens`): a `:root` custom property.
struct DesignToken: Equatable, Identifiable {
    enum Kind: String { case color, length, number, text }

    let name: String
    let value: String
    let kind: Kind
    let edited: Bool

    var id: String { name }

    static func decodeList(_ value: Any?) -> [DesignToken] {
        ((value as? [String: Any])?["tokens"] as? [[String: Any]] ?? []).compactMap { entry in
            guard let name = entry["name"] as? String, name.hasPrefix("--"),
                  let value = entry["value"] as? String else { return nil }
            return DesignToken(
                name: name,
                value: value,
                kind: Kind(rawValue: entry["kind"] as? String ?? "") ?? .text,
                edited: entry["edited"] as? Bool == true
            )
        }
    }
}

@MainActor
@Observable
final class DesignEditStore {
    enum Mode: Equatable { case off, editing, tweaking }

    /// What the session already wrote into the page: a draft equal to it is not pending, and it is what
    /// the next write names as the text it replaces.
    struct Written: Equatable {
        var style: [String: String] = [:]
        var text: String?
        var runs: [String]?
        var tokens: [String: String] = [:]
        var tweaks: [String: DesignTweakValue] = [:]
    }

    /// The drafts one flush sends, with what a failed write puts back.
    struct WriteBatch {
        let id: Int
        let session: Int
        let page: DesignActionTarget
        let changes: [DesignEditRequest]
        let before: Written
        let baseline: Double?
    }

    private(set) var mode: Mode = .off
    private(set) var target: DesignEditTarget?
    /// The user has typed into the picked text element since it was armed (the page tells nothing before the first change).
    private(set) var isTyping = false
    private(set) var tokens: [DesignToken] = []
    /// The controls the page declares for itself, shown before its raw tokens.
    private(set) var tweaks: [DesignTweak] = []
    /// Fine-tune is reading the page's tokens (until then "no tokens" is unknown, not true).
    private(set) var isLoadingTokens = false
    /// How many tokens and declared controls the previewed page has (nil until
    /// read): Fine-tune is offered only for a page that has some.
    private(set) var pageTokenCount: Int?
    /// How many controls the previewed page declares for itself (nil until read): the bar offers Controls
    /// only for a page that has some.
    private(set) var pageTweakCount: Int?
    private(set) var error: String?
    /// Writes queued or running; the controls stay live meanwhile.
    var pendingWrites = 0
    /// The changed text of the target (Edit mode).
    var draftText = ""
    /// The changed text nodes of an element with inline markup.
    var draftRuns: [String]?
    /// Style properties the user changed (Edit mode), by CSS name.
    var draftStyle: [String: String] = [:]
    /// Token values the user changed (Tweaks), by custom-property name.
    var draftTokens: [String: String] = [:]
    /// Declared controls the user changed, with their merged live preview.
    var tweakDrafts = DesignTweakDrafts()
    var written = Written()
    /// The previewed page (nil while no design preview shows): drafts belong to one page.
    private(set) var page: DesignActionTarget?

    /// How long the drafts rest before they are written: a burst of stepper clicks becomes one version.
    /// A design choice, not a measurement.
    static let settleInterval: Duration = .milliseconds(700)

    @ObservationIgnored weak var client: (any DesignTabClient)?
    /// Where the live preview shows.
    @ObservationIgnored weak var preview: DesignPreviewHost?
    /// Times a save until the preview shows the written page (`edit_painted`); nil: not timed.
    @ObservationIgnored weak var moments: DesignMomentClock?
    @ObservationIgnored var settle: Duration = DesignEditStore.settleInterval
    @ObservationIgnored var idleTask: Task<Void, Never>?
    @ObservationIgnored var writeChain: Task<Void, Never>?
    @ObservationIgnored var batchCount = 0
    /// Counts the open sessions: a failed write puts its drafts back only into the session that made it.
    @ObservationIgnored var session = 0
    /// The preview stylesheet of a retired session's drafts, kept on the page until its write is done.
    @ObservationIgnored var retiredSheets: [Int: String] = [:]
    @ObservationIgnored var latestWritten: [DesignActionTarget: Double] = [:]
    @ObservationIgnored private var previewInFlight = false
    /// Newest unsent preview per channel, in the order the drafts changed.
    @ObservationIgnored private var pendingPreviews: [DesignEditRequest] = []
    /// The preview stylesheet of the style drafts; it shows beside the token drafts' (`showPreviewStyles`).
    @ObservationIgnored private var styleCSS: String?
    /// How long a declared control waits for its next change before it asks for a preview.
    @ObservationIgnored var tweakDebounce: Duration = .milliseconds(90)
    @ObservationIgnored var tweakDebounces: [String: Task<Void, Never>] = [:]
    /// Bumped by every close: a live preview that answers after it belongs to
    /// a closed session and never shows on the page.
    @ObservationIgnored private var epoch = 0
    @ObservationIgnored private var tokenTask: Task<Void, Never>?
    @ObservationIgnored private var tokenGeneration = 0
    /// The page's write time as this session last saw it; a write that finds
    /// the page changed since is refused (`stale`).
    @ObservationIgnored var baseline: Double?
    /// The page's write time in the runtime's last answer to this session.
    @ObservationIgnored private var lastWritten: Double?

    /// The picture controls of an image pick (replace, description).
    let images = DesignImageEditor()

    init() {
        PendingWrites.register(self)
        images.edits = self
    }

    var isOpen: Bool { mode != .off }
    var isSaving: Bool { pendingWrites > 0 }

    /// The previewed page (nil while no design preview shows): drafts belong to one page.
    func setPage(sessionId: String?, ref: String?) {
        let next = sessionId.flatMap { sid in ref.map { DesignActionTarget(sessionId: sid, ref: $0) } }
        guard next != page else { return }
        retire()
        page = next
        lastWritten = nil
        close()
        pageTokenCount = nil
        pageTweakCount = nil
        tokenTask?.cancel()
        tokenGeneration += 1
        isLoadingTokens = false
        guard let next, let client else { return }
        let generation = tokenGeneration
        tokenTask = Task { [weak self] in
            let read = try? await client.designPageTokens(sessionId: next.sessionId, ref: next.ref)
            guard !Task.isCancelled, let self, generation == self.tokenGeneration else { return }
            self.pageTokenCount = read?.count
            self.pageTweakCount = read?.tweaks.count
        }
    }

    // MARK: Edit mode

    /// A picked element opens the session (anchor, text or runs, computed style). The previous session's
    /// drafts go to the writer first.
    func begin(_ picked: DesignEditTarget) {
        retire()
        clearDrafts()
        session += 1
        error = nil
        target = picked
        draftText = picked.text ?? ""
        draftRuns = picked.runs
        isTyping = false
        baseline = currentBaseline()
        mode = .editing
        // The text is typed into the page itself.
        preview?.setTextEditing(Self.editing(picked))
        // The selected element can be dragged, spaced and resized on the page itself.
        preview?.setDirectEdit(true)
        // The page's colors are offered as swatches.
        tokenTask?.cancel()
        tokenTask = Task { [weak self] in await self?.reloadTokens() }
    }

    private static func editing(_ target: DesignEditTarget) -> DesignTextEditing? {
        if let runs = target.runs { return DesignTextEditing(selector: target.anchor.selector, runs: runs) }
        return target.text.map { DesignTextEditing(selector: target.anchor.selector, text: $0) }
    }

    /// The user typed in the page: `text` (or `runs`, for an element with inline markup) is the element's content now.
    func adoptInlineText(selector: String, text: String, runs: [String]? = nil) {
        guard mode == .editing, target?.anchor.selector == selector else { return }
        if target?.runs != nil, let runs {
            guard runs.count == target?.runs?.count else { return }
            draftRuns = runs
        } else if target?.text != nil {
            draftText = text
        } else {
            return
        }
        isTyping = true
        noteChanged()
    }

    /// The text element of the session as the page shows it now: its draft, armed for the next typing.
    func showTextEditing() {
        guard mode == .editing, let target else { return }
        if let runs = draftRuns, target.runs != nil {
            preview?.setTextEditing(DesignTextEditing(selector: target.anchor.selector, runs: runs))
        } else if target.text != nil {
            preview?.setTextEditing(DesignTextEditing(selector: target.anchor.selector, text: draftText))
        }
    }

    /// The user finished typing (Enter, Tab): the pending text goes out now, not after the settle. The element
    /// stays picked, so it is armed again once the write is flushed and Enter types into it without another click.
    func textDone() {
        Task { [weak self] in await self?.finishTyping() }
    }

    func finishTyping() async {
        isTyping = false
        await flush()
        showTextEditing()
    }

    /// The value Edit mode shows for a property: the draft, else what the page computes.
    func styleValue(_ name: String) -> String {
        draftStyle[name] ?? target?.style[name] ?? ""
    }

    func setStyle(_ name: String, _ value: String) {
        guard let target else { return }
        draftStyle[name] = value
        previewStyle(of: name, on: target)
        noteChanged()
    }

    /// Shows the drafts that share the selector `name` is written to.
    private func previewStyle(of name: String, on target: DesignEditTarget) {
        let selector = target.styleSelector(for: name)
        preview(.style(selector: selector, props: draftStyle.filter { target.styleSelector(for: $0.key) == selector }))
    }

    /// Takes one drafted property back to what the page has; the last one takes the style preview off the page.
    func revertStyle(_ name: String) {
        guard let target, draftStyle[name] != nil else { return }
        draftStyle[name] = nil
        if draftStyle.isEmpty {
            pendingPreviews.removeAll { $0.channel == "style" }
            styleCSS = nil
            showPreviewStyles()
        } else {
            previewStyle(of: name, on: target)
        }
        noteChanged()
    }

    // MARK: Tweaks

    /// Opens Fine-tune on the previewed page, or — a session open — reads its tokens again.
    func startTweaks() async {
        guard page != nil, client != nil else { return }
        // An element's session already has the page's tokens (its swatches); Fine-tune only starts from nothing.
        if mode == .off {
            session += 1
            error = nil
            target = nil
            preview?.setTextEditing(nil)
            preview?.setDirectEdit(false)
            baseline = currentBaseline()
            mode = .tweaking
        }
        await reloadTokens()
    }

    /// The page's tokens as they are now; drafts stay. An answer for a page or
    /// session that is gone is dropped.
    private func reloadTokens() async {
        guard let started = page, let client else { return }
        tokenGeneration += 1
        let generation = tokenGeneration
        isLoadingTokens = true
        defer { if generation == tokenGeneration { isLoadingTokens = false } }
        do {
            let read = try await client.designPageTokens(sessionId: started.sessionId, ref: started.ref)
            guard generation == tokenGeneration, page == started, mode != .off else { return }
            tokens = read.untweakedTokens
            tweaks = read.tweaks
            pageTokenCount = read.count
            pageTweakCount = read.tweaks.count
        } catch {
            guard generation == tokenGeneration, page == started, mode == .tweaking else { return }
            self.error = DesignFailure.text(error)
        }
    }

    func tokenValue(_ token: DesignToken) -> String { draftTokens[token.name] ?? token.value }

    func setToken(_ name: String, _ value: String) {
        draftTokens[name] = value
        preview(.tokens(draftTokens))
        noteChanged()
    }

    // MARK: Close

    /// Ends the session and drops what was not written (⌘Z with unwritten changes, a page written elsewhere).
    /// The page keeps typed text shown when typing ends, so the dropped text goes back first.
    func cancel() {
        if mode == .editing { dropPending() }
        close()
    }

    /// Ends the session: its unwritten drafts go to the writer, the page keeps what the user made.
    func end() {
        retire()
        close()
    }

    /// ⌘Z with changes not written yet: they go back to what the page has (what was written stays), the session stays open.
    func dropPending() {
        guard let target else {
            clearDrafts()
            return
        }
        epoch += 1
        for name in draftStyle.keys where draftStyle[name] != (written.style[name] ?? target.style[name]) {
            draftStyle[name] = written.style[name]
        }
        draftText = written.text ?? target.text ?? ""
        draftRuns = written.runs ?? target.runs
        for name in draftTokens.keys where draftTokens[name] != written.tokens[name] { draftTokens[name] = written.tokens[name] }
        tweakDrafts = DesignTweakDrafts()
        pendingPreviews = []
        idleTask?.cancel()
        idleTask = nil
        showTextEditing()
        preview?.setPreviewAttributes(nil)
        if draftStyle.isEmpty {
            styleCSS = nil
            showPreviewStyles()
        } else {
            self.preview(.style(selector: target.anchor.selector, props: draftStyle))
        }
        if !draftTokens.isEmpty { self.preview(.tokens(draftTokens)) } else { tweakDrafts.setTokensCSS(nil) }
    }

    /// Drops the drafts and their live preview; the session stays open.
    func clearDrafts() {
        epoch += 1
        preview?.setPreviewAttributes(nil)
        draftText = target?.text ?? ""
        draftRuns = target?.runs
        draftStyle = [:]
        draftTokens = [:]
        styleCSS = nil
        tweakDrafts = DesignTweakDrafts()
        tweakDebounces.values.forEach { $0.cancel() }
        tweakDebounces = [:]
        pendingPreviews = []
        written = Written()
        idleTask?.cancel()
        idleTask = nil
        showPreviewStyles()
    }

    private func close() {
        if mode != .off { clearDrafts() }
        preview?.setTextEditing(nil)
        preview?.setDirectEdit(false)
        isTyping = false
        epoch += 1
        session += 1
        mode = .off
        target = nil
        tokens = []
        tweaks = []
        isLoadingTokens = false
        draftText = ""
        draftRuns = nil
        error = nil
    }

    /// The page was written outside this session's flush (a direct edit, an undo, a quick edit):
    /// its write time is the next change's baseline, in an open session too.
    func noteWritten(_ modifiedAtMs: Double) {
        lastWritten = modifiedAtMs
        if let page { latestWritten[page] = modifiedAtMs }
        if mode != .off { baseline = modifiedAtMs }
    }

    /// What a write of the previewed page names as the write time it saw.
    func writeBaseline() -> Double? { currentBaseline() }

    /// A reorder gave the edited element another selector: the drafts and the write follow it.
    func follow(movedTo selector: String) {
        target = target?.moved(to: selector)
        reapplyDraftPreview()
    }

    /// A saved change shows its stylesheet on the page; the unsaved style drafts show on top of it again.
    func reapplyDraftPreview() {
        guard mode == .editing, let target, let name = draftStyle.keys.first else { return }
        previewStyle(of: name, on: target)
    }

    /// The previewed page's write time: the listing's, or this session's own
    /// last write when the listing has not caught up with it yet.
    private func currentBaseline() -> Double? {
        var known = lastWritten
        if let shown = preview?.target, let page, shown.sessionId == page.sessionId, shown.ref == page.ref,
           preview?.shownRef == page.ref, shown.modifiedAt > 0 {
            known = max(known ?? 0, shown.modifiedAt)
        }
        return known
    }

    func noteBaseline(_ modifiedAtMs: Double, for written: DesignActionTarget) {
        latestWritten[written] = modifiedAtMs
        guard written == page else { return }
        baseline = modifiedAtMs
        lastWritten = modifiedAtMs
    }

    func setErrorFromWrite(_ message: String) { error = message }

    // MARK: Live preview

    /// Latest wins per channel: while a preview is on its way, only the newest
    /// draft of each kind follows it.
    func preview(_ change: DesignEditRequest) {
        pendingPreviews.removeAll { $0.channel == change.channel }
        pendingPreviews.append(change)
        guard !previewInFlight else { return }
        previewInFlight = true
        let started = epoch
        Task { [weak self] in
            while let self, self.epoch == started, !self.pendingPreviews.isEmpty, let page = self.page, let client = self.client {
                let next = self.pendingPreviews.removeFirst()
                do {
                    let answer = try await client.editDesignPage(
                        ref: page.ref, edit: next, preview: true, expectedModifiedAtMs: nil, sessionId: page.sessionId
                    )
                    if self.epoch == started, self.page == page { self.show(answer, for: next) }
                } catch {
                    if self.epoch == started, self.page == page { self.error = DesignFailure.text(error) }
                }
            }
            guard let self else { return }
            self.previewInFlight = false
            // A draft of the session opened meanwhile goes out now.
            if self.epoch != started, let next = self.pendingPreviews.popLast() { self.preview(next) }
        }
    }

    /// Puts a preview answer on the page. Fine-tune merges the drafts of several controls; Edit shows its style drafts beside the token drafts.
    /// An answer for a draft that was taken back meanwhile shows nothing.
    private func show(_ answer: DesignEditAnswer, for change: DesignEditRequest) {
        switch change {
        case .tweak(let id, _):
            guard let tweak = tweaks.first(where: { $0.id == id }) else { return }
            tweakDrafts.record(answer, for: tweak)
        case .tokens:
            guard !draftTokens.isEmpty else { return }
            tweakDrafts.setTokensCSS(answer.css)
        case .style:
            guard !draftStyle.isEmpty, let css = answer.css else { return }
            styleCSS = css
        case .text, .textRuns, .direct, .attribute, .image:
            return
        }
        showPreviewStyles()
        preview?.setPreviewAttributes(tweakDrafts.composedAttributes)
    }

    /// What the live drafts show on the page: the token and tweak drafts' stylesheet, then the style drafts' on top.
    func draftSheet() -> String? {
        let sheets = [tweakDrafts.composedCSS, styleCSS].compactMap { $0 }.filter { !$0.isEmpty }
        return sheets.isEmpty ? nil : sheets.joined(separator: "\n")
    }

    /// The draft sheet under the sheets of retired sessions whose write is still on its way.
    func showPreviewStyles() {
        let sheets = retiredSheets.sorted { $0.key < $1.key }.map(\.value) + [draftSheet()].compactMap { $0 }
        preview?.setPreviewStyles(sheets.isEmpty ? nil : sheets.joined(separator: "\n"))
    }
}

/// CSS color strings ↔ the color picker: hex (`#rgb`, `#rgba`, `#rrggbb`,
/// `#rrggbbaa`), `rgb()` / `rgba()` and `hsl()` / `hsla()` in, `#RRGGBB` out.
enum DesignCSSColor {
    struct RGBA: Equatable {
        var red: Double
        var green: Double
        var blue: Double
        var alpha: Double
    }

    static func color(_ css: String) -> Color? {
        parse(css).map { Color(.sRGB, red: $0.red, green: $0.green, blue: $0.blue, opacity: $0.alpha) }
    }

    static func parse(_ css: String) -> RGBA? {
        let value = css.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if value == "transparent" { return RGBA(red: 0, green: 0, blue: 0, alpha: 0) }
        if value.hasPrefix("#") { return parseHex(value.dropFirst()) }
        guard let open = value.firstIndex(of: "("), value.hasSuffix(")") else { return nil }
        let name = value[..<open].trimmingCharacters(in: .whitespaces)
        let parts = value[value.index(after: open)..<value.index(before: value.endIndex)]
            .split(whereSeparator: { $0 == "," || $0 == " " || $0 == "/" }).map(String.init)
        guard parts.count == 3 || parts.count == 4 else { return nil }
        var alpha = 1.0
        if parts.count == 4 {
            guard let read = component(parts[3], full: 1) else { return nil }
            alpha = read
        }
        switch name {
        case "rgb", "rgba":
            guard let red = component(parts[0], full: 255), let green = component(parts[1], full: 255),
                  let blue = component(parts[2], full: 255) else { return nil }
            return RGBA(red: red / 255, green: green / 255, blue: blue / 255, alpha: alpha)
        case "hsl", "hsla":
            let hue = Double(parts[0].replacingOccurrences(of: "deg", with: ""))
            guard let hue, parts[1].hasSuffix("%"), parts[2].hasSuffix("%"),
                  let saturation = component(parts[1], full: 1), let lightness = component(parts[2], full: 1) else { return nil }
            let rgb = fromHSL(hue: hue, saturation: saturation, lightness: lightness)
            return RGBA(red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: alpha)
        default:
            return nil
        }
    }

    static func hex(_ color: Color) -> String {
        guard let rgb = NSColor(color).usingColorSpace(.sRGB) else { return "#000000" }
        let channel = { (value: CGFloat) in String(format: "%02X", Int((max(0, min(1, value)) * 255).rounded())) }
        return "#" + channel(rgb.redComponent) + channel(rgb.greenComponent) + channel(rgb.blueComponent)
    }

    /// A number, or a percentage of `full`, clamped to 0…`full`.
    private static func component(_ text: String, full: Double) -> Double? {
        let isPercent = text.hasSuffix("%")
        guard let number = Double(isPercent ? String(text.dropLast()) : text), number.isFinite else { return nil }
        return min(max(isPercent ? number / 100 * full : number, 0), full)
    }

    private static func parseHex(_ digits: Substring) -> RGBA? {
        guard [3, 4, 6, 8].contains(digits.count), digits.allSatisfy(\.isHexDigit) else { return nil }
        let expanded = digits.count <= 4 ? digits.flatMap { [$0, $0] } : Array(digits)
        let bytes = stride(from: 0, to: expanded.count, by: 2).compactMap { UInt8(String(expanded[$0...$0 + 1]), radix: 16) }
        guard bytes.count >= 3 else { return nil }
        return RGBA(
            red: Double(bytes[0]) / 255, green: Double(bytes[1]) / 255, blue: Double(bytes[2]) / 255,
            alpha: bytes.count == 4 ? Double(bytes[3]) / 255 : 1
        )
    }

    private static func fromHSL(hue: Double, saturation: Double, lightness: Double) -> (red: Double, green: Double, blue: Double) {
        let degrees = hue.truncatingRemainder(dividingBy: 360) + (hue < 0 ? 360 : 0)
        let chroma = (1 - abs(2 * lightness - 1)) * saturation
        let x = chroma * (1 - abs((degrees / 60).truncatingRemainder(dividingBy: 2) - 1))
        let offset = lightness - chroma / 2
        let (r, g, b): (Double, Double, Double)
        switch degrees {
        case ..<60: (r, g, b) = (chroma, x, 0)
        case ..<120: (r, g, b) = (x, chroma, 0)
        case ..<180: (r, g, b) = (0, chroma, x)
        case ..<240: (r, g, b) = (0, x, chroma)
        case ..<300: (r, g, b) = (x, 0, chroma)
        default: (r, g, b) = (chroma, 0, x)
        }
        return (r + offset, g + offset, b + offset)
    }
}
