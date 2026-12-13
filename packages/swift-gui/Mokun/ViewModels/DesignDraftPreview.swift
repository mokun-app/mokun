// DesignDraftPreview.swift
// The draft of a page the model is writing right now. The runtime publishes it
// on the running write step (`TurnStepSnapshot.designDraft`, and
// `SubAgentRunPresentation.steps[].designDraft` for a page a sub-agent writes,
// runtime `design/design-page-draft.ts`) and serves it through the design route
// (`draft=1`); this decides when the preview shows it and how often it
// reloads. While the page renders nothing yet (a script still streaming) the
// preview shows the streamed source instead (`DesignDraftSourceFeed`). Mirrors
// Tauri `domain/design-draft.ts`.

import MokunGUIKit
import Foundation

/// What a running write step says about its draft; the preview reloads the draft per `revision`.
struct DesignDraftStep: Codable, Hashable {
    /// The chat file the write targets, as the page route names it.
    let ref: String
    /// Strictly increasing; changes whenever the served draft changes.
    let revision: Int
    let startedAt: TimeInterval
    /// The served draft renders something; false while the page is a head or an unfinished script.
    let visible: Bool
    /// Characters of source streamed so far.
    let chars: Int

    private enum CodingKeys: String, CodingKey { case ref, revision, startedAt, visible, chars }

    init(ref: String, revision: Int, startedAt: TimeInterval = 0, visible: Bool = true, chars: Int = 0) {
        self.ref = ref
        self.revision = revision
        self.startedAt = startedAt
        self.visible = visible
        self.chars = chars
    }

    /// Missing or mistyped fields leave an unusable draft (`isUsable` false) instead of failing the step it rides on.
    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        ref = (try? container.decode(String.self, forKey: .ref)) ?? ""
        revision = (try? container.decode(Int.self, forKey: .revision)) ?? -1
        startedAt = (try? container.decode(Double.self, forKey: .startedAt)) ?? 0
        // A runtime that does not say publishes visible drafts only.
        visible = (try? container.decode(Bool.self, forKey: .visible)) ?? true
        chars = max(0, (try? container.decode(Int.self, forKey: .chars)) ?? 0)
    }

    var isUsable: Bool { !ref.isEmpty && revision >= 0 }
}

/// The source of a page as the model has streamed it so far (runtime
/// `?view=design&draft=1&source=1`): the newest part of the text and how long the whole is.
struct DesignDraftSource: Equatable {
    let ref: String
    /// The end of the streamed source, oldest line first.
    let tail: String
    /// Characters streamed so far for the whole page.
    let chars: Int
}

/// The page the preview shows: a design page of a chat, or one of its earlier versions.
struct DesignPreviewTarget: Equatable {
    let sessionId: String
    let ref: String
    /// An earlier version's id (`listDesignPageVersions` `runId`); nil = the current file.
    let version: String?
    /// The file's write time: a new write reloads.
    var modifiedAt: Double
    /// The serving runtime instance: a restart reloads.
    let runtimeInstance: String?
    /// The revision of the draft of a write in progress (`DesignDraftStep`); nil = the file.
    var draftRevision: Int? = nil
    /// A deck page's one-based slide address (the second view of a presenter shows the next slide).
    var slide: Int? = nil

    var url: URL? {
        DesignPreviewRoute.pageURL(sessionId: sessionId, ref: ref, version: version, draftRevision: draftRevision, slide: slide)
    }
}

enum DesignDraftPreview {
    /// A newer revision of the draft already on screen loads at most this often; the runtime builds one at the same pace
    /// (`draftMinIntervalMs` in `contracts/design-preview-agent.json`, pinned by `DesignPreviewAgentTests`).
    static let minReloadInterval: TimeInterval = 0.7

    /// The drafts of the pages being written right now, oldest first: the live turn's running write steps,
    /// then the sub-agents' (`children`, see `children(in:)`) — a direction page written by a child shows live too.
    static func running(in steps: [TurnStepSnapshot]?, children: [DesignDraftStep] = []) -> [DesignDraftStep] {
        let own = (steps ?? []).compactMap { $0.phase == .running ? $0.designDraft : nil }
        return (own + children).filter(\.isUsable)
    }

    /// The draft of the newest running write step, whether or not it renders yet.
    static func newest(in steps: [TurnStepSnapshot]?, children: [DesignDraftStep] = []) -> DesignDraftStep? {
        running(in: steps, children: children).last
    }

    /// The draft that drives the page preview: the newest running one that renders something. Several pages
    /// can be written at once (three directions): the one of `ref`, the page on screen, wins.
    static func current(
        in steps: [TurnStepSnapshot]?, children: [DesignDraftStep] = [], preferring ref: String? = nil
    ) -> DesignDraftStep? {
        let visible = running(in: steps, children: children).filter(\.visible)
        return visible.last { $0.ref == ref } ?? visible.last
    }

    /// The draft the preview waits on: the newest one while it renders nothing and no other draft does.
    static func pending(in steps: [TurnStepSnapshot]?, children: [DesignDraftStep] = []) -> DesignDraftStep? {
        guard current(in: steps, children: children) == nil, let newest = newest(in: steps, children: children),
              !newest.visible else { return nil }
        return newest
    }

