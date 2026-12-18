import AppKit
import Observation
import XCTest
@testable import Mokun

@MainActor
final class DeckThumbnailObservationTests: XCTestCase {
    private func slide(_ index: Int) -> DeckSlideNotes {
        DeckSlideNotes(index: index, title: "Slide \(index)", notes: "", slideId: "s\(index)", hash: "h\(index)", selector: "")
    }

    private func pngBase64() -> String {
        let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: 4, pixelsHigh: 4, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        )!
        return rep.representation(using: .png, properties: [:])!.base64EncodedString()
    }

    /// A thumbnail that lands wakes the row that reads it, not the other 39.
    func testALandedThumbnailWakesOnlyItsOwnRow() {
        let loader = DeckThumbnailLoader()
        var woken = Set<Int>()
        for index in 0..<40 {
            withObservationTracking {
                _ = loader.image(for: slide(index), writtenAt: 1)
            } onChange: {
                MainActor.assumeIsolated { _ = woken.insert(index) }
            }
        }
        loader.finish(DeckThumbnailLoader.key(for: slide(7), writtenAt: 1), answer: .success(pngBase64()), generation: 0)

        XCTAssertEqual(woken, [7])
        XCTAssertNotNil(loader.image(for: slide(7), writtenAt: 1))
        XCTAssertNil(loader.image(for: slide(8), writtenAt: 1))
    }

    /// An edited slide's old hash is not kept: the cache follows the deck.
    func testRetainDropsPicturesOfHashesNoSlideHasAnymore() {
        let loader = DeckThumbnailLoader()
        for index in 0..<3 {
            loader.finish(DeckThumbnailLoader.key(for: slide(index), writtenAt: 1), answer: .success(pngBase64()), generation: 0)
        }
        let edited = DeckSlideNotes(index: 1, title: "Slide 1", notes: "", slideId: "s1", hash: "h1-edited", selector: "")
        loader.retain([slide(0), edited, slide(2)], writtenAt: 1)

        XCTAssertEqual(Set(loader.images.keys), ["h0", "h2"])
    }
}
