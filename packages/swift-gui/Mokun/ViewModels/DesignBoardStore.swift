// DesignBoardStore.swift
// The design's board: the runtime keeps one whiteboard file of `page`
// elements per design (`getDesignBoard` lays it out and reconciles it with the
// design's pages) and the shared whiteboard editor edits it. This store holds
// what the Design tab adds around that editor: whether the board is ready, the
// counts it shows, and two change tokens the editor's host channel forwards —
// `boardToken` (the runtime rewrote the file: pull it) and `pagesToken` (a page
// was written: draw its picture again). Pictures are `DesignBoardPictures`.
// A page can be kept off the board (`setHidden` / `showHidden`): the runtime
// records it on the page and the next `reconcile` takes its tile off.

import Foundation
import Observation

@MainActor
@Observable
final class DesignBoardStore {
    enum Phase: Equatable {
        case idle
        case loading
        case ready(DesignBoardInfo)
        case failed(String)
    }

    private(set) var phase: Phase = .idle
    /// The last re-read of the board failed while one was open; the board keeps working from its file.
    private(set) var staleError: String?
    /// Bumped when the runtime rewrote the board file (pages placed or marked gone).
    private(set) var boardToken = 0
    /// Bumped when a page of the design was written or added: its picture is stale.
    private(set) var pagesToken = 0
    /// Bumped when pages were hidden or shown: the board asks the runtime again.
    private(set) var refreshToken = 0

    @ObservationIgnored weak var client: (any DesignTabClient)?
    @ObservationIgnored let pictures = DesignBoardPictures()
    /// `modifiedAt` of each listed page by `DesignPreviewPage.id` — what a picture is cached against.
    @ObservationIgnored private(set) var modifiedAt: [String: Double] = [:]
    @ObservationIgnored private var pagesSignature: String?

    var info: DesignBoardInfo? {
        if case .ready(let info) = phase { return info }
        return nil
    }

    /// Pages the board shows as markers because the design no longer has them.
    var missingCount: Int { info?.missing.count ?? 0 }
    /// Pages the board had no room for.
    var omittedCount: Int { info?.omitted ?? 0 }
    /// Pages kept off the board on purpose.
    var hiddenCount: Int { info?.hidden.count ?? 0 }

    /// Lays the board out or brings it up to date with the design's pages. A failure
    /// keeps a board that was already open; a superseded call says nothing.
    func reconcile(sessionId: String, title: String) async {
        guard let client else { return }
        if info == nil { phase = .loading }
        do {
            let next = try await client.designBoard(sessionId: sessionId, title: title)
            guard !Task.isCancelled else { return }
            if next.changedBoard(since: info) { boardToken += 1 }
            staleError = nil
            phase = .ready(next)
        } catch {
            guard !Task.isCancelled, (error as? URLError)?.code != .cancelled else { return }
            let text = DesignFailure.text(error)
            if info == nil { phase = .failed(text) } else { staleError = text }
        }
    }

    /// Keeps `page` (a page element's `<chatId>/<ref>`) off the board, or puts it back; the board then reads again.
    func setHidden(_ hidden: Bool, page: String) async {
        guard let client, let (sessionId, ref) = Self.splitPageRef(page) else { return }
        await run { try await client.setDesignPageBoardHidden(sessionId: sessionId, ref: ref, hidden: hidden) }
    }

    /// Puts every hidden page of the design back on the board.
    func showHidden(sessionId: String) async {
        guard let client else { return }
        await run { try await client.showHiddenDesignPages(sessionId: sessionId) }
    }

    private func run(_ change: () async throws -> Void) async {
        do {
            try await change()
            staleError = nil
        } catch {
            guard (error as? URLError)?.code != .cancelled else { return }
            staleError = DesignFailure.text(error)
        }
        refreshToken += 1
    }

    /// The design's pages as listed now; a changed set or a rewrite of a page makes the pictures stale.
    func follow(pages: [DesignPreviewPage]) {
        modifiedAt = Dictionary(pages.map { ($0.id, $0.modifiedAt) }, uniquingKeysWith: { _, last in last })
        let signature = Self.signature(of: pages)
        defer { pagesSignature = signature }
        // The first listing is what the editor's first fetch sees.
        if let previous = pagesSignature, previous != signature { pagesToken += 1 }
    }

    static func signature(of pages: [DesignPreviewPage]) -> String {
        pages.map { "\($0.id)@\($0.modifiedAt)" }.sorted().joined(separator: "|")
    }

    /// Another design, or none: nothing of this board carries over.
    func reset() {
        phase = .idle
        staleError = nil
        modifiedAt = [:]
        pagesSignature = nil
        pictures.removeAll()
    }

    /// A page element's `page` (`<chatId>/artifacts/<folder>/<page>.html`) split at the first `/`.
    static func splitPageRef(_ page: String) -> (sessionId: String, ref: String)? {
        guard let slash = page.firstIndex(of: "/") else { return nil }
        let session = String(page[..<slash])
        let ref = String(page[page.index(after: slash)...])
        return session.isEmpty || ref.isEmpty ? nil : (session, ref)
    }
}

/// The board's page pictures as `data:` URLs, kept against the page's
/// `modifiedAt` (a page written again is asked again) and per device preset.
/// A renderer without a browser answers "no picture": that is an answer for
/// this version of the page; a failed ask is not recorded, so the next one
/// tries again. At most `limit` renders run at once (each is a Chromium raster).
@MainActor
final class DesignBoardPictures {
    private struct Answer {
        let modifiedAt: Double
        let url: String?
    }

    private let limit: Int
    private var answers: [String: Answer] = [:]
    private var running: [String: Task<String?, Never>] = [:]
    private var active = 0
    private var waiting: [CheckedContinuation<Void, Never>] = []

    init(limit: Int = DesignCatalogPreviews.parallelLoads) {
        self.limit = limit
    }

    func removeAll() {
        answers = [:]
    }

    /// The picture of `page` at `device`, from the cache or `fetch` (a base64 JPEG).
    func picture(
        page: String, device: String?, modifiedAt: Double, fetch: @escaping @MainActor () async throws -> String?
    ) async -> String? {
        let key = page + "\n" + (device ?? "")
        if let answer = answers[key], answer.modifiedAt == modifiedAt { return answer.url }
        let flight = key + "\n" + String(modifiedAt)
        if let task = running[flight] { return await task.value }
        let task = Task { @MainActor [weak self] () -> String? in
            guard let self else { return nil }
            await self.acquire()
            defer {
                self.release()
                self.running[flight] = nil
            }
            do {
                let url = try await fetch().map { "data:image/jpeg;base64,\($0)" }
                self.answers[key] = Answer(modifiedAt: modifiedAt, url: url)
                return url
            } catch {
                return nil
            }
        }
        running[flight] = task
        return await task.value
    }

    private func acquire() async {
        if active < limit {
            active += 1
            return
        }
        await withCheckedContinuation { waiting.append($0) }
    }

    /// Hands the slot to the next waiter, else frees it.
    private func release() {
        if waiting.isEmpty {
            active -= 1
        } else {
            waiting.removeFirst().resume()
        }
    }
}