    /// The drafts of the pages sub-agents write right now: the streaming write steps of the runs still running
    /// (`SubAgentRunPresentation.steps[].designDraft`, the shape of `TurnStepSnapshot.designDraft`).
    static func children(in messages: [StoreMessage]) -> [DesignDraftStep] {
        var found: [DesignDraftStep] = []
        for message in messages.reversed() {
            guard let run = message.subAgentRun, run.status == "running" else { continue }
            found.insert(contentsOf: run.steps.compactMap { $0.phase == "running" ? $0.designDraft : nil }, at: 0)
        }
        return found
    }

    /// Whether the preview shows `draft` now. The page being drafted is the
    /// shown one, or — while the preview follows the newest page — any page of
    /// the shown chat (a new page has no listing yet). An earlier version
    /// stays what it is.
    static func shown(
        _ draft: DesignDraftStep?,
        selected: (sessionId: String, ref: String)?,
        displayedChat: String?,
        followNewest: Bool,
        viewingEarlier: Bool
    ) -> DesignDraftStep? {
        guard let draft, !viewingEarlier, let displayedChat, !displayedChat.isEmpty else { return nil }
        if let selected, selected.sessionId == displayedChat, selected.ref == draft.ref { return draft }
        if followNewest, selected == nil || selected?.sessionId == displayedChat { return draft }
        return nil
    }

    /// The draft of the live turn for one page of one chat — a surface that
    /// shows a single page (the chat Canvas) never follows a newer one, so it
    /// shows a draft only when it is that page's own.
    static func shown(
        in steps: [TurnStepSnapshot]?, children: [DesignDraftStep] = [], page: (sessionId: String, ref: String)
    ) -> DesignDraftStep? {
        shown(
            current(in: steps, children: children, preferring: page.ref), selected: page, displayedChat: page.sessionId,
            followNewest: false, viewingEarlier: false
        )
    }

    /// The draft that stays the preview's page after its write ended, until the listing has the page: only while
    /// the turn runs and nothing is listed (a page the turn did not write is not waited for).
    static func settled(_ finished: DesignDraftStep?, listed: Bool, turnRunning: Bool) -> DesignDraftStep? {
        turnRunning && !listed ? finished : nil
    }

    /// How long a switch from `previous` to `next` waits: a newer revision of
    /// the draft on screen, loaded less than the minimum interval ago. Nil =
    /// load now (the first draft, the end of the draft, any other page).
    static func deferral(
        from previous: DesignPreviewTarget, to next: DesignPreviewTarget, lastLoad: Date?, now: Date
    ) -> TimeInterval? {
        guard previous.draftRevision != nil, next.draftRevision != nil,
              previous.sessionId == next.sessionId, previous.ref == next.ref,
              let lastLoad else { return nil }
        let wait = minReloadInterval - now.timeIntervalSince(lastLoad)
        return wait > 0 ? wait : nil
    }
}

/// Follows the streamed source of the page being written while it renders
/// nothing yet: one request at a time, the newest wish wins, never more often
/// than the runtime builds a draft. A failed read keeps the text on screen.
@MainActor
final class DesignDraftSourceFeed {
    struct Want: Equatable {
        let sessionId: String
        let ref: String
        let chars: Int
    }

    /// The text last published; nil when none is followed.
    private(set) var current: DesignDraftSource?
    var now: () -> Date = { Date() }
    var pause: (TimeInterval) async -> Void = { seconds in _ = try? await Task.sleep(for: .seconds(seconds)) }
    private var want: Want?
    private var fetched: Want?
    private var lastStart: Date?
    private var task: Task<Void, Never>?
    private var fetch: ((Want) async -> String?)?
    private var apply: ((DesignDraftSource?) -> Void)?

    /// Follow `next` (nil ends it). The old text leaves at once when the page or chat changes.
    func follow(
        _ next: Want?, fetch: @escaping (Want) async -> String?, apply: @escaping (DesignDraftSource?) -> Void
    ) {
        self.fetch = fetch
        self.apply = apply
        guard let next else { return stop() }
        if let want, want.sessionId != next.sessionId || want.ref != next.ref {
            fetched = nil
            publish(nil)
        }
        want = next
        guard task == nil else { return }
        task = Task { [weak self] in await self?.run() }
    }

    func stop() {
        task?.cancel()
        task = nil
        want = nil
        fetched = nil
        lastStart = nil
        publish(nil)
    }

    /// Returns once the running request loop has caught up with the newest wish.
    func settled() async { await task?.value }

    private func run() async {
        while !Task.isCancelled, let wanted = want, wanted != fetched, let fetch = self.fetch {
            if let lastStart {
                let wait = DesignDraftPreview.minReloadInterval - now().timeIntervalSince(lastStart)
                if wait > 0 { await pause(wait) }
            }
            guard !Task.isCancelled, let latest = want else { return }
            lastStart = now()
            let text = await fetch(latest)
            guard !Task.isCancelled else { return }
            fetched = latest
            if let text, let still = want, still.sessionId == latest.sessionId, still.ref == latest.ref {
                publish(DesignDraftSource(ref: latest.ref, tail: text, chars: latest.chars))
            }
        }
        task = nil
    }

    private func publish(_ source: DesignDraftSource?) {
        guard source != current else { return }
        current = source
        apply?(source)
    }
}
