// DesignCatalogPreviews.swift
// Pictures the start page shows, all rendered by the runtime: project covers
// (`getDesignProjectCover`, the newest page) and catalog previews
// (`getDesignCatalogPreview`, C4 — a template's example page, a design
// system's specimen card). Loads run a few at a time, and only what changed
// loads again: a cover when its project's stamp moved; a catalog preview is
// asked again when the catalog changes, but its picture stays on screen until
// the runtime answers with a different one (the runtime keeps finished
// pictures by content, so an unchanged entry answers at once). A runtime
// without catalog previews keeps the icon tiles; a transient failure keeps the
// icon too and retries on the card's next ask. Template tiles are drawn in the
// design system the composer has chosen (`drawTemplates(in:)`): a tile in a
// system is its own picture, and the plain one stays on screen until it arrives.
// Mirrors Tauri `app/use-design-catalog-previews.ts`.

import AppKit
import Foundation
import Observation

@MainActor
@Observable
final class DesignCatalogPreviews {
    /// How many renders run at once (each is a Chromium raster in the runtime).
    static let parallelLoads = 4

    private(set) var covers: [String: NSImage] = [:]
    /// Projects whose cover the runtime has answered (with or without one); the rest show loading.
    private(set) var coversAnswered: Set<String> = []
    /// Catalog previews by `DesignCatalogPreviewKind.key(id)`.
    private(set) var images: [String: NSImage] = [:]
    /// Keys the runtime has answered (with or without a picture).
    private(set) var answered: Set<String> = []
    /// Keys whose last ask failed on a transient error (icon shown, asked again later).
    private(set) var failed: Set<String> = []
    /// The runtime predates catalog previews: the tiles keep their icons.
    private(set) var unsupported = false
    /// The design system template tiles are drawn in (the composer's pick); nil draws them as the pack ships them.
    private(set) var templateSystem: String?

    @ObservationIgnored weak var client: (any DesignTabClient)?
    /// Stamp of each cover that loaded, by project id.
    @ObservationIgnored private var coverStamps: [String: String] = [:]
    @ObservationIgnored private var coverTask: Task<Void, Never>?
    @ObservationIgnored private var requested: Set<String> = []
    /// Every entry a card has asked for, in first-ask order: what a catalog change asks again.
    @ObservationIgnored private var asked: [(kind: DesignCatalogPreviewKind, id: String)] = []
    @ObservationIgnored private var askedKeys: Set<String> = []
    /// The bytes behind each shown picture, so an identical answer swaps nothing.
    @ObservationIgnored private var sources: [String: Data] = [:]
    /// Keys of the entries the catalog lists now; nil while that is unknown (nothing is dropped then).
    @ObservationIgnored var liveKeys: (@MainActor () -> Set<String>?)?
    @ObservationIgnored private var queue: [(DesignCatalogPreviewKind, String, system: String?)] = []
    @ObservationIgnored private var activeWorkers = 0
    /// Bumped by `catalogChanged`: an answer for an older catalog is dropped.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var isSuspended = false

    // MARK: Covers

    /// The covers due for `stamps` (project id → a stamp that moves when the
    /// project's newest page may have changed): never loaded, or loaded at
    /// another stamp. Pure, so the wiring can be tested without a runtime.
    nonisolated static func dueCovers(stamps: [(id: String, stamp: String)], loaded: [String: String]) -> [String] {
        stamps.filter { loaded[$0.id] != $0.stamp }.map(\.id)
    }

    /// Loads the covers whose stamp changed, a few at a time.
    func loadCovers(stamps: [(id: String, stamp: String)]) {
        guard let client else { return }
        let due = Self.dueCovers(stamps: stamps, loaded: coverStamps)
        guard !due.isEmpty else { return }
        let stampById = Dictionary(stamps.map { ($0.id, $0.stamp) }, uniquingKeysWith: { _, last in last })
        coverTask?.cancel()
        coverTask = Task { [weak self] in
            await Self.forEach(due, limit: Self.parallelLoads) { id in
                let read: DesignCover?
                do {
                    read = try await client.designProjectCover(projectId: id)
                } catch {
                    // Transient: the stamp stays unrecorded, the next load asks again.
                    return
                }
                guard !Task.isCancelled, let self else { return }
                let cover = read
                self.covers[id] = cover.flatMap { NSImage(data: $0.jpeg) }
                self.coversAnswered.insert(id)
                self.coverStamps[id] = stampById[id]
            }
        }
    }

    // MARK: Catalog previews

    /// The tiles of templates are drawn in `system` from now on (nil: as the pack ships them).
    func drawTemplates(in system: String?) {
        if system != templateSystem { templateSystem = system }
    }

    /// The system an entry's picture is drawn in: only template tiles have one.
    private func system(for kind: DesignCatalogPreviewKind) -> String? { kind == .template ? templateSystem : nil }

    /// The key a picture is kept under: a template in a system is its own picture.
    nonisolated static func pictureKey(_ kind: DesignCatalogPreviewKind, _ id: String, system: String?) -> String {
        kind.key(id) + (system.map { "@\($0)" } ?? "")
    }

