// DeckThumbnailLoader.swift
// The pictures of the slide strip. A row asks for its slide's picture when it
// comes into view and gives the request up when it leaves; at most
// `maxInFlight` reads run at once and no row waits for them. Pictures are kept
// by the slide's picture hash, so a reorder or an edit of another slide asks
// for nothing and a changed hash asks again for that slide only; its row keeps
// the picture it had until the new one lands.

import AppKit
import Foundation
import Observation

/// One slide's picture: a row reads only its own, so a landed thumbnail
/// wakes that row and no other.
@MainActor
@Observable
final class DeckThumbnailSlot {
    fileprivate(set) var image: NSImage?
}

@MainActor
final class DeckThumbnailLoader {
    @ObservationIgnored private var slots: [String: DeckThumbnailSlot] = [:]
    /// The last picture each slide had, shown while its new one is drawn.
    @ObservationIgnored private var earlier: [String: NSImage] = [:]
    @ObservationIgnored private var owners: [String: String] = [:]

    /// Reads at once.
    @ObservationIgnored static let maxInFlight = 3
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var pending: [(key: String, slide: DeckSlideNotes)] = []
    @ObservationIgnored private var inFlight: Set<String> = []
    /// Slides the runtime could not draw: not asked again until their hash changes.
    @ObservationIgnored private var unavailable: Set<String> = []
    @ObservationIgnored private var page: DesignActionTarget?
    @ObservationIgnored private weak var client: (any DesignTabClient)?

    /// What a slide's picture is stored under: its hash; without one, its place on this write of the page.
    static func key(for slide: DeckSlideNotes, writtenAt stamp: Double) -> String {
        slide.hash.isEmpty ? "index:\(slide.index)@\(stamp)" : slide.hash
    }

    private static func identity(of slide: DeckSlideNotes) -> String {
        slide.slideId.isEmpty ? "index:\(slide.index)" : "id:\(slide.slideId)"
    }

    func image(for slide: DeckSlideNotes, writtenAt stamp: Double) -> NSImage? {
        slot(for: Self.key(for: slide, writtenAt: stamp)).image ?? earlier[Self.identity(of: slide)]
    }

    /// The pictures that have arrived, by key; not observed (rows read their own slot).
    var images: [String: NSImage] { slots.compactMapValues(\.image) }

    private func slot(for key: String) -> DeckThumbnailSlot {
        if let slot = slots[key] { return slot }
        let created = DeckThumbnailSlot()
        slots[key] = created
        return created
    }

    /// Another page: its pictures and requests are dropped, answers still on the way are ignored.
    func use(page next: DesignActionTarget?, client: (any DesignTabClient)?) {
        self.client = client
        if let next, next.samePage(as: page) { return }
        page = next
        generation += 1
        for slot in slots.values { slot.image = nil }
        slots = [:]
        earlier = [:]
        owners = [:]
        pending = []
        inFlight = []
        unavailable = []
    }

    /// An edit gives a slide a new hash: pictures of hashes no slide has any more are dropped, so
    /// the cache is bounded by the deck.
    func retain(_ slides: [DeckSlideNotes], writtenAt stamp: Double) {
        let keys = Set(slides.map { Self.key(for: $0, writtenAt: stamp) })
        for key in slots.keys where !keys.contains(key) && !inFlight.contains(key) { slots[key] = nil }
        unavailable.formIntersection(keys)
        pending.removeAll { !keys.contains($0.key) }
    }

    func want(_ slide: DeckSlideNotes, writtenAt stamp: Double) {
        let key = Self.key(for: slide, writtenAt: stamp)
        owners[key] = Self.identity(of: slide)
        if let image = slots[key]?.image { earlier[Self.identity(of: slide)] = image }
        guard slots[key]?.image == nil, !inFlight.contains(key), !unavailable.contains(key),
              !pending.contains(where: { $0.key == key }) else { return }
        pending.append((key, slide))
        pump()
    }

    /// The row left the screen: its request, when it has not started, is given up.
    func release(_ slide: DeckSlideNotes, writtenAt stamp: Double) {
        let key = Self.key(for: slide, writtenAt: stamp)
        pending.removeAll { $0.key == key }
    }

    private func pump() {
        while inFlight.count < Self.maxInFlight, let page, let client, !pending.isEmpty {
            // The newest request first: the rows in view are the last ones asked for.
            let next = pending.removeLast()
            inFlight.insert(next.key)
            let started = generation
            Task { [weak self] in
                let answer: Result<String?, Error>
                do {
                    answer = .success(try await client.designDeckThumbnail(
                        sessionId: page.sessionId, ref: page.ref, index: next.slide.index,
                        hash: next.slide.hash.isEmpty ? nil : next.slide.hash
                    ))
                } catch {
                    answer = .failure(error)
                }
                self?.finish(next.key, answer: answer, generation: started)
            }
        }
    }

    /// A thrown read is transient — the row asks again when it next appears; only the runtime's own
    /// "no picture" (or bytes that are no image) is final.
    func finish(_ key: String, answer: Result<String?, Error>, generation started: Int) {
        guard started == generation else { return }
        inFlight.remove(key)
        if case .success(let base64) = answer {
            if let base64, let data = Data(base64Encoded: base64), let image = NSImage(data: data) {
                slot(for: key).image = image
                if let owner = owners[key] { earlier[owner] = image }
            } else {
                unavailable.insert(key)
            }
        }
        pump()
    }
}