    /// The catalog entry a picture key belongs to (`pictureKey` without its system).
    nonisolated static func catalogKey(of pictureKey: String) -> String {
        pictureKey.split(separator: "@", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? pictureKey
    }

    private func pictureKey(_ kind: DesignCatalogPreviewKind, _ id: String) -> String {
        Self.pictureKey(kind, id, system: system(for: kind))
    }

    /// The picture in the current system, else the plain one while that is drawn.
    func image(_ kind: DesignCatalogPreviewKind, _ id: String) -> NSImage? {
        images[pictureKey(kind, id)] ?? images[kind.key(id)]
    }

    func isLoading(_ kind: DesignCatalogPreviewKind, _ id: String) -> Bool {
        let key = pictureKey(kind, id)
        return !unsupported && !answered.contains(key) && !failed.contains(key)
    }

    /// Asks for each preview once per catalog; one that failed on a transient
    /// error is asked again the next time its card asks. Cards ask as they
    /// scroll into view; at most `parallelLoads` workers take entries off the
    /// queue, across catalog changes too.
    func load(_ entries: [(kind: DesignCatalogPreviewKind, id: String)]) {
        guard client != nil, !unsupported else { return }
        isSuspended = false
        for entry in entries where !requested.contains(pictureKey(entry.kind, entry.id)) {
            let key = pictureKey(entry.kind, entry.id)
            requested.insert(key)
            if askedKeys.insert(entry.kind.key(entry.id)).inserted { asked.append((entry.kind, entry.id)) }
            queue.append((entry.kind, entry.id, system(for: entry.kind)))
        }
        startWorkers()
    }

    private func startWorkers() {
        while activeWorkers < Self.parallelLoads, !queue.isEmpty, !isSuspended, !unsupported {
            activeWorkers += 1
            let generation = self.generation
            Task { [weak self] in await self?.work(generation) }
        }
    }

    private func work(_ generation: Int) async {
        while generation == self.generation, !isSuspended, !unsupported, let next = queue.first {
            queue.removeFirst()
            // Asked for a system the composer has left since: drop it, a later ask brings it back.
            guard next.system == system(for: next.0) else {
                requested.remove(Self.pictureKey(next.0, next.1, system: next.system))
                continue
            }
            await fetch(next.0, next.1, system: next.system, generation: generation)
        }
        activeWorkers -= 1
        startWorkers()
    }

    private func fetch(_ kind: DesignCatalogPreviewKind, _ id: String, system: String?, generation: Int) async {
        guard let client else { return }
        let key = Self.pictureKey(kind, id, system: system)
        do {
            let data = try await client.designCatalogPreview(kind: kind, id: id, system: system)
            guard generation == self.generation else { return }
            show(data, for: key)
            answered.insert(key)
            failed.remove(key)
        } catch {
            guard generation == self.generation else { return }
            if APIError.isUnknownAction(error) {
                // This runtime has no catalog previews at all.
                unsupported = true
                queue = []
            } else {
                // A dropped connection or a busy runtime: the icon stays, and
                // the card's next ask retries.
                requested.remove(key)
                failed.insert(key)
            }
        }
    }

    /// A different picture replaces the shown one; no picture or the same bytes leave it as it is.
    private func show(_ data: Data?, for key: String) {
        guard let data, sources[key] != data, let image = NSImage(data: data) else { return }
        images[key] = image
        sources[key] = data
    }

    /// Which asked entries a new catalog keeps (asked again, in first-ask order)
    /// and which it no longer lists (their pictures go). Without a catalog to
    /// compare with, every entry is kept.
    nonisolated static func revalidation(asked: [String], live: Set<String>?) -> (kept: [String], dropped: [String]) {
        guard let live else { return (asked, []) }
        return (asked.filter(live.contains), asked.filter { !live.contains($0) })
    }

    /// A new catalog (pack reload, import): shown pictures stay while every
    /// asked entry is asked again; only entries the catalog no longer lists
    /// lose theirs. Workers of the old catalog finish the request in flight and stop.
    func catalogChanged() {
        generation += 1
        let plan = Self.revalidation(asked: asked.map { $0.kind.key($0.id) }, live: liveKeys?())
        let dropped = Set(plan.dropped)
        for key in images.keys where dropped.contains(Self.catalogKey(of: key)) {
            images[key] = nil
            sources[key] = nil
        }
        answered = answered.filter { !dropped.contains(Self.catalogKey(of: $0)) }
        failed = failed.filter { !dropped.contains(Self.catalogKey(of: $0)) }
        asked.removeAll { dropped.contains($0.kind.key($0.id)) }
        askedKeys.subtract(dropped)
        requested = Set(asked.map { pictureKey($0.kind, $0.id) })
        queue = asked.map { ($0.kind, $0.id, system(for: $0.kind)) }
        unsupported = false
        startWorkers()
    }

    /// The start page left the screen: no new renders start until a card asks again.
    func cancelPendingWork() {
        coverTask?.cancel()
        isSuspended = true
    }

    /// Runs `body` for every item, at most `limit` at once, in order of start.
    static func forEach<Item: Sendable>(
        _ items: [Item],
        limit: Int,
        _ body: @escaping @Sendable @MainActor (Item) async -> Void
    ) async {
        await withTaskGroup(of: Void.self) { group in
            var iterator = items.makeIterator()
            for _ in 0..<max(1, limit) {
                guard let item = iterator.next() else { break }
                group.addTask { await body(item) }
            }
            while await group.next() != nil {
                guard !Task.isCancelled, let item = iterator.next() else { continue }
                group.addTask { await body(item) }
            }
        }
    }
}
